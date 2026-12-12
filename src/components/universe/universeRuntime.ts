/**
 * Fin du parcours (après le tunnel) partagée entre le DOM et le canvas, sans module three.
 * Facteurs de défilement écrits par le canvas (SpaceController) à chaque frame, lus par le
 * tunnel, l'explosion et les scènes du ballon et des cartes (`components/contact/variants`).
 */
export const universeRuntime = {
  /** Lumière du tunnel qui fonce vers nous, voile, apparition de la scène, arrivée du contact (0 → 1). */
  rush: 0,
  whiteout: 0,
  reveal: 0,
  /** Les cartes prennent la relève du ballon (0 → 1). */
  cards: 0,
  contact: 0,
  /** Éclair bref (explosion du ballon) : ajouté au voile, écrit par la variante. */
  flash: 0,
};
