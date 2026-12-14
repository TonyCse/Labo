import * as THREE from 'three';
import type { Tuning } from '@/config/experience';
import { mix, seededRandom } from '@/lib/math';
import { smoothstep, travelScreens, TUNNEL_END } from './tunnelTimeline';

// Trajectoire de la caméra dans la galaxie (étape F), hors React : une hélice légère qui se resserre
// jusqu'à la lumière du bout, parcourue au défilement avec une inertie amortie. La vraie caméra ne
// bouge pas (elle sert aussi à la fiole et aux scènes suivantes) : le contenu du tunnel est exprimé
// dans « l'espace du tunnel » et son groupe reçoit `matrix` = caméra × inverse(caméra virtuelle). Le
// ciel (à l'infini) ne prend que la rotation relative `rel` (orientation courante par rapport au
// départ), les étoiles du thème sombre aussi (`starsMatrix`) : à l'entrée du tunnel, rien ne saute.

type TunnelTuning = Tuning['tunnel'];

const UP = new THREE.Vector3(0, 1, 0);

/** Amplitude de l'hélice à la profondeur `s` : elle se resserre sur son axe en approchant la lumière. */
function amplitude(s: number, t: TunnelTuning) {
  return t.helix * (1 - smoothstep(s, t.lightAt - 26, t.lightAt - 2));
}

/** Point de la trajectoire à la profondeur `s` (espace du tunnel : départ à l'origine, regard vers -z). */
export function pathPoint(s: number, t: TunnelTuning, target: THREE.Vector3) {
  const phase = t.twist * s + t.twistPhase;
  const a = amplitude(s, t);
  const a0 = t.helix;
  return target.set(
    a * Math.cos(phase) - a0 * Math.cos(t.twistPhase),
    a * Math.sin(phase) - a0 * Math.sin(t.twistPhase),
    -s,
  );
}

const ahead = new THREE.Vector3();
const behind = new THREE.Vector3();
/** Tangente unitaire de la trajectoire (sens de la marche). */
export function pathTangent(s: number, t: TunnelTuning, target: THREE.Vector3) {
  pathPoint(s + 0.05, t, ahead);
  pathPoint(s - 0.05, t, behind);
  return target.subVectors(ahead, behind).normalize();
}

/** Profondeur (unités du tunnel) atteinte pour une progression du tunnel, hors inertie. */
export function travelDepth(progress: number, t: TunnelTuning) {
  return travelScreens(Math.min(progress, TUNNEL_END)) * t.travel;
}

/** Profondeur des mots : à `at` (progression du tunnel en écrans), la caméra passe le mot. */
export const wordDepth = (at: number, t: TunnelTuning) => travelScreens(at) * t.travel;

export type RingLayout = {
  count: number;
  /** Centre (xyz), rayon ; repère du plan (axe x, axe y) ; profondeur, graine. */
  center: Float32Array;
  basisX: Float32Array;
  basisY: Float32Array;
  params: Float32Array;
};

/**
 * Anneaux posés sur la trajectoire, plan perpendiculaire à la marche : réguliers d'abord, puis plus
 * serrés et plus petits en approchant la lumière (entonnoir de la maquette : les petits anneaux
 * convergent vers le cœur).
 */
export function layoutRings(t: TunnelTuning): RingLayout {
  const random = seededRandom(53);
  const stations: { s: number; radius: number; seed: number }[] = [];
  let s = t.firstRing;
  while (s < t.lightAt - 0.8 && stations.length < 96) {
    const funnel = smoothstep(s, t.lightAt - 24, t.lightAt);
    stations.push({ s, radius: t.ringRadius * mix(1, 0.32, funnel) * (0.94 + random() * 0.12), seed: random() });
    s += t.spacing * mix(1, 0.38, funnel);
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

/** État de la caméra virtuelle, écrit une fois par image (priorité -8), lu par le tunnel, le ciel et les étoiles. */
export const galaxyView = {
  /** Profondeur courante (amortie) et vitesse (unités par seconde, amortie). */
  s: 0,
  speed: 0,
  /** Regard à la souris (amorti, radians). */
  yaw: 0,
  pitch: 0,
  /** Caméra virtuelle (espace du tunnel) et son inverse. */
  view: new THREE.Matrix4(),
  inverse: new THREE.Matrix4(),
  /** Espace du tunnel → monde (groupe du tunnel). */
  matrix: new THREE.Matrix4(),
  /** Rotation de la caméra virtuelle par rapport à son départ (ciel, étoiles à l'infini). */
  rel: new THREE.Quaternion(),
  /** Étoiles du thème sombre (monde) : rotation `rel` inverse autour de la caméra. */
  starsMatrix: new THREE.Matrix4(),
  /** Sens de la marche dans l'espace du tunnel (traînées de la poussière). */
  forward: new THREE.Vector3(0, 0, -1),
  /** Faux tant que le tunnel n'a jamais été calculé (première image : pas d'amorti). */
  primed: false,
};

const position = new THREE.Vector3();
const target = new THREE.Vector3();
const look = new THREE.Matrix4();
const startQuat = new THREE.Quaternion();
const quat = new THREE.Quaternion();
const mouse = new THREE.Quaternion();
const euler = new THREE.Euler();
const relInverse = new THREE.Matrix4();
const cameraInverse = new THREE.Matrix4();
const one = new THREE.Vector3(1, 1, 1);

/** Orientation de la caméra virtuelle à la profondeur `s` (regard vers un point plus loin sur la trajectoire). */
function orientation(s: number, t: TunnelTuning, out: THREE.Quaternion) {
  pathPoint(s, t, position);
  pathPoint(s + t.lookAhead, t, target);
  look.lookAt(position, target, UP);
  return out.setFromRotationMatrix(look);
}

export type GalaxyFrame = {
  camera: THREE.Camera;
  progress: number;
  /** Ruée finale vers la lumière (0 → 1), mouvement réduit, pointeur (-1 → 1), pas de temps. */
  rush: number;
  reduced: boolean;
  pointerX: number;
  pointerY: number;
  delta: number;
  tuning: TunnelTuning;
};

/** Avance la caméra virtuelle : défilement → profondeur (inertie amortie), regard à la souris. */
export function updateGalaxyView({ camera, progress, rush, reduced, pointerX, pointerY, delta, tuning: t }: GalaxyFrame) {
  const v = galaxyView;
  const dt = Math.min(delta, 1 / 20);
  const end = travelDepth(TUNNEL_END, t);
  // Ruée : la caméra fonce jusque devant la lumière
  const goal = reduced ? 0 : travelDepth(progress, t) + Math.pow(rush, 1.4) * Math.max(t.lightAt - 1.4 - end, 0);
  const previous = v.s;
  // Saut (lien, rechargement) : pas d'inertie sur des dizaines d'unités
  if (!v.primed || Math.abs(goal - v.s) > 14 || reduced) v.s = goal;
  else v.s = THREE.MathUtils.damp(v.s, goal, t.inertia, dt);
  v.primed = true;
  const speed = dt > 0 ? (v.s - previous) / dt : 0;
  v.speed = THREE.MathUtils.damp(v.speed, speed, 10, dt);

  const k = reduced ? 0 : t.mouseLook;
  v.yaw = THREE.MathUtils.damp(v.yaw, -pointerX * k, 2.4, dt);
  v.pitch = THREE.MathUtils.damp(v.pitch, pointerY * k * 0.6, 2.4, dt);

  orientation(0, t, startQuat);
  orientation(v.s, t, quat);
  // Légère inclinaison dans les virages de l'hélice
  const bank = reduced ? 0 : t.bank * Math.sin(t.twist * v.s + t.twistPhase) * (1 - smoothstep(v.s, t.lightAt - 26, t.lightAt - 2));
  mouse.setFromEuler(euler.set(v.pitch, v.yaw, bank, 'YXZ'));
  quat.multiply(mouse);
  pathPoint(v.s, t, position);
  v.view.compose(position, quat, one);
  v.inverse.copy(v.view).invert();
  v.forward.set(0, 0, -1).applyQuaternion(quat);

  camera.updateMatrixWorld();
  v.matrix.multiplyMatrices(camera.matrixWorld, v.inverse);
  v.rel.copy(startQuat).invert().multiply(quat);
  relInverse.makeRotationFromQuaternion(mouse.copy(v.rel).invert());
  cameraInverse.copy(camera.matrixWorld).invert();
  v.starsMatrix.multiplyMatrices(camera.matrixWorld, relInverse).multiply(cameraInverse);
}

/** Hors du tunnel : ciel et étoiles revenus au repère de la caméra (rien n'est tourné). */
export function resetGalaxyView() {
  const v = galaxyView;
  v.rel.identity();
  v.starsMatrix.identity();
  v.speed = 0;
  v.primed = false;
}
