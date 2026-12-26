import * as THREE from 'three';
import { mix, seededRandom } from '@/lib/math';
import type { BizarreTuning } from '../config';

// Trajectoire du tunnel de la fin, reprise du tunnel de l'accueil (`components/tunnel/galaxyView.ts`,
// inchangé) : une hélice légère qui se resserre jusqu'à la lumière du bout, parcourue au défilement avec
// une inertie amortie, anneaux posés dessus (réguliers, puis plus serrés et plus petits : l'entonnoir).
// Ici la scène du tunnel a sa propre caméra (rendue à part, vue dans le trou du R) : la caméra virtuelle
// de l'accueil devient la vraie.

export type TunnelTuning = BizarreTuning['tunnel'];

const UP = new THREE.Vector3(0, 1, 0);

export function smoothstep(x: number, edge0: number, edge1: number) {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Amplitude de l'hélice à la profondeur `s` : elle se resserre sur son axe en approchant la lumière. */
function amplitude(s: number, t: TunnelTuning) {
  return t.helix * (1 - smoothstep(s, t.lightAt - 26, t.lightAt - 2));
}

/** Point de la trajectoire à la profondeur `s` (départ à l'origine, regard vers -z). */
export function pathPoint(s: number, t: TunnelTuning, target: THREE.Vector3) {
  const phase = t.twist * s + t.twistPhase;
  const a = amplitude(s, t);
  const a0 = t.helix;
  return target.set(a * Math.cos(phase) - a0 * Math.cos(t.twistPhase), a * Math.sin(phase) - a0 * Math.sin(t.twistPhase), -s);
}

const ahead = new THREE.Vector3();
const behind = new THREE.Vector3();
/** Tangente unitaire de la trajectoire (sens de la marche). */
function pathTangent(s: number, t: TunnelTuning, target: THREE.Vector3) {
  pathPoint(s + 0.05, t, ahead);
  pathPoint(s - 0.05, t, behind);
  return target.subVectors(ahead, behind).normalize();
}

export type RingLayout = {
  count: number;
  center: Float32Array;
  basisX: Float32Array;
  basisY: Float32Array;
  params: Float32Array;
};

/** Anneaux sur la trajectoire, plan perpendiculaire à la marche (entonnoir en approchant la lumière). */
export function layoutRings(t: TunnelTuning): RingLayout {
  const random = seededRandom(53);
  const stations: { s: number; radius: number; seed: number }[] = [];
  let s = t.firstRing;
  while (s < t.lightAt - 0.8 && stations.length < 96) {
    const funnel = smoothstep(s, t.lightAt - 24, t.lightAt);
    stations.push({ s, radius: t.ringRadius * mix(1, 0.32, funnel) * (0.94 + random() * 0.12), seed: random() });
    s += Math.max(t.spacing, 0.5) * mix(1, 0.38, funnel);
  }
  const count = stations.length;
  const center = new Float32Array(count * 4);
  const basisX = new Float32Array(count * 3);
  const basisY = new Float32Array(count * 3);
  const params = new Float32Array(count * 4);
  const p = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const bx = new THREE.Vector3();
  const by = new THREE.Vector3();
  stations.forEach((station, i) => {
    pathPoint(station.s, t, p);
    pathTangent(station.s, t, tangent);
    bx.crossVectors(UP, tangent).normalize();
    by.crossVectors(tangent, bx).normalize();
    center.set([p.x, p.y, p.z, station.radius], i * 4);
    basisX.set([bx.x, bx.y, bx.z], i * 3);
    basisY.set([by.x, by.y, by.z], i * 3);
    params.set([i, station.s, station.seed, station.seed * 2 - 1], i * 4);
  });
  return { count, center, basisX, basisY, params };
}

/** Caméra du tunnel, avancée une fois par image ; lue par le ciel, les étoiles, la poussière et les mots. */
export const tunnelView = {
  /** Profondeur courante (amortie) et vitesse (unités / s, amortie). */
  s: 0,
  speed: 0,
  /** Regard au pointeur (amorti, radians). */
  yaw: 0,
  pitch: 0,
  /** Rotation par rapport au départ (ciel, étoiles lointaines) et orientation au départ. */
  rel: new THREE.Quaternion(),
  start: new THREE.Quaternion(),
  /** Sens de la marche (traînées de la poussière). */
  forward: new THREE.Vector3(0, 0, -1),
  /** Faux tant que la caméra n'a pas été placée (première image : pas d'amorti). */
  primed: false,
  /** Pose imposée au dernier placement, et son horodatage (ms ; -1 : jamais). */
  posed: false,
  stamp: -1,
};

const position = new THREE.Vector3();
const target = new THREE.Vector3();
const look = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const mouse = new THREE.Quaternion();
const turnBack = new THREE.Quaternion();
const walk = new THREE.Quaternion();
const euler = new THREE.Euler();
const turnEuler = new THREE.Euler();
const IDENTITY = new THREE.Quaternion();
const lastPosition = new THREE.Vector3();
const lastQuaternion = new THREE.Quaternion();
const bridgePosition = new THREE.Vector3();
const bridgeQuaternion = new THREE.Quaternion();
const inverse = new THREE.Quaternion();
let bridging = false;

function now() {
  return performance.now();
}

/**
 * Passage de la trajectoire à une pose imposée (col franchi) ou l'inverse : l'écart à la pose de l'image
 * précédente est gardé puis résorbé comme l'inertie du tunnel (sinon le reste de l'inertie faisait sauter la
 * galaxie). Puis rotation par rapport au départ (ciel) de la pose finale.
 */
function settle(camera: THREE.PerspectiveCamera, posed: boolean, still: boolean, t: TunnelTuning, dt: number) {
  const v = tunnelView;
  const time = now();
  const continuous = v.stamp >= 0 && time - v.stamp < 250;
  if (still || !continuous) bridging = false;
  else if (posed !== v.posed) {
    bridgePosition.copy(lastPosition).sub(camera.position);
    bridgeQuaternion.copy(lastQuaternion).multiply(inverse.copy(camera.quaternion).invert());
    bridging = true;
  } else if (bridging) {
    const k = Math.exp(-t.inertia * dt);
    bridgePosition.multiplyScalar(k);
    bridgeQuaternion.slerp(IDENTITY, 1 - k);
    if (bridgePosition.lengthSq() < 1e-10 && Math.abs(bridgeQuaternion.w) > 1 - 1e-9) bridging = false;
  }
  if (bridging) {
    camera.position.add(bridgePosition);
    camera.quaternion.premultiply(bridgeQuaternion);
  }
  camera.updateMatrixWorld();
  v.posed = posed;
  v.stamp = time;
  lastPosition.copy(camera.position);
  lastQuaternion.copy(camera.quaternion);
  v.rel.copy(v.start).invert().multiply(camera.quaternion);
}

/** Regard au pointeur amorti (radians), partagé par la trajectoire et la pose imposée. */
function lookAt(pointerX: number, pointerY: number, still: boolean, t: TunnelTuning, dt: number) {
  const v = tunnelView;
  const k = still ? 0 : t.mouseLook;
  v.yaw = still ? 0 : THREE.MathUtils.damp(v.yaw, -pointerX * k, 2.4, dt);
  v.pitch = still ? 0 : THREE.MathUtils.damp(v.pitch, pointerY * k * 0.6, 2.4, dt);
}

function orientation(s: number, t: TunnelTuning, out: THREE.Quaternion) {
  pathPoint(s, t, position);
  pathPoint(s + t.lookAhead, t, target);
  look.lookAt(position, target, UP);
  return out.setFromRotationMatrix(look);
}

/**
 * Place la caméra du tunnel : profondeur visée `goal` (inertie amortie ; saut de plus de 14 unités, gel,
 * mouvement réduit : tout de suite), regard au pointeur (-1 → 1), inclinaison dans les virages ; `back`
 * (rad) : la caméra pivote sur elle-même vers d'où elle vient (sortie : elle recule vers le col), un léger
 * roulis pendant le pivot ; la marche (`forward`) reste celle de la trajectoire.
 */
export function updateTunnelView(
  camera: THREE.PerspectiveCamera,
  goal: number,
  pointerX: number,
  pointerY: number,
  delta: number,
  still: boolean,
  t: TunnelTuning,
  back = 0,
  pose: TunnelPose | null = null,
) {
  const v = tunnelView;
  const dt = Math.min(delta, 1 / 20);
  // Pose imposée (sortie : caméra calée sur celle du ballon, la galaxie vue dans le ballon) : la profondeur
  // reste celle du défilement (retour au tunnel sans saut) ; le regard au pointeur continue (2026-12-26,
  // demandé : la galaxie se figeait et le trou noir sautait au col franchi), les traînées s'éteignent en douceur
  if (pose) {
    lookAt(pointerX, pointerY, still, t, dt);
    mouse.setFromEuler(euler.set(v.pitch, v.yaw, 0, 'YXZ'));
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion).multiply(mouse);
    orientation(0, t, v.start);
    v.forward.set(0, 0, -1).applyQuaternion(pose.quaternion);
    v.speed = still ? 0 : THREE.MathUtils.damp(v.speed, 0, 3, dt);
    settle(camera, true, still, t, dt);
    return;
  }
  const previous = v.s;
  if (!v.primed || Math.abs(goal - v.s) > 14 || still) v.s = goal;
  else v.s = THREE.MathUtils.damp(v.s, goal, t.inertia, dt);
  v.primed = true;
  const speed = dt > 0 ? (v.s - previous) / dt : 0;
  v.speed = still ? 0 : THREE.MathUtils.damp(v.speed, speed, 10, dt);

  lookAt(pointerX, pointerY, still, t, dt);

  orientation(0, t, v.start);
  orientation(v.s, t, quat);
  const bank = still ? 0 : t.bank * Math.sin(t.twist * v.s + t.twistPhase) * (1 - smoothstep(v.s, t.lightAt - 26, t.lightAt - 2));
  mouse.setFromEuler(euler.set(v.pitch, v.yaw, bank, 'YXZ'));
  v.forward.set(0, 0, -1).applyQuaternion(walk.copy(quat).multiply(mouse));
  if (back !== 0) quat.multiply(turnBack.setFromEuler(turnEuler.set(0, back, 0.14 * Math.sin(back), 'YXZ')));
  quat.multiply(mouse);
  pathPoint(v.s, t, camera.position);
  camera.quaternion.copy(quat);
  settle(camera, false, still, t, dt);
}

export type TunnelPose = { position: THREE.Vector3; quaternion: THREE.Quaternion };

/** Distance de la caméra à la lumière du bout quand elle a reculé jusqu'au col (sortie). */
export const NECK_GAP = 0.55;

/** Pose de la caméra du tunnel au col : reculée jusqu'à `NECK_GAP` de la lumière, retournée (sans regard au pointeur). */
export function neckPose(t: TunnelTuning, out: TunnelPose) {
  const s = t.lightAt - NECK_GAP;
  orientation(s, t, out.quaternion);
  out.quaternion.multiply(turnBack.setFromEuler(turnEuler.set(0, Math.PI, 0, 'YXZ')));
  pathPoint(s, t, out.position);
  return out;
}

/** Portrait : l'hélice se resserre (champ horizontal étroit : la lumière du bout resterait hors cadre). */
export function framedTuning(tuning: TunnelTuning, width: number, height: number): TunnelTuning {
  const portrait = THREE.MathUtils.smoothstep(1 - width / Math.max(height, 1), 0, 0.35);
  const scale = Math.round(THREE.MathUtils.lerp(1, tuning.helixPortrait, portrait) * 20) / 20;
  return scale === 1 ? tuning : { ...tuning, helix: tuning.helix * scale };
}
