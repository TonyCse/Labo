import * as THREE from 'three';

// Géométries de la variante « ballon », en unités propres : ballon de rayon 1 (haut en y = 1),
// punaise de longueur 1 (pointe en y = 0, tête en haut).

/** Bas du nœud du ballon (y local) : la ficelle s'y accroche. */
export const BALLOON_KNOT_Y = -1.36;

/**
 * Ballon : goutte un peu plus large en haut, col qui se resserre vers un nœud.
 * Profil (rayon, hauteur) lissé par une spline, puis tourné (LatheGeometry).
 */
export function createBalloonGeometry(segments = 64) {
  const profile = [
    [0.0, -1.37],
    [0.075, -1.355],
    [0.105, -1.32],
    [0.09, -1.27],
    [0.06, -1.235],
    [0.07, -1.2],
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
  const points = curve.getSpacedPoints(96);
  // Axe exact aux deux pôles (pas de trou)
  points[0].x = 0;
  points[points.length - 1].x = 0;
  return new THREE.LatheGeometry(points, segments);
}

/** Punaise : tête plate, corps à collerette (bleu marine) et aiguille (métal), pointe en bas. */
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
      [0.006, 0.02],
      [0.016, 0.12],
      [0.019, 0.45],
      [0.0, 0.46],
    ],
    16,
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
