import * as THREE from 'three';
import type { Counter } from './holes';

// Champ du mot final partagé entre l'éclatement (BurstScene, qui le calcule) et le portail (Portal, qui
// perce le trou du R) : distance aux lettres (px, texture demi-flottante), rectangle du masque (px CSS),
// zone du trou du R et son point le plus profond.

export const finalWord = {
  sdf: null as THREE.Texture | null,
  size: new THREE.Vector2(1, 1),
  rect: new THREE.Vector4(0, 0, 1, 1),
  hole: null as THREE.Texture | null,
  counter: null as Omit<Counter, 'region'> | null,
  /** Repli (aucun trou trouvé) : disque autour d'un point du mot (px), même forme qu'un trou. */
  circle: false,
};
