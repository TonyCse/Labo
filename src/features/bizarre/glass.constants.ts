// Généré par `npm run bizarre:glass` (scripts/prepare-glass.mjs) depuis
// docs/da-v3/bizarre-bleu.png : ne pas modifier à la main.
// Verre du bouton relevé sur la maquette : carte public/bizarre/glass-button.png (RVB = g, α, λ,
// chacun ramené de son étendue `GLASS_MAP.ranges` à 0 → 1), pilule de la maquette (px).

export const GLASS_MAP = {
  url: '/bizarre/glass-button.png',
  /** Carte : coin haut gauche et taille (px de la maquette). */
  x: 530,
  y: 758,
  width: 606,
  height: 184,
  /** Pilule : centre, rayon des bouts, demi-longueur du plat (px de la maquette). */
  cx: 831.25,
  cy: 845.75,
  radius: 35.25,
  segment: 185.5,
  /** Étendues de g, α, λ. */
  ranges: [[0.935, 1.004], [-0.41, 1.266], [-0.305, 1.232]],
} as const;
