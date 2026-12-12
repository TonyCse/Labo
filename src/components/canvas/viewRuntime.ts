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
  /** Tangente de la plongée de la caméra (0 = regard horizontal). */
  pitch: 0,
};

/**
 * Fiole projetée à l'écran (px CSS, origine en haut à gauche), écrite par Flask à chaque frame.
 * Lue par le DOM (recette : zone de dépôt, cible de l'aspiration). Sans module three :
 * importable côté DOM. `valid` reste faux sans WebGL.
 */
export const flaskScreen = {
  valid: false,
  /** Centre et rayon du ballon. */
  x: 0,
  y: 0,
  radius: 0,
  /** Centre de l'ouverture du col et demi-largeur de la lèvre. */
  mouthX: 0,
  mouthY: 0,
  mouthHalfWidth: 0,
};

/** Le point (px CSS) est-il au-dessus de la fiole (ballon ou col, avec une marge) ? */
export function isOverFlask(x: number, y: number): boolean {
  const f = flaskScreen;
  if (!f.valid) {
    // Sans WebGL : la fiole statique occupe le centre de l'écran
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    return Math.hypot(x - cx, y - cy) < Math.min(window.innerWidth, window.innerHeight) * 0.24;
  }
  if (Math.hypot(x - f.x, y - f.y) < f.radius * 1.12) return true;
  return Math.abs(x - f.mouthX) < f.mouthHalfWidth + 28 && y > f.mouthY - 56 && y < f.y;
}
