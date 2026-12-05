/**
 * Cadrage courant de la caméra, hors parallaxe du pointeur (écrit par CameraRig à chaque frame).
 * Sert à placer des éléments de la scène en fractions d'écran (mots du manifeste).
 */
export const viewRuntime = {
  /** Hauteur du point visé (la fiole remonte en portrait : valeur négative). */
  targetY: 0,
  /** Distance caméra ↔ plan z = 0. */
  distance: 6.6,
  aspect: 1,
  /** 0 paysage → 1 portrait. */
  portrait: 0,
  tanHalfFov: Math.tan((30 * Math.PI) / 360),
};
