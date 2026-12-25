import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Ballon de la fin (sans React) : profil de révolution d'un ballon de baudruche (rayon 1 à l'équateur,
// pôle en haut), col ouvert (on en sort) fermé par une lèvre roulée (tore). Gonflement dans le vertex
// shader : le corps grandit autour du haut du col (`BALLOON_NECK`), col et lèvre ne bougent pas. Le col se
// referme ensuite (vertex shader : il se pince en tournant, la lèvre roule en nœud) et deux oreilles
// sortent du nœud. Attribut `aPart` : 0 le corps et le col, 1 la lèvre (le nœud), 2 les oreilles (latex
// épais). Aussi : la ficelle, l'aiguille qui le crève et les lambeaux de latex de l'éclatement.

/** Haut du col (y) : centre du gonflement. */
export const BALLOON_NECK = -1.42;
/** Lèvre roulée : rayon et hauteur du tore, rayon du tube. */
export const BALLOON_LIP = { radius: 0.1, y: -1.587, tube: 0.032 } as const;
/** Pôle haut (y, gonflé). */
export const BALLOON_TOP = 1;
/** Bas du ballon (dessous de la lèvre). */
export const BALLOON_BOTTOM = BALLOON_LIP.y - BALLOON_LIP.tube;
/** Nœud du col fermé (centre, y) : la lèvre roulée descend un peu en se serrant. */
export const BALLOON_KNOT = BALLOON_LIP.y - 0.03;
/** Centre du profil (y) : origine des angles de la déchirure (pôle = 0). */
export const BALLOON_MID = -0.12;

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
  // Oreilles du nœud (le latex tiré qui dépasse), posées au nœud fermé ; le shader les fait sortir
  // Oreilles en nœud papillon (rabats aplatis, pointes vers le haut) et queue qui pend
  const ears = [
    [-0.06, 0.018, -0.5, 0.072, 0.03, 0.017, 0.25],
    [0.058, 0.014, 0.55, 0.068, 0.029, 0.016, -0.2],
    [0.006, -0.062, 0.12, 0.026, 0.05, 0.02, 0],
  ].map(([x, y, rz, sx, sy, sz, rx]) => {
    const g = new THREE.SphereGeometry(1, 28, 16);
    g.scale(sx, sy, sz);
    g.rotateX(rx);
    g.rotateZ(rz);
    g.translate(x, BALLOON_KNOT + y, 0.006);
    return part(g, 2);
  });
  const merged = mergeGeometries([body, lip, ...ears]);
  body.dispose();
  lip.dispose();
  ears.forEach((g) => g.dispose());
  if (!merged) throw new Error('balloon geometry');
  return merged;
}

/** Ficelle : tube de rayon 1 du nœud (y = 0) vers le bas, longueur `length` ; `aS` 0 → 1 le long. */
export function createStringGeometry(length = 3.6, rows = 120) {
  const g = new THREE.CylinderGeometry(1, 1, length, 6, rows, true);
  g.translate(0, -length / 2, 0);
  const pos = g.getAttribute('position');
  const s = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) s[i] = -pos.getY(i) / length;
  g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
  return g;
}

/** Aiguille à coudre : pointe à l'origine, chas en haut (découpé par le shader), longueur `NEEDLE.length`. */
export const NEEDLE = { length: 1.15, radius: 0.019, eyeFrom: 1.02, eyeTo: 1.12, eyeHalf: 0.0085 } as const;

export function createNeedleGeometry() {
  const L = NEEDLE.length;
  const r = NEEDLE.radius;
  const profile: [number, number][] = [
    [0, 0],
    [0.002, 0.006],
    [0.0065, 0.035],
    [0.013, 0.11],
    [r, 0.25],
    [r, L - 0.15],
    [r * 1.12, L - 0.1],
    [r * 1.18, L - 0.05],
    [r * 1.05, L - 0.018],
    [r * 0.7, L - 0.004],
    [0, L],
  ];
  return new THREE.LatheGeometry(
    profile.map(([x, y]) => new THREE.Vector2(x, y)),
    28,
  );
}

function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lambeaux de l'éclatement : bande subdivisée (u le long, v en travers, dans [-0.5, 0.5]) instanciée.
 * Par lambeau : `aSpot` (azimut, angle depuis le pôle, deux tirages), `aSize` (longueur, largeur,
 * enroulement, torsion), `aSpin` (axe de culbute, vitesse). Tirage déterministe ; plus nombreux vers
 * l'équateur (part égale de la surface).
 */
export function createShredGeometry(count: number, maxAngle: number) {
  const plane = new THREE.PlaneGeometry(1, 1, 12, 4);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute('position', plane.getAttribute('position'));
  const random = rand(20261225);
  const spot = new Float32Array(count * 4);
  const size = new Float32Array(count * 4);
  const spin = new Float32Array(count * 4);
  const lowCos = Math.cos(maxAngle);
  for (let i = 0; i < count; i++) {
    const cos = 0.985 - random() * (0.985 - lowCos);
    spot.set([random() * Math.PI * 2, Math.acos(cos), random(), random()], i * 4);
    const big = Math.pow(random(), 1.4);
    size.set([0.2 + 0.42 * big, 0.07 + 0.11 * random(), 2.5 + 7 * random(), (random() - 0.5) * 7], i * 4);
    const ax = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    spin.set([ax.x, ax.y, ax.z, (random() < 0.5 ? -1 : 1) * (3 + 8 * random())], i * 4);
  }
  g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spot, 4));
  g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 4));
  g.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spin, 4));
  g.instanceCount = count;
  return g;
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
