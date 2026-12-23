import { CAMERA } from '../config';

// Correspondance px d'écran (CSS) ↔ unités de la scène, pour un plan face caméra à la profondeur z.

/** Taille d'un px d'écran, en unités de la scène, sur le plan z = depth. */
export function worldPerPixel(viewHeight: number, depth: number): number {
  return (2 * (CAMERA.z - depth) * Math.tan((CAMERA.fov * Math.PI) / 360)) / Math.max(viewHeight, 1);
}

/** Point de l'écran (px CSS, origine en haut à gauche) → coordonnées x, y de la scène à z = depth. */
export function screenToWorld(x: number, y: number, viewWidth: number, viewHeight: number, depth: number) {
  const k = worldPerPixel(viewHeight, depth);
  return { x: (x - viewWidth / 2) * k, y: (viewHeight / 2 - y) * k, k };
}
