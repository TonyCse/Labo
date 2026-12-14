import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Géométries de la variante « ballon », en unités propres : ballon de rayon 1 (haut en y = 1),
// punaise de longueur 1 (pointe en y = 0, tête en haut).

/** Bas du nœud du ballon (y local) : la ficelle s'y accroche. */
export const BALLOON_KNOT_Y = -1.36;

/**
 * Ballon : goutte un peu plus large en haut, col qui se resserre jusqu'à l'embouchure (le nœud,
 * modélisé à part, la referme). Profil (rayon, hauteur) lissé par une spline, puis tourné.
 */
export function createBalloonGeometry(segments = 96) {
  const profile = [
    [0.0, -1.252],
    [0.05, -1.248],
    [0.058, -1.225],
    [0.07, -1.19],
    [0.14, -1.13],
    [0.32, -1.0],
    [0.58, -0.78],
    [0.8, -0.5],
    [0.95, -0.15],
    [0.995, 0.15],
    [0.93, 0.48],
    [0.74, 0.77],
    [0.44, 0.95],
    [0.0, 1.0],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const curve = new THREE.SplineCurve(profile);
  const points = curve.getSpacedPoints(128);
  // Axe exact aux deux pôles (pas de trou)
  points[0].x = 0;
  points[points.length - 1].x = 0;
  return new THREE.LatheGeometry(points, segments);
}

/**
 * Nœud du ballon, dans le repère du ballon : lèvre roulée de l'embouchure (tore), nœud serré, deux
 * oreilles de latex et la queue où la ficelle est nouée (vers `BALLOON_KNOT_Y`).
 */
export function createKnotGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const blob = (sx: number, sy: number, sz: number, x: number, y: number, rz = 0) => {
    const g = new THREE.SphereGeometry(1, 20, 14);
    g.scale(sx, sy, sz);
    g.rotateZ(rz);
    g.translate(x, y, 0);
    parts.push(g);
  };
  const lip = new THREE.TorusGeometry(0.058, 0.017, 12, 40);
  lip.rotateX(Math.PI / 2);
  lip.translate(0, -1.248, 0);
  parts.push(lip);
  // Nœud serré, oreilles (le latex tiré qui dépasse), queue tortillée
  blob(0.062, 0.05, 0.058, 0, -1.29);
  blob(0.052, 0.028, 0.04, -0.058, -1.282, 0.55);
  blob(0.05, 0.026, 0.038, 0.06, -1.286, -0.6);
  blob(0.03, 0.045, 0.03, 0.008, -1.33, 0.12);
  // Toutes indexées, normales déjà justes (scale / rotate les transforment)
  const merged = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return merged;
}

/** Ombre de la punaise : quad (le shader dessine une silhouette floue). */
export function createShadowGeometry() {
  return new THREE.PlaneGeometry(1, 1);
}

/** Punaise en métal poli : tête plate, corps à collerette et aiguille fine, pointe en bas. */
export function createPushpinGeometries() {
  const lathe = (profile: number[][], segments = 40) =>
    new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r, y)),
      segments,
    );
  const body = lathe([
    [0.0, 0.44],
    [0.06, 0.44],
    [0.12, 0.47],
    [0.13, 0.5],
    [0.085, 0.53],
    [0.065, 0.6],
    [0.062, 0.68],
    [0.075, 0.73],
    [0.2, 0.765],
    [0.235, 0.79],
    [0.24, 0.86],
    [0.225, 0.905],
    [0.17, 0.93],
    [0.0, 0.935],
  ]);
  const needle = lathe(
    [
      [0.0, 0.0],
      [0.003, 0.018],
      [0.009, 0.1],
      [0.011, 0.45],
      [0.0, 0.46],
    ],
    20,
  );
  return { body, needle };
}

/** Lambeau de latex : petit carré courbé (instancié). */
export function createShredGeometry() {
  const geometry = new THREE.PlaneGeometry(1, 0.7, 4, 3);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    position.setZ(i, (x * x + y * y * 0.6) * -0.55);
  }
  geometry.computeVertexNormals();
  return geometry;
}
