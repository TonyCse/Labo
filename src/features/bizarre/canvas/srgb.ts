import type * as THREE from 'three';

/** Valeurs sRGB brutes d'un `#rrggbb` (les shaders de /bizarre mélangent en sRGB puis convertissent). */
export function srgb(hex: string, target: THREE.Vector3) {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  return target.set(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
