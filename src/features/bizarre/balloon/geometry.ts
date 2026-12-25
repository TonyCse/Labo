import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Ballon de la fin (sans React) : profil de révolution d'un ballon de baudruche (rayon 1 à l'équateur,
// pôle en haut), col ouvert (on en sort) fermé par une lèvre roulée (tore). Gonflement dans le vertex
// shader : le corps grandit autour du haut du col (`BALLOON_NECK`), col et lèvre ne bougent pas. Attribut
// `aPart` : 0 le corps et le col, 1 la lèvre (latex plus épais).

/** Haut du col (y) : centre du gonflement. */
export const BALLOON_NECK = -1.42;
/** Lèvre roulée : rayon et hauteur du tore, rayon du tube. */
export const BALLOON_LIP = { radius: 0.1, y: -1.587, tube: 0.032 } as const;
/** Pôle haut (y, gonflé). */
export const BALLOON_TOP = 1;
/** Bas du ballon (dessous de la lèvre). */
export const BALLOON_BOTTOM = BALLOON_LIP.y - BALLOON_LIP.tube;

/** Profil (rayon, hauteur) du bas du col au pôle : sens montant, normales vers l'extérieur (LatheGeometry). */
const PROFILE: [number, number][] = [
  [0.068, -1.565],
  [0.068, -1.52],
  [0.072, -1.47],
  [0.09, -1.43],
  [0.15, -1.38],
  [0.28, -1.27],
  [0.47, -1.1],
  [0.66, -0.9],
  [0.82, -0.68],
  [0.93, -0.45],
  [0.985, -0.22],
  [0.995, 0.04],
  [0.93, 0.34],
  [0.78, 0.62],
  [0.56, 0.83],
  [0.3, 0.955],
  [0, 1],
];

function part(geometry: THREE.BufferGeometry, value: number) {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(count).fill(value), 1));
  return geometry;
}

export function createBalloonGeometry(segments = 128, rows = 150) {
  const curve = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const points = curve.getSpacedPoints(rows);
  points[points.length - 1].set(0, BALLOON_TOP);
  const body = part(new THREE.LatheGeometry(points, segments), 0);
  const lip = new THREE.TorusGeometry(BALLOON_LIP.radius, BALLOON_LIP.tube, 18, segments);
  lip.rotateX(Math.PI / 2);
  lip.translate(0, BALLOON_LIP.y, 0);
  part(lip, 1);
  const merged = mergeGeometries([body, lip]);
  body.dispose();
  lip.dispose();
  if (!merged) throw new Error('balloon geometry');
  return merged;
}

/**
 * Corps gonflé de `inflate` (échelle autour du haut du col) et allongé de `stretch` en hauteur : centre et
 * rayon approchés (sphère), hauteur du pôle. Partagé par la caméra (cadrage) et le shader (étoiles dedans).
 */
export function balloonBody(inflate: number, stretch: number) {
  const k = inflate;
  const top = BALLOON_NECK + (BALLOON_TOP - BALLOON_NECK) * k * stretch;
  const center = BALLOON_NECK + (-0.12 - BALLOON_NECK) * k * stretch;
  return { top, center, radius: 1.08 * k };
}
