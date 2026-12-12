import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { PALETTE, QUALITY_PRESETS, type Tuning } from '@/config/experience';
import { journeyRuntime } from '@/lib/journey';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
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

const BACKGROUND_FS = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
  #include <colorspace_fragment>
}`;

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
      },
    });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return { material, scene, camera };
  }, []);

  const backgroundUniforms = useMemo(() => ({ uMap: { value: target.texture } }), [target]);

  useEffect(() => {
    const width = Math.max(64, Math.round(size.width * dpr * scale));
    const height = Math.max(64, Math.round(size.height * dpr * scale));
    target.setSize(width, height);
    pass.material.uniforms.uAspect.value = size.width / size.height;
  }, [size, dpr, scale, target, pass]);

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

    const previous = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.render(pass.scene, pass.camera);
    gl.setRenderTarget(previous);
  }, -2);

  return (
    <mesh renderOrder={-1000} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        vertexShader={FULLSCREEN_VS}
        fragmentShader={BACKGROUND_FS}
        uniforms={backgroundUniforms}
        depthTest={false}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}
