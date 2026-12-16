import * as THREE from 'three';
import type { Tuning } from '@/config/experience';

// Fiole manipulable (v2, étape E) : corps rigide maison, sans moteur physique. Le corps est relié à sa
// pose de flottaison par deux ressorts amortis : position (avec une laisse élastique) et rotation
// (rappel en sinus, faiblement amorti : elle revient comme un culbuto, avec dépassement). La rotation
// pivote sous le centre du ballon : la fiole bascule comme un objet posé. Saisie au point d'impact :
// un ressort tire ce point vers le pointeur ; la force déplace le corps, son moment le fait tourner
// (pondérés selon la zone : le col bascule, le ballon se déplace). Au point de bascule, le rappel
// faiblit puis reprend : elle vacille, « presque tombée », puis se rétablit. Masse et inertie unitaires,
// pas fixes à 120 Hz. Repère : celui du parent de la fiole (translation seule : unités de la scène).

type PhysicsTuning = Tuning['physics'];

export interface FlaskBody {
  /** Décalage du centre par rapport à la pose de flottaison, et sa vitesse. */
  offset: THREE.Vector3;
  velocity: THREE.Vector3;
  /** Rotation ajoutée à la pose de flottaison (autour du pivot), et vitesse angulaire (rad/s). */
  rotation: THREE.Quaternion;
  angular: THREE.Vector3;
  grab: {
    active: boolean;
    /** Point saisi, repère de la fiole (origine au centre du ballon). */
    local: THREE.Vector3;
    /** Zone saisie : 0 ballon → 1 col. */
    neck: number;
    /** Point visé par le pointeur (repère parent). */
    target: THREE.Vector3;
  };
  /** Inclinaison courante (rad, hors flottaison) et vacillement lissé (0 → 1). */
  tilt: number;
  teeter: number;
}

export function createFlaskBody(): FlaskBody {
  return {
    offset: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    rotation: new THREE.Quaternion(),
    angular: new THREE.Vector3(),
    grab: { active: false, local: new THREE.Vector3(), neck: 0, target: new THREE.Vector3() },
    tilt: 0,
    teeter: 0,
  };
}

export function resetFlaskBody(body: FlaskBody) {
  body.offset.set(0, 0, 0);
  body.velocity.set(0, 0, 0);
  body.rotation.identity();
  body.angular.set(0, 0, 0);
  body.grab.active = false;
  body.tilt = 0;
  body.teeter = 0;
}

export interface FlaskPoseInput {
  /** Centre du ballon dans la pose de flottaison, et son orientation. */
  base: THREE.Vector3;
  baseRotation: THREE.Quaternion;
  /** Rayon de la laisse (unités de la scène). */
  leash: number;
  time: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const pivotArm = new THREE.Vector3();
const swing = new THREE.Vector3();

/** Pose finale : centre du ballon et orientation (repère parent). */
export function flaskPose(body: FlaskBody, input: FlaskPoseInput, pivot: number, center: THREE.Vector3, rotation: THREE.Quaternion) {
  // Rotation autour d'un pivot placé sous le centre : c = c0 + R·(0, p, 0) − (0, p, 0)
  pivotArm.set(0, pivot, 0);
  swing.copy(pivotArm).applyQuaternion(body.rotation).sub(pivotArm);
  center.copy(input.base).add(body.offset).add(swing);
  rotation.copy(body.rotation).multiply(input.baseRotation);
}

const force = new THREE.Vector3();
const torque = new THREE.Vector3();
const grabTorque = new THREE.Vector3();
const rotationVector = new THREE.Vector3();
const tiltAxis = new THREE.Vector3();
const center = new THREE.Vector3();
const orientation = new THREE.Quaternion();
const attach = new THREE.Vector3();
const pivotPoint = new THREE.Vector3();
const arm = new THREE.Vector3();
const pointVelocity = new THREE.Vector3();
const pull = new THREE.Vector3();
const upNow = new THREE.Vector3();
const spin = new THREE.Quaternion();
const spinAxis = new THREE.Vector3();

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/**
 * Rappel de rotation selon l'angle : sinus (culbuto), creusé juste après le point de bascule (elle
 * s'y attarde), plus faible au-delà (tenue par le col, elle passe l'horizontale et verse), puis butée
 * au-delà de l'angle maximal.
 */
function restoring(angle: number, t: PhysicsTuning) {
  const dip = smoothstep(t.tipAngle - 0.14, t.tipAngle, angle) * (1 - smoothstep(t.tipAngle + 0.12, t.tipAngle + 0.4, angle));
  const hold = smoothstep(t.tipAngle + 0.2, t.tipAngle + 0.7, angle) * t.tipHold;
  const stop = Math.max(0, angle - t.maxAngle) * 9;
  return Math.sin(Math.min(angle, Math.PI / 2)) * (1 - t.tipDip * dip) * (1 - hold) + stop;
}

function substep(body: FlaskBody, h: number, input: FlaskPoseInput, t: PhysicsTuning) {
  // Position : ressort vers la pose de flottaison, presque rigide hors du plan de l'écran, laisse
  force.copy(body.offset).multiplyScalar(-t.stiffness);
  force.z *= 3;
  const distance = body.offset.length();
  if (distance > input.leash) force.addScaledVector(body.offset, (-t.leashStiffness * (distance - input.leash)) / distance);
  force.addScaledVector(body.velocity, -t.damping);

  // Rotation : vecteur de rotation (axe × angle), rappel en sinus et amortissement
  const q = body.rotation;
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const half = Math.acos(Math.min(q.w, 1));
  const angle = 2 * half;
  const s = Math.sin(half);
  if (s > 1e-6) rotationVector.set(q.x / s, q.y / s, q.z / s).multiplyScalar(angle);
  else rotationVector.set(0, 0, 0);
  const gain = angle > 1e-6 ? restoring(angle, t) / angle : 1;
  torque.copy(rotationVector).multiplyScalar(-t.angularStiffness * gain);
  torque.addScaledVector(body.angular, -t.angularDamping);

  // Vacillement près du point de bascule : petites saccades autour de l'axe d'inclinaison
  if (body.teeter > 0.01) {
    upNow.copy(UP).applyQuaternion(q);
    tiltAxis.crossVectors(UP, upNow);
    if (tiltAxis.lengthSq() > 1e-8) {
      tiltAxis.normalize();
      const k = input.time;
      const shiver = Math.sin(k * 11.3) * 0.6 + Math.sin(k * 17.9 + 1.3) * 0.4;
      torque.addScaledVector(tiltAxis, t.teeter * body.teeter * shiver);
    }
  }

  // Saisie : ressort entre le point saisi et le pointeur
  if (body.grab.active) {
    flaskPose(body, input, t.pivot, center, orientation);
    attach.copy(body.grab.local).applyQuaternion(orientation).add(center);
    pivotPoint.copy(input.base).add(body.offset);
    pivotPoint.y -= t.pivot;
    arm.subVectors(attach, pivotPoint);
    pointVelocity.crossVectors(body.angular, arm).add(body.velocity);
    pull.subVectors(body.grab.target, attach).multiplyScalar(t.grabStiffness).addScaledVector(pointVelocity, -t.grabDamping);
    if (pull.length() > t.grabMaxForce) pull.setLength(t.grabMaxForce);
    const neck = body.grab.neck;
    grabTorque.crossVectors(arm, pull).multiplyScalar(THREE.MathUtils.lerp(t.ballTorque, t.neckTorque, neck));
    // La fiole bascule, elle ne tourne presque pas sur elle-même
    grabTorque.y *= t.yaw;
    torque.add(grabTorque);
    force.addScaledVector(pull, THREE.MathUtils.lerp(1, t.neckForce, neck));
  }

  body.velocity.addScaledVector(force, h);
  body.offset.addScaledVector(body.velocity, h);
  body.angular.addScaledVector(torque, h);
  const omega = body.angular.length();
  if (omega > 1e-7) {
    spinAxis.copy(body.angular).divideScalar(omega);
    spin.setFromAxisAngle(spinAxis, omega * h);
    q.premultiply(spin).normalize();
  }
}

const STEP = 1 / 120;

/** Avance la simulation de `dt` secondes ; met à jour l'inclinaison et le vacillement. */
export function stepFlaskBody(body: FlaskBody, dt: number, input: FlaskPoseInput, t: PhysicsTuning) {
  const count = Math.max(1, Math.ceil(dt / STEP));
  const h = dt / count;
  for (let i = 0; i < count; i++) substep(body, h, input, t);
  upNow.copy(UP).applyQuaternion(body.rotation);
  body.tilt = Math.acos(THREE.MathUtils.clamp(upNow.y, -1, 1));
  // Vacillement aux abords du point de bascule seulement : tenue bien au-delà (pour verser), elle ne tremble plus
  const target = smoothstep(t.tipAngle - 0.1, t.tipAngle + 0.05, body.tilt) * (1 - smoothstep(t.tipAngle + 0.35, t.tipAngle + 0.6, body.tilt));
  body.teeter = THREE.MathUtils.damp(body.teeter, target, target > body.teeter ? 14 : 2.5, dt);
}

/** Impulsion de rotation (clic, passage d'un mot) : surtout un roulis, un peu de tangage. */
export function kickFlaskBody(body: FlaskBody, strength: number) {
  const side = Math.random() > 0.5 ? 1 : -1;
  body.angular.z += side * strength;
  body.angular.x += (Math.random() - 0.5) * strength * 0.5;
}
