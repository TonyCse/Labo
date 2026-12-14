import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { viewRuntime } from '@/components/canvas/viewRuntime';
import { balloonColor } from '@/components/contact/variants/balloon/balloonColor';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { QUALITY_PRESETS, TUNNEL_WORDS, type Tuning } from '@/config/experience';
import { hueShift, rgbToThree } from '@/lib/colors';
import { seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { galaxyView, layoutRings, pathPoint, resetGalaxyView, updateGalaxyView, wordDepth } from './galaxyView';
import { STAR_FS, STAR_VS, starColor } from './starShader';
import { tunnelRuntime } from './tunnelRuntime';
import { arrival, pinkFactor, ringsFactor, smoothstep } from './tunnelTimeline';

// Tunnel galactique (étape F, maquette `docs/da-v2/tunnel.png`) : la caméra suit une hélice qui se
// resserre jusqu'à la lumière du bout et traverse des anneaux très fins comme des portes. Chaque
// anneau reste discret sauf deux arcs brillants (tête franche, longue traîne) décalés d'un anneau à
// l'autre : ils dessinent une spirale et tournent lentement ; seuls les arcs passent le seuil du bloom.
// Poussière en traînées étirées par la vitesse, étoiles proches en parallaxe (le ciel et les étoiles
// lointaines : GalaxySky). T1 : anneaux allumés en cascade à la sortie de la fumée ; T2 : la lumière
// du bout (le ballon vu de loin) et les anneaux du fond virent au rose. Mots : DOM au centre, placés ici.

const RING_SEGMENTS = 256;

type TunnelTuning = Tuning['tunnel'];

const RING_VS = /* glsl */ `
attribute vec2 aRing;
attribute vec4 iCenter;
attribute vec3 iBasisX;
attribute vec3 iBasisY;
attribute vec4 iParams;
uniform float uPixelWorld;
uniform float uWidth;
uniform float uPixels;
varying float vAngle;
varying float vSide;
varying float vDist;
varying float vEnergy;
varying vec4 vParams;
void main() {
  float a = aRing.x;
  vec3 radial = cos(a) * iBasisX + sin(a) * iBasisY;
  vec3 tangent = -sin(a) * iBasisX + cos(a) * iBasisY;
  vec4 world = modelMatrix * vec4(iCenter.xyz + radial * iCenter.w, 1.0);
  vec3 toCam = cameraPosition - world.xyz;
  float dist = max(length(toCam), 1e-4);
  // Ruban toujours face a la camera, jamais plus fin qu'un pixel (energie conservee au-dela)
  vec3 side = normalize(cross(normalize(mat3(modelMatrix) * tangent), toCam / dist));
  float halfWidth = max(uWidth, dist * uPixelWorld * uPixels);
  world.xyz += side * aRing.y * halfWidth * 3.0;
  vEnergy = uWidth / halfWidth;
  vSide = aRing.y * 3.0;
  vAngle = a;
  vDist = dist;
  vParams = iParams;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const RING_FS = /* glsl */ `
uniform float uTime;
uniform float uBase;
uniform float uArc;
uniform float uArcLength;
uniform float uArcStep;
uniform float uArcSpeed;
uniform float uSpace;
uniform float uDepth;
uniform float uPink;
uniform float uTint;
uniform vec3 uFormula;
uniform vec3 uExitTint;
varying float vAngle;
varying float vSide;
varying float vDist;
varying float vEnergy;
varying vec4 vParams;

float wrapAngle(float x) {
  return mod(x + 3.14159265, 6.2831853) - 3.14159265;
}

// Arc brillant : tete franche, longue traine derriere (sens de rotation)
float comet(float d, float tail) {
  return d > 0.0 ? exp(-d * d / 0.03) : exp(-pow(-d / tail, 1.6));
}

void main() {
  float x = vSide;
  float profile = (exp(-x * x * 2.2) + exp(-abs(x) * 1.7) * 0.16) * vEnergy;
  float seed = vParams.z;
  float phase = vParams.x * uArcStep + seed * 0.7 + uTime * uArcSpeed * (0.7 + 0.6 * seed);
  float arc1 = comet(wrapAngle(vAngle - phase), uArcLength);
  float arc2 = comet(wrapAngle(vAngle - phase - 3.14159265 * (0.86 + 0.28 * seed)), uArcLength * 0.55);
  float arcs = arc1 + arc2 * 0.4;
  vec3 line = mix(vec3(0.74, 0.83, 1.0), uFormula, uTint);
  vec3 hot = mix(vec3(1.0, 0.99, 0.97), uFormula, uTint * 0.3);
  vec3 col = line * uBase + hot * arcs * uArc;
  // T2 : le rose du bout gagne les anneaux lointains
  float far = smoothstep(uDepth * 0.1, uDepth * 0.5, vDist);
  col = mix(col, uExitTint * (uBase + arcs * uArc), uPink * far);
  // T1 : allumage en cascade, de l'avant vers le fond
  float threshold = 0.3 + 0.6 * clamp(vDist / uDepth, 0.0, 1.0);
  float lit = smoothstep(threshold, threshold + 0.08, uSpace);
  // Pres de la camera (porte franchie) et au loin : fondu
  float fade = smoothstep(0.35, 2.2, vDist) * (1.0 - smoothstep(uDepth * 0.55, uDepth, vDist));
  gl_FragColor = vec4(col * profile * lit * fade, 1.0);
  #include <colorspace_fragment>
}`;

const DUST_VS = /* glsl */ `
attribute vec2 aQuad;
attribute vec4 iDust;
uniform vec3 uMotion;
uniform vec2 uResolution;
uniform float uWidthPx;
uniform float uTime;
varying float vAlong;
varying float vSide;
varying float vEnergy;
varying float vFade;
void main() {
  vec3 head = iDust.xyz + vec3(sin(uTime * 0.3 + iDust.w * 40.0), cos(uTime * 0.23 + iDust.w * 70.0), 0.0) * 0.05;
  vec4 ch = projectionMatrix * modelViewMatrix * vec4(head, 1.0);
  vec4 ct = projectionMatrix * modelViewMatrix * vec4(head + uMotion, 1.0);
  if (ch.w < 0.2) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vFade = 0.0;
    return;
  }
  if (ct.w < 0.2) ct = ch;
  vec2 half_ = uResolution * 0.5;
  vec2 sh = ch.xy / ch.w * half_;
  vec2 st = ct.xy / ct.w * half_;
  vec2 span = st - sh;
  float len = length(span);
  vec2 dir = len > 0.001 ? span / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  // Plus proche, plus epaisse ; la traine s'allonge avec la vitesse
  float w = uWidthPx * clamp(6.0 / ch.w, 0.6, 3.0) * (0.6 + iDust.w * 0.8);
  vec2 p = mix(sh, st, aQuad.x) + nrm * aQuad.y * w + dir * (aQuad.x * 2.0 - 1.0) * w;
  gl_Position = vec4(p / half_ * ch.w, ch.z, ch.w);
  vAlong = aQuad.x;
  vSide = aQuad.y;
  // Etiree, la trainee s'eteint moins vite que sa longueur (sinon elle disparait a pleine vitesse)
  vEnergy = inversesqrt(1.0 + len / (w * 4.0));
  vFade = smoothstep(0.4, 2.0, ch.w) * (1.0 - smoothstep(14.0, 24.0, ch.w));
}`;

const DUST_FS = /* glsl */ `
uniform vec3 uFormula;
uniform float uTint;
uniform float uIntensity;
uniform float uSpace;
varying float vAlong;
varying float vSide;
varying float vEnergy;
varying float vFade;
void main() {
  float across = exp(-vSide * vSide * 3.0);
  float along = 1.0 - vAlong * 0.85;
  vec3 col = mix(vec3(0.8, 0.87, 1.0), uFormula, uTint * 1.4);
  gl_FragColor = vec4(col * across * along * vEnergy * vFade * uIntensity * uSpace, 1.0);
  #include <colorspace_fragment>
}`;

const LIGHT_VS = /* glsl */ `
uniform float uLightRadius;
varying vec2 vUv;
void main() {
  vUv = position.xy;
  // Panneau toujours face camera
  vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  center.xy += position.xy * uLightRadius;
  gl_Position = projectionMatrix * center;
}`;

const LIGHT_FS = /* glsl */ `
uniform vec3 uFormula;
uniform float uLightIntensity;
uniform float uSpace;
uniform float uArrival;
uniform float uTime;
uniform vec3 uExitTint;
uniform float uExitMix;
varying vec2 vUv;
void main() {
  vec2 p = vUv;
  float r = length(p);
  if (r > 1.0) discard;
  float edge = 1.0 - smoothstep(0.6, 1.0, r);
  // Coeur : le ballon vu de loin, un peu plus haut que large, son noeud dessous quand il rosit
  vec2 b = vec2(p.x, (p.y - 0.012) * mix(1.0, 0.84, uExitMix));
  float core = exp(-dot(b, b) * 38.0);
  float knot = exp(-(p.x * p.x * 900.0 + (p.y + 0.19) * (p.y + 0.19) * 1400.0)) * uExitMix * 0.9;
  float halo = exp(-r * mix(5.0, 3.4, uExitMix)) * edge;
  // Rayons tres fins qui tournent lentement
  float angle = atan(p.y, p.x);
  float rays = pow(abs(sin(angle * 6.0 + uTime * 0.15)), 24.0) * exp(-r * 3.5) * 0.12 * edge;
  // Blanc-bleu au depart, rose au bout
  vec3 cool = mix(vec3(0.7, 0.82, 1.0), uFormula, 0.18);
  vec3 tint = mix(cool, uExitTint, uExitMix);
  vec3 coreCol = mix(vec3(1.0), mix(vec3(1.0), uExitTint, 0.5), uExitMix);
  vec3 col = coreCol * (core * 2.6 + knot) + tint * (halo * mix(0.9, 1.45, uExitMix) + rays);
  gl_FragColor = vec4(col * uLightIntensity * uSpace * (0.6 + uArrival * 0.45), 1.0);
  #include <colorspace_fragment>
}`;

/** Ruban d'un anneau (angle, côté) instancié sur les anneaux posés le long de la trajectoire. */
function createRingGeometry(layout: ReturnType<typeof layoutRings>) {
  const geometry = new THREE.InstancedBufferGeometry();
  const ring = new Float32Array((RING_SEGMENTS + 1) * 2 * 2);
  const index: number[] = [];
  for (let j = 0; j <= RING_SEGMENTS; j++) {
    const angle = (j / RING_SEGMENTS) * Math.PI * 2;
    ring.set([angle, -1, angle, 1], j * 4);
    if (j < RING_SEGMENTS) {
      const a = j * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RING_SEGMENTS + 1) * 2 * 3), 3));
  geometry.setAttribute('aRing', new THREE.BufferAttribute(ring, 2));
  geometry.setAttribute('iCenter', new THREE.InstancedBufferAttribute(layout.center, 4));
  geometry.setAttribute('iBasisX', new THREE.InstancedBufferAttribute(layout.basisX, 3));
  geometry.setAttribute('iBasisY', new THREE.InstancedBufferAttribute(layout.basisY, 3));
  geometry.setAttribute('iParams', new THREE.InstancedBufferAttribute(layout.params, 4));
  geometry.instanceCount = layout.count;
  return geometry;
}

/** Poussière : grains autour de la trajectoire, dessinés en traînées (quad entre tête et queue). */
function createDust(count: number, tuning: TunnelTuning) {
  const random = seededRandom(41);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 1, 3, 2]);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('aQuad', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), 2));
  const dust = new Float32Array(count * 4);
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const s = -3 + random() * (tuning.lightAt + 6);
    pathPoint(s, tuning, p);
    const r = 0.2 + Math.pow(random(), 0.8) * 3.4;
    const a = random() * Math.PI * 2;
    dust.set([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.z, random()], i * 4);
  }
  geometry.setAttribute('iDust', new THREE.InstancedBufferAttribute(dust, 4));
  geometry.instanceCount = count;
  return geometry;
}

/** Étoiles proches : coquille large autour de la trajectoire, défilent en parallaxe. */
function createNearStars(count: number, tuning: TunnelTuning) {
  const random = seededRandom(97);
  const positions = new Float32Array(count * 3);
  const stars = new Float32Array(count * 4);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const s = -12 + random() * (tuning.lightAt + 52);
    pathPoint(s, tuning, p);
    const r = 4.5 + Math.pow(random(), 0.6) * 24;
    const a = random() * Math.PI * 2;
    positions.set([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.z], i * 3);
    stars.set([0.9 + Math.pow(random(), 5) * 3.2, random(), random(), 0.35 + Math.pow(random(), 3) * 1.6], i * 4);
    starColor(random(), color);
    colors.set([color.r, color.g, color.b], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aStar', new THREE.BufferAttribute(stars, 4));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

const anchor = new THREE.Vector3();
const lightPoint = new THREE.Vector3();
/** Dernier avancement appliqué à la chronologie GSAP de chaque mot (on ne rejoue que s'il change). */
const wordProgress: number[] = [];

/**
 * Mots au centre (Rossinavi) : nés au loin en vapeur (graisse fine, flou), ils se condensent lettre par
 * lettre (chronologie GSAP de la section, scrubée ici), grandissent avec la perspective puis la caméra
 * les traverse (flou et fondu). Écritures DOM directes, aucune transition CSS sur transform.
 */
function placeWords(camera: THREE.Camera, width: number, height: number, reduced: boolean, t: TunnelTuning) {
  const space = flaskRuntime.space;
  const visibleSky = smoothstep(space, 0.6, 1) * (1 - tunnelRuntime.smokeCover);
  TUNNEL_WORDS.forEach((word, i) => {
    const el = tunnelRuntime.words[i];
    if (!el) return;
    const s = wordDepth(word.at, t);
    const d = s - galaxyView.s;
    const opacity = reduced
      ? 0
      : visibleSky * smoothstep(d, t.wordsGone, t.wordsFade) * (1 - smoothstep(d, t.wordsBorn - 0.5, t.wordsBorn));
    if (opacity < 0.01 || d <= 0) {
      if (el.style.visibility !== 'hidden') {
        el.style.visibility = 'hidden';
        el.style.opacity = '0';
      }
      return;
    }
    // Condensation : 0 à la naissance, 1 au repos (graisse maximale, net)
    const condense = 1 - smoothstep(d, t.wordsRest, t.wordsBorn);
    const timeline = tunnelRuntime.timelines[i];
    if (timeline && Math.abs((wordProgress[i] ?? -1) - condense) > 0.001) {
      wordProgress[i] = condense;
      timeline.progress(condense);
    }
    pathPoint(s, t, anchor).applyMatrix4(galaxyView.inverse);
    // Derrière la caméra : rien à projeter
    if (anchor.z > -0.05) return;
    anchor.applyMatrix4(camera.projectionMatrix);
    const cx = width / 2;
    const cy = height / 2;
    const x = THREE.MathUtils.lerp(cx + (anchor.x * width) / 2, cx, t.wordsCenter);
    const y = THREE.MathUtils.lerp(cy - (anchor.y * height) / 2, cy, t.wordsCenter);
    const scale = t.wordsRest / d;
    // Traversée : le mot se brouille en passant la caméra
    const blur = (1 - smoothstep(d, t.wordsGone, t.wordsFade)) * 14;
    const tiltY = ((x - cx) / width) * 24;
    const tiltX = (-(y - cy) / height) * 18;
    el.style.visibility = 'visible';
    el.style.opacity = opacity.toFixed(3);
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
    el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : '';
  });
}

function hideWords() {
  tunnelRuntime.words.forEach((el) => {
    if (el && el.style.visibility !== 'hidden') {
      el.style.visibility = 'hidden';
      el.style.opacity = '0';
    }
  });
}

/** Teinte de la formule pour les anneaux, la poussière et la lumière (fil rouge). */
function formulaTint(color: string | null, target: THREE.Color) {
  if (!color) return target.set('#BFD3FF');
  return rgbToThree(hueShift(color, 0, 0.82, 0.12), target);
}

/** Portrait : l'hélice se resserre (champ horizontal étroit : la lumière du bout resterait hors cadre). */
function framedTuning(tuning: TunnelTuning, width: number, height: number): TunnelTuning {
  const portrait = THREE.MathUtils.smoothstep(1 - width / Math.max(height, 1), 0, 0.35);
  // Arrondi : la trajectoire n'est recalculée qu'à un changement notable de format
  const scale = Math.round(THREE.MathUtils.lerp(1, tuning.helixPortrait, portrait) * 20) / 20;
  return scale === 1 ? tuning : { ...tuning, helix: tuning.helix * scale };
}

export function GalaxyTunnel() {
  const quality = useLab((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const size = useThree((s) => s.size);
  const rawTuning = useTuning((s) => s.tunnel);
  const tuning = useMemo(() => framedTuning(rawTuning, size.width, size.height), [rawTuning, size.width, size.height]);
  const framed = useRef(tuning);
  useEffect(() => {
    framed.current = tuning;
  }, [tuning]);
  const group = useRef<THREE.Group>(null);
  const light = useRef<THREE.Mesh>(null);

  const layout = useMemo(() => layoutRings(tuning), [tuning]);
  const rings = useMemo(() => createRingGeometry(layout), [layout]);
  useEffect(() => () => rings.dispose(), [rings]);
  const dust = useMemo(() => createDust(preset.tunnelDust, tuning), [preset.tunnelDust, tuning]);
  useEffect(() => () => dust.dispose(), [dust]);
  const stars = useMemo(() => createNearStars(preset.tunnelStars, tuning), [preset.tunnelStars, tuning]);
  useEffect(() => () => stars.dispose(), [stars]);

  const shared = useMemo(
    () => ({
      uTime: { value: 0 },
      uSpace: { value: 0 },
      uFormula: { value: new THREE.Color('#BFD3FF') },
      uTint: { value: 0.25 },
      uExitTint: { value: new THREE.Color('#ffffff') },
    }),
    [],
  );

  const { material: ringMaterial, uniforms: ringUniforms } = useShaderMaterial(() => ({
    vertexShader: RING_VS,
    fragmentShader: RING_FS,
    transparent: true,
    depthWrite: false,
    // Rubans et traînées construits à l'écran : leur sens de parcours dépend du regard
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      ...shared,
      uPixelWorld: { value: 0.001 },
      uWidth: { value: 0.0045 },
      uPixels: { value: 1.1 },
      uBase: { value: 0.3 },
      uArc: { value: 5 },
      uArcLength: { value: 1.4 },
      uArcStep: { value: 0.95 },
      uArcSpeed: { value: 0.05 },
      uDepth: { value: 64 },
      uPink: { value: 0 },
    },
  }));
  const { material: dustMaterial, uniforms: dustUniforms } = useShaderMaterial(() => ({
    vertexShader: DUST_VS,
    fragmentShader: DUST_FS,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      ...shared,
      uMotion: { value: new THREE.Vector3() },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uWidthPx: { value: 1.4 },
      uIntensity: { value: 0.9 },
    },
  }));
  const { material: starMaterial, uniforms: starUniforms } = useShaderMaterial(() => ({
    vertexShader: STAR_VS,
    fragmentShader: STAR_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uReveal: { value: 1 },
      uTwinkle: { value: 0.35 },
      uNear: { value: 1 },
      uOpacity: { value: 0 },
    },
  }));
  const { material: lightMaterial, uniforms: lightUniforms } = useShaderMaterial(() => ({
    vertexShader: LIGHT_VS,
    fragmentShader: LIGHT_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      ...shared,
      uLightRadius: { value: 2.6 },
      uLightIntensity: { value: 2.2 },
      uArrival: { value: 0 },
      uExitMix: { value: 0 },
    },
  }));

  // Développement : caméra virtuelle inspectable depuis la console et les scripts de capture
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { __galaxy: galaxyView });
  }, []);

  // T2 : la lumière du bout prend le rose du ballon (« au bout du tunnel, c'est rose »)
  useEffect(() => {
    const apply = () => {
      shared.uExitTint.value.set(balloonColor());
      formulaTint(useLab.getState().recipeColor, shared.uFormula.value);
    };
    apply();
    return useLab.subscribe((s) => s.recipeColor, apply);
  }, [shared]);

  // Caméra virtuelle : avant tout ce qui lit sa pose (ciel, étoiles, mots)
  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const space = flaskRuntime.space;
    const visible = space > 0.004;
    g.visible = visible;
    if (!visible) {
      resetGalaxyView();
      hideWords();
      return;
    }
    const { reducedMotion } = useLab.getState();
    updateGalaxyView({
      camera: state.camera,
      progress: scrollRuntime.tunnel,
      rush: reducedMotion ? 0 : universeRuntime.rush,
      reduced: reducedMotion,
      pointerX: state.pointer.x,
      pointerY: state.pointer.y,
      delta,
      tuning: framed.current,
    });
    g.matrix.copy(galaxyView.matrix);
    g.matrixWorldNeedsUpdate = true;
    placeWords(state.camera, state.size.width, state.size.height, reducedMotion, framed.current);
  }, -8);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g?.visible) return;
    const t = framed.current;
    const { reducedMotion } = useLab.getState();
    const progress = scrollRuntime.tunnel;
    const space = flaskRuntime.space;
    const rush = reducedMotion ? 0 : universeRuntime.rush;
    const dt = Math.min(delta, 1 / 30);
    const camera = state.camera as THREE.PerspectiveCamera;

    shared.uTime.value += reducedMotion ? 0 : dt;
    // T1 : le tunnel émerge du trou de fumée (anneaux allumés en cascade de l'avant vers le fond)
    shared.uSpace.value = Math.min(space, ringsFactor(progress));
    shared.uTint.value = t.formulaTint;

    const end = arrival(progress);
    const pink = reducedMotion ? end : pinkFactor(progress);
    const r = ringUniforms;
    r.uPixelWorld.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(state.size.height, 1);
    r.uWidth.value = t.ringWidth;
    r.uPixels.value = t.ringPixels;
    r.uBase.value = t.ringBase;
    r.uArc.value = t.arcIntensity;
    r.uArcLength.value = t.arcLength;
    r.uArcStep.value = t.arcStep;
    r.uArcSpeed.value = reducedMotion ? 0 : t.arcSpeed;
    r.uDepth.value = t.depth;
    r.uPink.value = Math.min(1, pink * 0.85 + rush);

    // Traînées : vecteur du mouvement de la caméra pendant l'« exposition » (sens de la marche)
    const d = dustUniforms;
    const streak = reducedMotion ? 0 : Math.min(galaxyView.speed * t.dustExposure, 3.5);
    d.uMotion.value.copy(galaxyView.forward).multiplyScalar(streak);
    d.uResolution.value.set(state.size.width, state.size.height);
    d.uWidthPx.value = t.dustWidth;
    d.uIntensity.value = t.dustIntensity;

    const st = starUniforms;
    st.uTime.value = shared.uTime.value;
    st.uPixelRatio.value = state.viewport.dpr;
    st.uReveal.value = flaskRuntime.starReveal;
    st.uTwinkle.value = reducedMotion ? 0 : t.twinkle;
    st.uOpacity.value = space * t.starsNear;

    const l = lightUniforms;
    l.uArrival.value = end;
    l.uLightRadius.value = t.lightRadius * THREE.MathUtils.lerp(1, 0.7, viewRuntime.portrait) * (1 + rush * 2.4);
    l.uLightIntensity.value = t.lightIntensity * (1 + rush * 1.2);
    l.uExitMix.value = Math.min(1, pink + rush * 1.6);
    if (light.current) light.current.position.copy(pathPoint(t.lightAt, t, lightPoint));
  }, -1);

  return (
    <group ref={group} visible={false} matrixAutoUpdate={false} userData={{ precompile: true }}>
      <points geometry={stars} material={starMaterial} renderOrder={-890} frustumCulled={false} />
      <mesh ref={light} material={lightMaterial} renderOrder={-880} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <mesh geometry={rings} material={ringMaterial} renderOrder={-420} frustumCulled={false} />
      <mesh geometry={dust} material={dustMaterial} renderOrder={-410} frustumCulled={false} />
    </group>
  );
}
