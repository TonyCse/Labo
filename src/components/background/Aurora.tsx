import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { PALETTE, QUALITY_PRESETS, type Tuning } from '@/config/experience';
import { journeyRuntime } from '@/lib/journey';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { FluidSolver } from './fluid';
import { AURORA_GLSL, AURORA_UNIFORMS_GLSL } from './shaders/aurora';

const FULLSCREEN_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const AURORA_FS = /* glsl */ `
${AURORA_UNIFORMS_GLSL}
varying vec2 vUv;
${AURORA_GLSL}
void main() {
  gl_FragColor = vec4(auroraColor(vUv), 1.0);
}`;

// Fond affiche : l'aurora lue a uv + decalage advecte par le fluide (volutes du curseur) ;
// la ou le fond est remue, ses couleurs se ravivent un peu (pigments brasses)
const BACKGROUND_FS = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uOffset;
uniform float uSmoke;
uniform float uWisp;
varying vec2 vUv;
void main() {
  vec2 d = texture2D(uOffset, vUv).xy * uSmoke;
  vec3 c = texture2D(uMap, vUv + d).rgb;
  float stir = smoothstep(0.01, 0.12, length(d));
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(luma), c, 1.0 + uWisp * stir), 0.0);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

/** Fond remué par le curseur : courant injecté au passage du pointeur (vitesse seule). */
const NO_DYE = new THREE.Color(0, 0, 0);
/** Plus de geste depuis ce délai (s) : les volutes sont refermées, le fluide s'arrête. */
const SMOKE_IDLE = 16;

const color = (hex: string) => new THREE.Color(hex);

type AuroraPalette = Tuning['auroraLabo'];
const PALETTE_KEYS = ['top', 'bottom', 'a', 'b', 'c', 'd'] as const;
const UNIFORM_OF = { top: 'uTop', bottom: 'uBottom', a: 'uHaloA', b: 'uHaloB', c: 'uHaloC', d: 'uHaloD' } as const;

/** Couleurs des palettes (sRGB → linéaire), converties une fois par valeur. */
const paletteColors = new Map<string, THREE.Color>();
function paletteColor(hex: string) {
  let value = paletteColors.get(hex);
  if (!value) paletteColors.set(hex, (value = color(hex)));
  return value;
}
const scratch = new THREE.Color();
const force = new THREE.Vector2();

/**
 * Palette du moment : labo, ballon et cartes mêlés selon le parcours (la galaxie, nocturne, garde la
 * dernière palette claire : celle du labo à l'aller, du ballon au retour du voile).
 */
function blendPalette(uniforms: Record<string, THREE.IUniform>, tuning: Tuning) {
  const { labo, balloon, cards } = journeyRuntime;
  const sum = labo + balloon + cards;
  const weights: [AuroraPalette, number][] =
    sum < 1e-4
      ? [[tuning.auroraLabo, 1]]
      : [
          [tuning.auroraLabo, labo / sum],
          [tuning.auroraBalloon, balloon / sum],
          [tuning.auroraCards, cards / sum],
        ];
  for (const key of PALETTE_KEYS) (uniforms[UNIFORM_OF[key]].value as THREE.Color).setRGB(0, 0, 0);
  let amount = 0;
  for (const [palette, w] of weights) {
    if (w <= 0) continue;
    for (const key of PALETTE_KEYS) {
      (uniforms[UNIFORM_OF[key]].value as THREE.Color).add(scratch.copy(paletteColor(palette[key])).multiplyScalar(w));
    }
    amount += palette.amount * w;
  }
  uniforms.uAmount.value = amount;
}

/**
 * Fond aurora : rendu chaque frame en basse résolution dans une render target,
 * puis affiché par un quad plein écran au fond de la scène (réfracté par le verre).
 */
export function Aurora() {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const quality = useLab((s) => s.quality);
  const scale = QUALITY_PRESETS[quality].auroraScale;

  const target = useMemo(
    () =>
      new THREE.WebGLRenderTarget(64, 64, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: false,
      }),
    [],
  );

  const pass = useMemo(() => {
    const material = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VS,
      fragmentShader: AURORA_FS,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCycle: { value: 52 },
        uAspect: { value: 1 },
        uScale: { value: 1.35 },
        uWarp: { value: 0.85 },
        uWhiteness: { value: 0.84 },
        uIntensity: { value: 1 },
        uTheme: { value: 0 },
        uPointer: { value: new THREE.Vector2() },
        uTop: { value: new THREE.Color() },
        uBottom: { value: new THREE.Color() },
        uHaloA: { value: new THREE.Color() },
        uHaloB: { value: new THREE.Color() },
        uHaloC: { value: new THREE.Color() },
        uHaloD: { value: new THREE.Color() },
        uAmount: { value: 1 },
        uNight: { value: color(PALETTE.night) },
        uDeepViolet: { value: color(PALETTE.deepViolet) },
        uDeepTeal: { value: color(PALETTE.deepTeal) },
        uDeepMagenta: { value: color(PALETTE.deepMagenta) },
        uLiquid: { value: new THREE.Color() },
        uLiquidHalo: { value: 0.5 },
        uBreath: { value: 0.14 },
        uBreathPeriod: { value: 14 },
      },
    });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return { material, scene, camera };
  }, []);

  // Fluide du fond : passes compilées à la première image (jamais au montage, cf. StrictMode)
  const solver = useMemo(() => new FluidSolver(), []);
  useEffect(() => () => solver.dispose(), [solver]);
  const smoke = useRef({ ready: false, idle: SMOKE_IDLE, pointer: new THREE.Vector2(), seen: false });
  const smokeTuning = useTuning((s) => s.smoke);
  const smokeOn = smokeTuning.enabled && QUALITY_PRESETS[quality].smoke;

  const background = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: FULLSCREEN_VS,
        fragmentShader: BACKGROUND_FS,
        uniforms: {
          uMap: { value: target.texture },
          uOffset: { value: null as THREE.Texture | null },
          uSmoke: { value: 0 },
          uWisp: { value: 0 },
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    [target],
  );
  useEffect(() => () => background.dispose(), [background]);

  useEffect(() => {
    const width = Math.max(64, Math.round(size.width * dpr * scale));
    const height = Math.max(64, Math.round(size.height * dpr * scale));
    target.setSize(width, height);
    pass.material.uniforms.uAspect.value = size.width / size.height;
  }, [size, dpr, scale, target, pass]);

  // Grilles du fluide : redimensionnées (contenu perdu) puis remises à zéro à l'image suivante
  useEffect(() => {
    solver.resize(size.width / Math.max(size.height, 1), smokeTuning.sim, smokeTuning.dye);
    smoke.current.ready = false;
  }, [size, solver, smokeTuning.sim, smokeTuning.dye]);

  useEffect(
    () => () => {
      target.dispose();
      pass.material.dispose();
    },
    [target, pass],
  );

  useFrame((state, delta) => {
    const all = useTuning.getState();
    const tuning = all.aurora;
    const reduced = useLab.getState().reducedMotion;
    const u = pass.material.uniforms;
    u.uTime.value += reduced ? delta * 0.25 : delta;
    u.uCycle.value = tuning.cycle;
    u.uScale.value = tuning.scale;
    u.uWarp.value = tuning.warp;
    u.uWhiteness.value = tuning.whiteness;
    u.uIntensity.value = tuning.intensity;
    u.uLiquidHalo.value = tuning.liquidHalo;
    u.uTheme.value = flaskRuntime.theme;
    u.uLiquid.value.copy(flaskRuntime.colorPastel);
    blendPalette(u, all);
    // Parallaxe du plan le plus lointain
    const k = reduced ? 0 : tuning.pointerParallax;
    const pointer = u.uPointer.value as THREE.Vector2;
    pointer.x = THREE.MathUtils.damp(pointer.x, -state.pointer.x * k, 2, delta);
    pointer.y = THREE.MathUtils.damp(pointer.y, -state.pointer.y * k, 2, delta);

    u.uBreath.value = reduced ? 0 : tuning.breath;
    u.uBreathPeriod.value = tuning.breathPeriod;

    const previous = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.render(pass.scene, pass.camera);
    gl.setRenderTarget(previous);

    stirBackground(state, delta, reduced);
  }, -2);

  /** Le pointeur remue le fond : courant injecté là où il passe, volutes qui se referment lentement. */
  function stirBackground(state: { pointer: THREE.Vector2 }, delta: number, reduced: boolean) {
    const s = useTuning.getState().smoke;
    const bu = background.uniforms;
    const run = smoke.current;
    if (!smokeOn || reduced) {
      bu.uSmoke.value = 0;
      run.seen = false;
      return;
    }
    if (!run.ready) {
      run.ready = true;
      solver.precompile(gl);
      solver.clear(gl);
      run.idle = SMOKE_IDLE;
    }
    const dt = Math.min(delta, 1 / 30);
    // Pointeur en UV d'écran ; le premier relevé ne pousse rien (pas de saut depuis le centre)
    const x = state.pointer.x * 0.5 + 0.5;
    const y = state.pointer.y * 0.5 + 0.5;
    const dx = x - run.pointer.x;
    const dy = y - run.pointer.y;
    const moved = run.seen && dx * dx + dy * dy > 1e-8 && dx * dx + dy * dy < 0.04;
    run.pointer.set(x, y);
    run.seen = true;
    if (moved && dt > 0) {
      // Impulsion en texels de grille par seconde : le courant suit la vitesse du geste
      force.set((dx / dt / solver.simTexel.x) * s.force, (dy / dt / solver.simTexel.y) * s.force);
      solver.splat(gl, run.pointer, force, NO_DYE, 0, s.radius);
      run.idle = 0;
    } else {
      run.idle += dt;
    }
    if (run.idle < SMOKE_IDLE) {
      solver.step(gl, {
        dt,
        curl: s.curl,
        iterations: s.iterations,
        velocityDissipation: s.velocityDissipation,
        dyeDissipation: s.relax,
        dyeMode: 'offset',
      });
    }
    bu.uOffset.value = solver.dye.read.texture;
    bu.uSmoke.value = s.amount;
    bu.uWisp.value = s.wisp;
  }

  return (
    <mesh renderOrder={-1000} frustumCulled={false} material={background}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
