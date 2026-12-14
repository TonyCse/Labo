import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { balloonColor } from '@/components/contact/variants/balloon/balloonColor';
import { viewRuntime } from '@/components/canvas/viewRuntime';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { PALETTE, QUALITY_PRESETS, TUNNEL_WORDS } from '@/config/experience';
import { hueShift, rgbToThree } from '@/lib/colors';
import { mix, seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { tunnelRuntime } from './tunnelRuntime';
import { arrival, pinkFactor, ringsFactor, screensAhead, smoothstep, travelScreens, TUNNEL_END } from './tunnelTimeline';

// Tunnel néon (galaxie) : arches lumineuses qui défilent vers la caméra au scroll, sol à rails,
// étincelles, lumière au bout. La caméra ne bouge pas : c'est le décor qui avance. Couleurs tirées de
// la formule de la recette (fil rouge). Il émerge du trou de fumée de T1 (arches allumées en cascade) ;
// T2 : la lumière du bout est le ballon vu de loin, son cœur vire du blanc-bleu au rose et son halo
// teinte les dernières arches.

/** Distance minimale caméra ↔ arche (unités scène) avant qu'elle ne reparte au fond. */
const NEAR = 0.6;

function createUniforms() {
  return {
    uTime: { value: 0 },
    uTravel: { value: 0 },
    uSpacing: { value: 1.65 },
    uCount: { value: 26 },
    uNear: { value: NEAR },
    uCameraZ: { value: 6.6 },
    uDepth: { value: 46 },
    uSpace: { value: 0 },
    uFlicker: { value: 1 },
    uIntensity: { value: 2.6 },
    uHalfWidth: { value: 2.45 },
    uFloorY: { value: -1.45 },
    uTop: { value: 2.8 },
    uPixelRatio: { value: 1 },
    uLightDist: { value: 46 },
    uLightRadius: { value: 2.6 },
    uLightIntensity: { value: 2.2 },
    uArrival: { value: 0 },
    uColorA: { value: new THREE.Color(PALETTE.neonCyan) },
    uColorB: { value: new THREE.Color(PALETTE.neonMagenta) },
    uColorC: { value: new THREE.Color('#9B5CFF') },
    uNight: { value: new THREE.Color(PALETTE.night) },
    /** Rose du ballon pris par la lumière du bout (T2), et par les dernières arches. */
    uExitTint: { value: new THREE.Color('#ffffff') },
    uExitMix: { value: 0 },
    uPink: { value: 0 },
  };
}

type TunnelUniforms = ReturnType<typeof createUniforms>;

/** Trois néons dérivés de la formule : sa teinte, une teinte contrastée, une teinte voisine. */
function applyColors(u: TunnelUniforms, color: string | null) {
  if (!color) {
    u.uColorA.value.set(PALETTE.neonCyan);
    u.uColorB.value.set(PALETTE.neonMagenta);
    u.uColorC.value.set('#9B5CFF');
    return;
  }
  rgbToThree(hueShift(color, 0, 0.8, 0.19), u.uColorA.value);
  rgbToThree(hueShift(color, 150, 0.76, 0.17), u.uColorB.value);
  rgbToThree(hueShift(color, -48, 0.7, 0.21), u.uColorC.value);
}

const RING_VS = /* glsl */ `
attribute float aIndex;
uniform float uTravel;
uniform float uSpacing;
uniform float uCount;
uniform float uNear;
uniform float uCameraZ;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vDist;
varying float vAlong;
varying float vIndex;
void main() {
  float total = uSpacing * uCount;
  float dist = mod(aIndex * uSpacing - uTravel, total) + uNear;
  vec3 p = position;
  p.z += uCameraZ - dist;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vDist = dist;
  vAlong = uv.x;
  vIndex = aIndex;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const RING_FS = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform float uIntensity;
uniform float uSpace;
uniform float uDepth;
uniform float uTime;
uniform float uFlicker;
uniform vec3 uExitTint;
uniform float uPink;
varying vec3 vNormalW;
varying vec3 vWorld;
varying float vDist;
varying float vAlong;
varying float vIndex;

float hash11(float n) {
  return fract(sin(n * 91.3458) * 47453.5453);
}

vec3 ringColor(float k) {
  if (k < 0.5) return uColorA;
  if (k < 1.5) return uColorB;
  return uColorC;
}

void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float facing = abs(dot(normalize(vNormalW), V));
  float core = pow(facing, 2.5);
  float k = mod(vIndex, 3.0);
  // Degrade le long de l'arche (pied gauche vers pied droit), comme le tube de la fiole
  vec3 col = mix(ringColor(k), ringColor(mod(k + 1.0, 3.0)), smoothstep(0.15, 0.85, vAlong));
  col = mix(col, vec3(1.0), core * 0.25);
  // T2 : le halo rose du bout teinte les arches lointaines
  col = mix(col, uExitTint * 1.15, uPink * smoothstep(uDepth * 0.15, uDepth * 0.65, vDist));
  // Allumage en cascade a l'entree dans l'espace, de l'avant vers le fond, avec gresillement
  float threshold = 0.3 + 0.6 * clamp(vDist / uDepth, 0.0, 1.0);
  float on = smoothstep(threshold, threshold + 0.06, uSpace);
  float buzz = 1.0;
  if (on > 0.0 && on < 1.0) {
    buzz = mix(1.0, step(0.45, hash11(vIndex * 13.0 + floor(uTime * 18.0))), uFlicker);
  }
  float fade = smoothstep(0.6, 3.2, vDist) * (1.0 - smoothstep(uDepth * 0.45, uDepth, vDist));
  float glow = (0.3 + core * 1.2) * uIntensity * on * buzz * fade;
  gl_FragColor = vec4(col * glow, 1.0);
  #include <colorspace_fragment>
}`;

const FLOOR_VS = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FLOOR_FS = /* glsl */ `
uniform float uTravel;
uniform float uSpacing;
uniform float uNear;
uniform float uCameraZ;
uniform float uDepth;
uniform float uHalfWidth;
uniform float uSpace;
uniform float uIntensity;
uniform float uLightDist;
uniform float uArrival;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uNight;
uniform vec3 uExitTint;
uniform float uPink;
varying vec3 vWorld;

float lineAA(float d, float width) {
  float aa = fwidth(d) * 1.5;
  return 1.0 - smoothstep(width, width + aa, abs(d));
}

void main() {
  float dist = uCameraZ - vWorld.z;
  float x = vWorld.x;
  float hw = uHalfWidth;
  // Rails convergents (paires de lignes paralleles a l'axe) et bordures au pied des arches
  float rails = lineAA(abs(x) - hw * 0.3, 0.004) + lineAA(abs(x) - hw * 0.345, 0.002) * 0.5;
  float border = lineAA(abs(x) - hw, 0.005) * 0.7;
  // Flaques de lumiere au pied de chaque arche (reflet sur le sol)
  float phase = (dist - uNear + uTravel) / uSpacing;
  float dz = (fract(phase + 0.5) - 0.5) * uSpacing;
  float dx = abs(x) - hw;
  float pool = exp(-(dz * dz * 12.0 + dx * dx * 16.0)) * 0.3;
  // Lignes discretes au premier plan (sous les textes), nettes vers le fond
  float fade = smoothstep(5.0, 12.0, dist) * (1.0 - smoothstep(uDepth * 0.35, uDepth * 0.9, dist));
  // Reflet de la lumiere du fond sur le sol brillant : centre au point de reflexion
  // (camera 1.45 au-dessus du sol, lumiere 1.7), etire dans la profondeur
  float mirror = uLightDist * 0.46;
  float spread = (dist - mirror) / (mirror * 0.45 + 1.0);
  float reflection = exp(-x * x / 0.3) * exp(-spread * spread) * (0.3 + uArrival * 0.6);
  vec3 lineCol = mix(uColorA, uColorB, smoothstep(-hw, hw, x));
  vec3 col = uNight + (rails + border) * lineCol * uIntensity * 0.5 * fade;
  col += pool * lineCol * uIntensity * smoothstep(6.0, 12.0, dist) * (1.0 - smoothstep(uDepth * 0.4, uDepth * 0.9, dist));
  col += reflection * mix(mix(uColorA, vec3(1.0), 0.45), uExitTint, uPink);
  // Bords du sol fondus au-dela des arches : passerelle suspendue dans l'espace
  float side = 1.0 - smoothstep(hw * 1.0, hw * 1.18, abs(x));
  float alpha = uSpace * side * (1.0 - smoothstep(uDepth * 0.5, uDepth, dist));
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

const SPARK_VS = /* glsl */ `
attribute vec4 aSeed;
uniform float uTravel;
uniform float uSpacing;
uniform float uCount;
uniform float uNear;
uniform float uCameraZ;
uniform float uHalfWidth;
uniform float uFloorY;
uniform float uTop;
uniform float uTime;
uniform float uPixelRatio;
uniform float uDepth;
varying float vFade;
varying float vTint;
void main() {
  float total = uSpacing * uCount;
  float dist = mod(aSeed.z * total - uTravel * (0.8 + aSeed.w * 0.4), total) + uNear;
  vec3 p = vec3((aSeed.x * 2.0 - 1.0) * uHalfWidth * 0.92, mix(uFloorY + 0.08, uTop * 0.92, aSeed.y), uCameraZ - dist);
  p.x += sin(uTime * 0.4 + aSeed.w * 30.0) * 0.06;
  p.y += sin(uTime * 0.3 + aSeed.z * 50.0) * 0.06;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = (1.2 + aSeed.w * 2.4) * uPixelRatio * 26.0 / -mv.z;
  gl_Position = projectionMatrix * mv;
  vFade = smoothstep(0.8, 3.0, dist) * (1.0 - smoothstep(uDepth * 0.5, uDepth, dist));
  vTint = aSeed.w;
}`;

const SPARK_FS = /* glsl */ `
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform float uSpace;
uniform float uIntensity;
varying float vFade;
varying float vTint;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  vec3 col = vTint < 0.33 ? uColorA : (vTint < 0.66 ? uColorB : uColorC);
  float k = exp(-r * 6.0) * vFade * uSpace * uIntensity * 0.75;
  gl_FragColor = vec4(mix(col, vec3(1.0), exp(-r * 20.0) * 0.6) * k, 1.0);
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
uniform vec3 uColorA;
uniform vec3 uColorB;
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
  float rays = pow(abs(sin(angle * 6.0 + uTime * 0.15)), 24.0) * exp(-r * 3.5) * 0.35 * edge;
  // Blanc-bleu au depart, rose au bout
  vec3 cool = mix(vec3(0.72, 0.86, 1.0), mix(uColorA, uColorB, 0.35), 0.3);
  vec3 tint = mix(cool, uExitTint, uExitMix);
  vec3 coreCol = mix(vec3(1.0), mix(vec3(1.0), uExitTint, 0.5), uExitMix);
  vec3 col = coreCol * (core * 2.6 + knot) + tint * (halo * mix(0.9, 1.45, uExitMix) + rays);
  gl_FragColor = vec4(col * uLightIntensity * uSpace * (0.6 + uArrival * 0.45), 1.0);
  #include <colorspace_fragment>
}`;

/** Arche : deux montants verticaux et une voûte en plein cintre. */
function createArchGeometry(halfWidth: number, floorY: number, springY: number, tube: number, count: number) {
  const points: THREE.Vector3[] = [];
  const side = 12;
  const arc = 40;
  for (let i = 0; i <= side; i++) points.push(new THREE.Vector3(-halfWidth, mix(floorY, springY, i / side), 0));
  for (let i = 1; i < arc; i++) {
    const angle = Math.PI - (i / arc) * Math.PI;
    points.push(new THREE.Vector3(Math.cos(angle) * halfWidth, springY + Math.sin(angle) * halfWidth, 0));
  }
  for (let i = 0; i <= side; i++) points.push(new THREE.Vector3(halfWidth, mix(springY, floorY, i / side), 0));
  const tubeGeometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'centripetal'), 220, tube, 8, false);
  const geometry = new THREE.InstancedBufferGeometry().copy(tubeGeometry as unknown as THREE.InstancedBufferGeometry);
  tubeGeometry.dispose();
  const index = new Float32Array(count);
  for (let i = 0; i < count; i++) index[i] = i;
  geometry.setAttribute('aIndex', new THREE.InstancedBufferAttribute(index, 1));
  geometry.instanceCount = count;
  return geometry;
}

function createSparks(count: number) {
  const random = seededRandom(31);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = random();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  return geometry;
}

const anchor = new THREE.Vector3();
/** Distance (unités scène) sous laquelle le mot d'une pilule se révèle. */
const REVEAL_DIST = 9.5;
/** Échelle plancher de chaque pilule, lissée : 1 une fois révélée (légende jamais sous 16 px). */
const pillFloor: number[] = [];

/** Projette les pilules des mots (DOM) sur les parois : position, échelle, opacité, révélation. */
function placePills(
  camera: THREE.Camera,
  width: number,
  height: number,
  progress: number,
  halfWidth: number,
  offsetY: number,
  delta: number,
) {
  const tuning = useTuning.getState().tunnel;
  const { reducedMotion } = useLab.getState();
  const space = flaskRuntime.space;
  const cameraZ = camera.position.z;
  camera.updateMatrixWorld();
  TUNNEL_WORDS.forEach((word, i) => {
    const el = tunnelRuntime.pills[i];
    if (!el) return;
    const dist = screensAhead(word.at, progress) * tuning.travel;
    // N'apparaissent qu'une fois le tunnel allumé et la fumée de T1 ouverte
    const opacity = reducedMotion
      ? 0
      : smoothstep(space, 0.6, 1) * (1 - tunnelRuntime.smokeCover) * (1 - smoothstep(dist, 11, 16)) * smoothstep(dist, 1.4, 3.6);
    if (opacity < 0.01) {
      pillFloor[i] = 0;
      if (el.style.visibility !== 'hidden') {
        el.style.visibility = 'hidden';
        el.style.opacity = '0';
      }
      return;
    }
    anchor.set((word.side === 'left' ? -1 : 1) * halfWidth * 0.84, word.y + offsetY, cameraZ - dist).project(camera);
    const size = tunnelRuntime.sizes[i] ?? { width: 220, height: 64 };
    // De loin, la perspective réduit la pilule (« ? ») ; révélée, elle grandit jusqu'à sa taille réelle au
    // moins, pour que le texte ne passe jamais sous 16 px. Jamais plus large que l'écran (mots longs sur mobile).
    const floorTarget = dist < REVEAL_DIST ? 1 : 0;
    const current = pillFloor[i] ?? 0;
    pillFloor[i] = current + (floorTarget - current) * (1 - Math.exp(-Math.min(delta, 0.1) * 5));
    const perspective = THREE.MathUtils.clamp(5.5 / dist, 0.45, 1.15);
    const scale = Math.min(Math.max(perspective, pillFloor[i]), (width - 32) / Math.max(size.width, 1));
    const halfW = (size.width * scale) / 2;
    const halfH = (size.height * scale) / 2;
    // Toujours entièrement à l'écran, sous l'en-tête et au-dessus des textes du bas
    const bottom = tunnelRuntime.textTop > 0 ? tunnelRuntime.textTop - 12 : height - 150;
    const rawX = ((anchor.x + 1) / 2) * width;
    const rawY = ((1 - anchor.y) / 2) * height;
    // En nous dépassant, la pilule quitte l'écran par son côté au lieu de rester bloquée au bord
    const passing = 1 - smoothstep(dist, 1.4, 4.5);
    const x = mix(THREE.MathUtils.clamp(rawX, 16 + halfW, Math.max(16 + halfW, width - 16 - halfW)), rawX, passing);
    const y = mix(THREE.MathUtils.clamp(rawY, 84 + halfH, Math.max(84 + halfH, bottom - halfH)), rawY, passing * 0.35);
    el.style.visibility = 'visible';
    el.style.opacity = opacity.toFixed(3);
    el.style.transform = `translate3d(${(x - size.width / 2).toFixed(1)}px, ${(y - size.height / 2).toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    const revealed = String(dist < REVEAL_DIST);
    if (el.dataset.revealed !== revealed) el.dataset.revealed = revealed;
  });
}

export function NeonTunnel() {
  const size = useThree((s) => s.size);
  const quality = useLab((s) => s.quality);
  const sparkCount = QUALITY_PRESETS[quality].tunnelSparks;
  const tuning = useTuning((s) => s.tunnel);
  const group = useRef<THREE.Group>(null);
  const floor = useRef<THREE.Mesh>(null);
  const light = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(() => createUniforms(), []);

  // Arches plus étroites en portrait (même règle que le cadrage de la caméra)
  const aspect = size.width / Math.max(size.height, 1);
  const portrait = THREE.MathUtils.smoothstep(1 - aspect, 0, 0.35);
  const halfWidth = mix(tuning.halfWidth, tuning.halfWidthPortrait, portrait);

  const rings = useMemo(
    () => createArchGeometry(halfWidth, tuning.floorY, tuning.springY, tuning.tube, tuning.rings),
    [halfWidth, tuning.floorY, tuning.springY, tuning.tube, tuning.rings],
  );
  useEffect(() => () => rings.dispose(), [rings]);
  const sparks = useMemo(() => createSparks(sparkCount), [sparkCount]);
  useEffect(() => () => sparks.dispose(), [sparks]);

  const { material: ringMaterial } = useShaderMaterial(() => ({
    vertexShader: RING_VS,
    fragmentShader: RING_FS,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  }));
  const { material: floorMaterial } = useShaderMaterial(() => ({
    vertexShader: FLOOR_VS,
    fragmentShader: FLOOR_FS,
    uniforms,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  }));
  const { material: sparkMaterial } = useShaderMaterial(() => ({
    vertexShader: SPARK_VS,
    fragmentShader: SPARK_FS,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  }));
  const { material: lightMaterial } = useShaderMaterial(() => ({
    vertexShader: LIGHT_VS,
    fragmentShader: LIGHT_FS,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  }));

  // T2 : la lumière du bout prend le rose du ballon (« au bout du tunnel, c'est rose »)
  useEffect(() => {
    const apply = () => uniforms.uExitTint.value.set(balloonColor());
    apply();
    const offRecipe = useLab.subscribe((s) => s.recipeColor, apply);
    return () => offRecipe();
  }, [uniforms]);

  // Fil rouge : les néons prennent les teintes de la formule validée
  useEffect(() => {
    applyColors(uniforms, useLab.getState().recipeColor);
    return useLab.subscribe(
      (s) => s.recipeColor,
      (color) => applyColors(uniforms, color),
    );
  }, [uniforms]);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    const space = flaskRuntime.space;
    const progress = scrollRuntime.tunnel;
    const t = useTuning.getState().tunnel;
    const { reducedMotion } = useLab.getState();
    g.visible = space > 0.004;
    if (!g.visible) {
      placePills(state.camera, state.size.width, state.size.height, progress, halfWidth, viewRuntime.targetY, delta);
      return;
    }
    g.position.y = viewRuntime.targetY;
    const u = uniforms;
    const cameraZ = state.camera.position.z;
    u.uTime.value += reducedMotion ? 0 : Math.min(delta, 1 / 30);
    // Sortie vers le nouvel univers : la lumière fonce vers nous, les arches défilent encore
    const rush = reducedMotion ? 0 : universeRuntime.rush;
    // Mouvement réduit : décor immobile (pas de zoom continu au défilement)
    u.uTravel.value = reducedMotion ? 0 : (travelScreens(Math.min(progress, TUNNEL_END)) + rush * 1.2) * t.travel;
    u.uSpacing.value = t.spacing;
    u.uCount.value = t.rings;
    u.uCameraZ.value = cameraZ;
    u.uDepth.value = t.depth;
    // T1 : le tunnel émerge du trou de fumée (arches allumées en cascade de l'avant vers le fond)
    u.uSpace.value = Math.min(space, ringsFactor(progress));
    u.uFlicker.value = reducedMotion ? 0 : 1;
    u.uIntensity.value = t.intensity;
    u.uHalfWidth.value = halfWidth;
    u.uFloorY.value = t.floorY;
    u.uTop.value = t.springY + halfWidth;
    u.uPixelRatio.value = state.viewport.dpr;
    const end = arrival(progress);
    u.uArrival.value = end;
    const lightDist = reducedMotion ? t.depth * 0.9 : mix(t.depth * 0.9, 13, end);
    u.uLightDist.value = mix(lightDist, 1.6, Math.pow(rush, 1.4));
    u.uLightRadius.value = t.lightRadius * mix(1, 0.7, portrait) * (1 + rush * 2.4);
    u.uLightIntensity.value = t.lightIntensity * (1 + rush * 1.2);
    const pink = reducedMotion ? end : pinkFactor(progress);
    u.uExitMix.value = Math.min(1, pink + rush * 1.6);
    u.uPink.value = Math.min(1, pink * 0.85 + rush);

    if (floor.current) {
      floor.current.position.set(0, t.floorY, cameraZ - t.depth / 2 + 0.5);
      floor.current.scale.set(halfWidth * 2.3, t.depth + 1, 1);
    }
    if (light.current) light.current.position.set(0, 0.25, cameraZ - u.uLightDist.value);

    placePills(state.camera, state.size.width, state.size.height, progress, halfWidth, viewRuntime.targetY, delta);
  }, -1);

  return (
    <group ref={group} visible={false} userData={{ precompile: true }}>
      <mesh ref={light} material={lightMaterial} renderOrder={-880} frustumCulled={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <mesh ref={floor} material={floorMaterial} rotation-x={-Math.PI / 2} renderOrder={-430} frustumCulled={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh geometry={rings} material={ringMaterial} renderOrder={-420} frustumCulled={false} />
      <points geometry={sparks} material={sparkMaterial} renderOrder={-410} frustumCulled={false} />
    </group>
  );
}
