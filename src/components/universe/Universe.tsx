import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { viewRuntime } from '@/components/canvas/viewRuntime';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { PALETTE, QUALITY_PRESETS, UNIVERSE_EYES, type EyeFrame } from '@/config/experience';
import { hueShift, parseRgb, rgbToThree, shadeOklch, towards } from '@/lib/colors';
import { mix, organicNoise, seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { DUST_FS, DUST_VS, EYE_FS, EYE_VS, VEIL_FS, VEIL_VS } from './shaders';
import { isLookRequested, moodAge as readMoodAge, universeRuntime } from './universeRuntime';
import { WAKE_AT } from './universeTimeline';

// Nouvel univers (scène 5) : au bout du tunnel, on traverse la lumière (voile blanc) et l'on
// arrive dans un ciel peuplé d'yeux qui s'éveillent, suivent le curseur (ou le champ du
// formulaire en cours), clignent et réagissent. Iris à la couleur de la formule (fil rouge).

/** Plan d'un œil (repère du shader : demi-largeur 1), marge pour les rayons et le halo. */
const EYE_PLANE: [number, number] = [2.9, 2.7];
/** Ordre d'ouverture au réveil (s). */
const WAKE_DELAYS = [0, 0.22, 0.5, 0.64, 0.78];
const FALLBACK_COLOR = '#9B5CFF';

/** Zones de texte (fractions d'écran : xmin, ymin, xmax, ymax) où la poussière se fait discrète. */
type Keep = [number[], number[]];
const KEEP_LANDSCAPE: Keep = [
  [-1.3, -1.3, -0.18, -0.08],
  [0.5, -1.3, 1.3, -0.72],
];
const KEEP_PORTRAIT: Keep = [
  [-1.3, -1.3, 1.3, -0.18],
  [0, 0, 0, 0],
];
const NO_KEEP: Keep = [
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];

const smooth = (t: number) => t * t * (3 - 2 * t);
const smoothstep = (x: number, a: number, b: number) => smooth(THREE.MathUtils.clamp((x - a) / (b - a), 0, 1));

/** Ouverture qui dépasse un peu (l'œil s'écarquille en s'éveillant). */
function easeOutBack(t: number) {
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

/** Fermeture de la paupière pendant un clignement (0 → 1 → 0 en ≈ 0,24 s). */
function blinkClosure(age: number) {
  if (age < 0 || age > 0.26) return 0;
  if (age < 0.075) return smooth(age / 0.075);
  if (age < 0.11) return 1;
  return 1 - smooth((age - 0.11) / 0.15);
}

/** Réaction : montée, maintien, retombée (s). */
function envelope(age: number, rise: number, hold: number, fall: number) {
  if (age < 0) return 0;
  if (age < rise) return smooth(age / rise);
  if (age < rise + hold) return 1;
  return 1 - smooth(Math.min((age - rise - hold) / fall, 1));
}

function lerpFrame(a: EyeFrame, b: EyeFrame, t: number): [number, number, number] {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}

/** Clic ou survol sur un élément d'interface posé par-dessus le canvas : les yeux l'ignorent. */
function overInterface(target: EventTarget | null) {
  return target instanceof Element && target.closest('a, button, input, select, textarea, label, [data-ui]') !== null;
}

function createEyeUniforms(seed: number) {
  return {
    uTop: { value: 0 },
    uBottom: { value: 0.42 },
    uRaysUp: { value: 0 },
    uGaze: { value: new THREE.Vector2() },
    uIris: { value: 0.4 },
    uPupil: { value: 0.36 },
    uLine: { value: 0.05 },
    uTheme: { value: 0 },
    uNeon: { value: 2.4 },
    uHalo: { value: 0.45 },
    uAlpha: { value: 0 },
    uTime: { value: 0 },
    uSeed: { value: seed },
    uGlint: { value: 0 },
    uInk: { value: new THREE.Color(PALETTE.ink) },
    uSclera: { value: new THREE.Color('#ffffff') },
    uIrisColor: { value: new THREE.Color(FALLBACK_COLOR) },
    uIrisDeep: { value: new THREE.Color(FALLBACK_COLOR) },
    uIrisLight: { value: new THREE.Color(FALLBACK_COLOR) },
    uNeonA: { value: new THREE.Color(PALETTE.neonCyan) },
    uNeonB: { value: new THREE.Color(PALETTE.neonMagenta) },
  };
}

type EyeUniforms = ReturnType<typeof createEyeUniforms>;

/** État vivant d'un œil (hors React). */
interface EyeRig {
  material: THREE.ShaderMaterial;
  uniforms: EyeUniforms;
  random: () => number;
  seed: number;
  gaze: THREE.Vector2;
  /** Regard au repos : point visé (NDC) ou la personne en face, renouvelé de temps en temps. */
  idle: THREE.Vector2;
  idleViewer: boolean;
  nextIdle: number;
  saccade: THREE.Vector2;
  nextSaccade: number;
  blinkAt: number;
  nextBlink: number;
  doubleAt: number;
  pupil: number;
  hover: number;
  hovered: boolean;
}

function createRigs(): EyeRig[] {
  return UNIVERSE_EYES.map((_, index) => {
    const random = seededRandom(101 + index * 37);
    const seed = random() * 10;
    const uniforms = createEyeUniforms(seed);
    const material = new THREE.ShaderMaterial({
      vertexShader: EYE_VS,
      fragmentShader: EYE_FS,
      uniforms,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    return {
      material,
      uniforms,
      random,
      seed,
      gaze: new THREE.Vector2(),
      idle: new THREE.Vector2(),
      idleViewer: true,
      nextIdle: 0,
      saccade: new THREE.Vector2(),
      nextSaccade: 0,
      blinkAt: -10,
      nextBlink: 0,
      doubleAt: -1,
      pupil: 0.3,
      hover: 0,
      hovered: false,
    };
  });
}

/** Iris (formule décalée en teinte selon l'œil), néons du mode sombre. */
function applyEyeColors(rigs: EyeRig[], color: string | null) {
  const base = parseRgb(color ?? FALLBACK_COLOR);
  rigs.forEach((rig, index) => {
    const hue = UNIVERSE_EYES[index].hue;
    const iris = hue === 0 ? base : hueShift(base, hue);
    const u = rig.uniforms;
    rgbToThree(iris, u.uIrisColor.value);
    rgbToThree(shadeOklch(iris, -0.2, 0.01), u.uIrisDeep.value);
    rgbToThree(towards(shadeOklch(iris, 0.12, 0), '#ffffff', 0.25), u.uIrisLight.value);
    rgbToThree(hueShift(base, hue, 0.84, 0.16), u.uNeonA.value);
    rgbToThree(hueShift(base, hue + 150, 0.74, 0.19), u.uNeonB.value);
  });
}

function createDust(count: number) {
  const random = seededRandom(57);
  const dust = new Float32Array(count * 4);
  const look = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    dust[i * 4] = (random() * 2 - 1) * 1.12;
    dust[i * 4 + 1] = (random() * 2 - 1) * 1.08;
    dust[i * 4 + 2] = -0.5 - random() * 7;
    dust[i * 4 + 3] = random();
    // Une étincelle pour six points
    look[i * 4] = random() < 0.16 ? 1 : 0;
    look[i * 4 + 1] = random();
    look[i * 4 + 2] = random();
    look[i * 4 + 3] = random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aDust', new THREE.BufferAttribute(dust, 4));
  geometry.setAttribute('aLook', new THREE.BufferAttribute(look, 4));
  return geometry;
}

const projected = new THREE.Vector3();
const local = new THREE.Vector3();

export function Universe() {
  const quality = useLab((s) => s.quality);
  const dustCount = QUALITY_PRESETS[quality].universeDust;
  const group = useRef<THREE.Group>(null);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const veil = useRef<THREE.Mesh>(null);
  const clock = useRef({ time: 0, awakeAt: -1, lastMove: -10, pointer: new THREE.Vector2(), hovered: false });

  const rigs = useMemo(() => createRigs(), []);
  useEffect(() => () => rigs.forEach((rig) => rig.material.dispose()), [rigs]);
  const eyeGeometry = useMemo(() => new THREE.PlaneGeometry(EYE_PLANE[0], EYE_PLANE[1]), []);
  useEffect(() => () => eyeGeometry.dispose(), [eyeGeometry]);
  const dust = useMemo(() => createDust(dustCount), [dustCount]);
  useEffect(() => () => dust.dispose(), [dust]);
  // Les plus lointains d'abord (transparents)
  const renderOrders = useMemo(() => {
    const ranks = UNIVERSE_EYES.map((eye, index) => ({ z: eye.z, index })).sort((a, b) => a.z - b.z);
    const orders: number[] = [];
    ranks.forEach((rank, i) => (orders[rank.index] = -390 + i));
    return orders;
  }, []);

  const { material: dustMaterial, uniforms: dustUniforms } = useShaderMaterial(() => ({
    vertexShader: DUST_VS,
    fragmentShader: DUST_FS,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uDistance: { value: 6.6 },
      uTanHalf: { value: Math.tan((30 * Math.PI) / 360) },
      uAspect: { value: 1 },
      uTargetY: { value: 0 },
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uHeight: { value: 900 },
      uReveal: { value: 0 },
      uTwinkle: { value: 1 },
      uKeepA: { value: new THREE.Vector4() },
      uKeepB: { value: new THREE.Vector4() },
      uTheme: { value: 0 },
      uIntensity: { value: 1 },
      uInk: { value: new THREE.Color(PALETTE.ink) },
      uViolet: { value: new THREE.Color(PALETTE.violet) },
      uFormula: { value: new THREE.Color(FALLBACK_COLOR) },
      uNeon: { value: new THREE.Color(PALETTE.neonMagenta) },
    },
  }));

  const { material: veilMaterial, uniforms: veilUniforms } = useShaderMaterial(() => ({
    vertexShader: VEIL_VS,
    fragmentShader: VEIL_FS,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color('#ffffff') },
      uAlpha: { value: 0 },
    },
  }));

  // Fil rouge : iris, étincelles et voile prennent la couleur de la formule
  useEffect(() => {
    const apply = (color: string | null) => {
      applyEyeColors(rigs, color);
      const base = color ?? FALLBACK_COLOR;
      rgbToThree(shadeOklch(base, -0.04, 0.02), dustUniforms.uFormula.value);
      rgbToThree(hueShift(base, 150, 0.78, 0.2), dustUniforms.uNeon.value);
      rgbToThree(towards(base, '#ffffff', 0.9), veilUniforms.uColor.value);
    };
    apply(useLab.getState().recipeColor);
    return useLab.subscribe((s) => s.recipeColor, apply);
  }, [rigs, dustUniforms, veilUniforms]);

  // Curseur : invitation au clin d'œil (attribut lu par le CSS du curseur)
  const setCursorHover = (hovered: boolean) => {
    const c = clock.current;
    if (c.hovered === hovered) return;
    c.hovered = hovered;
    document.documentElement.toggleAttribute('data-eye', hovered);
  };
  useEffect(() => () => document.documentElement.removeAttribute('data-eye'), []);

  /** Le point touché est-il dans l'amande de l'œil (paupières ouvertes) ? */
  const insideEye = (index: number, point: THREE.Vector3) => {
    const mesh = meshes.current[index];
    if (!mesh) return false;
    local.copy(point);
    mesh.worldToLocal(local);
    const u = rigs[index].uniforms;
    const k = 1 - local.x * local.x;
    return Math.abs(local.x) < 1.05 && local.y < u.uTop.value * k + 0.14 && local.y > -u.uBottom.value * k - 0.14;
  };

  const onPointerMove = (index: number) => (event: ThreeEvent<PointerEvent>) => {
    if (universeRuntime.reveal < 0.5 || event.pointerType === 'touch') return;
    const hovered = !overInterface(event.nativeEvent.target) && insideEye(index, event.point);
    rigs[index].hovered = hovered;
    if (hovered) event.stopPropagation();
    setCursorHover(rigs.some((rig) => rig.hovered));
  };
  const onPointerOut = (index: number) => () => {
    rigs[index].hovered = false;
    setCursorHover(rigs.some((rig) => rig.hovered));
  };
  const onClick = (index: number) => (event: ThreeEvent<MouseEvent>) => {
    if (universeRuntime.reveal < 0.5 || overInterface(event.nativeEvent.target) || !insideEye(index, event.point)) return;
    event.stopPropagation();
    // Clin d'œil
    rigs[index].blinkAt = clock.current.time;
    rigs[index].pupil += 0.08;
  };

  useFrame((state, delta) => {
    const u = universeRuntime;
    const tuning = useTuning.getState().universe;
    const lab = useLab.getState();
    const reduced = lab.reducedMotion;

    // Voile blanc du passage de la lumière (au-dessus de tout)
    const veilAlpha = u.whiteout * tuning.whiteout;
    veilUniforms.uAlpha.value = veilAlpha;
    if (veil.current) veil.current.visible = veilAlpha > 0.002;

    const g = group.current;
    if (!g) return;
    const c = clock.current;
    g.visible = u.reveal > 0.002;
    if (!g.visible) {
      c.awakeAt = -1;
      if (c.hovered) {
        rigs.forEach((rig) => (rig.hovered = false));
        setCursorHover(false);
      }
      return;
    }

    const dt = Math.min(delta, 1 / 30);
    c.time += dt;
    const time = c.time;
    const { camera } = state;
    const theme = flaskRuntime.theme;
    const { aspect, portrait, tanHalfFov, distance, targetY } = viewRuntime;

    // Le pointeur a-t-il bougé récemment ? Sinon les yeux regardent ailleurs, à leur gré
    if (!c.pointer.equals(state.pointer)) {
      c.pointer.copy(state.pointer);
      c.lastMove = time;
    }
    const pointerActive = time - c.lastMove < 3.5;
    const looking = isLookRequested();

    // Réveil : les yeux s'ouvrent l'un après l'autre une fois le voile dissipé
    const awake = scrollRuntime.universe > WAKE_AT;
    if (awake && c.awakeAt < 0) {
      c.awakeAt = time;
      rigs.forEach((rig, i) => (rig.nextBlink = time + (WAKE_DELAYS[i] ?? 0) + 1.2 + rig.random() * 1.6));
    }
    if (!awake) c.awakeAt = -1;

    const moodAge = readMoodAge();
    const settle = smoothstep(scrollRuntime.universe, 0.5, 1);

    rigs.forEach((rig, i) => {
      const mesh = meshes.current[i];
      if (!mesh) return;
      const eye = UNIVERSE_EYES[i];
      const un = rig.uniforms;

      // Cadrage : accueil de la scène → contact, paysage → portrait
      const frame = lerpFrame(
        lerpFrame(eye.landscape.hero, eye.landscape.contact, u.contact),
        lerpFrame(eye.portrait.hero, eye.portrait.contact, u.contact),
        portrait,
      );
      const halfH = (distance - eye.z) * tanHalfFov;
      const scale = frame[2] * halfH * mix(0.86, 1, settle);
      const drift = reduced ? 0 : tuning.float * scale;
      const x = frame[0] * halfH * aspect + organicNoise(time * 0.27, rig.seed + 3) * drift * 0.6;
      const y = targetY + frame[1] * halfH + organicNoise(time * 0.35, rig.seed) * drift - (1 - settle) * 0.08 * halfH;
      mesh.position.set(x, y, eye.z);
      mesh.scale.setScalar(scale);

      // Cible du regard (NDC) : champ du formulaire, curseur, ou rêverie
      projected.set(x, y, eye.z).project(camera);
      let tx: number;
      let ty: number;
      if (looking) {
        tx = (u.look.x / state.size.width) * 2 - 1;
        ty = 1 - (u.look.y / state.size.height) * 2;
      } else if (pointerActive || reduced) {
        tx = state.pointer.x;
        ty = state.pointer.y;
      } else {
        if (time > rig.nextIdle) {
          rig.idleViewer = rig.random() < 0.4;
          rig.idle.set(rig.random() * 1.6 - 0.8, rig.random() * 1.2 - 0.6);
          rig.nextIdle = time + 1.1 + rig.random() * 2.6;
        }
        tx = rig.idleViewer ? projected.x : rig.idle.x;
        ty = rig.idleViewer ? projected.y : rig.idle.y;
      }
      const dx = (tx - projected.x) * aspect;
      const dy = ty - projected.y;
      const len = Math.hypot(dx, dy);
      const gx = dx / (len + 0.3);
      const gy = dy / (len + 0.3);
      if (!reduced && time > rig.nextSaccade) {
        rig.saccade.set((rig.random() - 0.5) * 0.05, (rig.random() - 0.5) * 0.03);
        rig.nextSaccade = time + 0.35 + rig.random() * 1.2;
      }
      const speed = reduced ? 3 : tuning.gazeSpeed;
      rig.gaze.x = THREE.MathUtils.damp(rig.gaze.x, gx * tuning.gazeX + rig.saccade.x, speed, dt);
      rig.gaze.y = THREE.MathUtils.damp(rig.gaze.y, gy * tuning.gazeY + rig.saccade.y, speed, dt);
      un.uGaze.value.copy(rig.gaze);
      // L'œil pivote un peu vers ce qu'il regarde (relief)
      mesh.rotation.set(-rig.gaze.y / Math.max(tuning.gazeY, 0.01) * tuning.turn * 0.5, (rig.gaze.x / Math.max(tuning.gazeX, 0.01)) * tuning.turn, 0);

      // Ouverture : réveil (avec un léger écarquillement), clignements, clin d'œil au clic
      let wake = 0;
      if (c.awakeAt >= 0) {
        const k = THREE.MathUtils.clamp((time - c.awakeAt - (WAKE_DELAYS[i] ?? 0)) / 0.55, 0, 1);
        wake = reduced ? (k > 0 ? 1 : 0) : easeOutBack(k);
      }
      if (!reduced && c.awakeAt >= 0) {
        if (time >= rig.nextBlink) {
          rig.blinkAt = time;
          rig.nextBlink = time + tuning.blinkMin + rig.random() * (tuning.blinkMax - tuning.blinkMin);
          rig.doubleAt = rig.random() < tuning.doubleBlink ? time + 0.34 : -1;
        }
        if (rig.doubleAt > 0 && time >= rig.doubleAt) {
          rig.blinkAt = time;
          rig.doubleAt = -1;
        }
      }
      const closure = blinkClosure(time - rig.blinkAt);

      // Humeur : yeux rieurs fermés en arcs (envoi réussi), écarquillés (erreur de saisie)
      const lag = i * 0.06;
      const smile = u.mood.kind === 'happy' ? envelope(moodAge - lag, 0.28, 1.9, 0.55) : 0;
      const widen = u.mood.kind === 'surprised' ? envelope(moodAge - lag, 0.08, 0.55, 0.45) : 0;
      const open = wake * (1 - closure) * (1 - smile * 0.94);
      const bottom = mix(0.42, -0.3, smile) - widen * 0.05;
      const topOpen = 0.6 + widen * 0.16;
      un.uTop.value = mix(-bottom, topOpen, open);
      un.uBottom.value = bottom;
      un.uRaysUp.value = smoothstep(open, 0.25, 0.75);

      rig.hover = THREE.MathUtils.damp(rig.hover, rig.hovered ? 1 : 0, 6, dt);
      const pupilTarget = 0.33 + theme * 0.08 + rig.hover * 0.1 + smile * 0.05 - widen * 0.1 - u.whiteout * 0.14;
      rig.pupil = THREE.MathUtils.damp(rig.pupil, pupilTarget, 4, dt);
      un.uPupil.value = THREE.MathUtils.clamp(rig.pupil, 0.16, 0.6);

      const far = eye.z < -2;
      un.uIris.value = tuning.iris;
      un.uLine.value = tuning.line * (far ? 1.2 : 1);
      un.uTheme.value = theme;
      un.uNeon.value = tuning.neon * (far ? 0.8 : 1);
      un.uHalo.value = tuning.halo;
      un.uAlpha.value = u.reveal * (far ? 0.92 : 1);
      un.uGlint.value = rig.hover;
      un.uTime.value = reduced ? 0 : time;
    });

    const du = dustUniforms;
    du.uDistance.value = distance;
    du.uTanHalf.value = tanHalfFov;
    du.uAspect.value = aspect;
    du.uTargetY.value = targetY;
    du.uTime.value = time;
    du.uPixelRatio.value = state.viewport.dpr;
    du.uHeight.value = state.size.height;
    du.uReveal.value = u.reveal * settle;
    du.uTwinkle.value = reduced ? 0 : 1;
    // Zones des textes de la scène (message en bas, état à droite) ; libérées pour le contact
    const keep = u.contact > 0.5 ? NO_KEEP : portrait > 0.5 ? KEEP_PORTRAIT : KEEP_LANDSCAPE;
    du.uKeepA.value.fromArray(keep[0]);
    du.uKeepB.value.fromArray(keep[1]);
    du.uTheme.value = theme;
    du.uIntensity.value = tuning.dust;
  }, -1);

  return (
    <>
      <group ref={group} visible={false} userData={{ precompile: true }}>
        <points geometry={dust} material={dustMaterial} renderOrder={-395} frustumCulled={false} />
        {rigs.map((rig, index) => (
          <mesh
            key={index}
            ref={(mesh) => {
              meshes.current[index] = mesh;
            }}
            geometry={eyeGeometry}
            material={rig.material}
            renderOrder={renderOrders[index]}
            frustumCulled={false}
            onPointerMove={onPointerMove(index)}
            onPointerOut={onPointerOut(index)}
            onClick={onClick(index)}
          />
        ))}
      </group>
      {/* Voile du passage de la lumière : plein écran, dessiné en dernier */}
      <mesh ref={veil} material={veilMaterial} renderOrder={2000} frustumCulled={false} visible={false} userData={{ precompile: true }}>
        <planeGeometry args={[2, 2]} />
      </mesh>
    </>
  );
}
