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
  /**
   * T3 : le ballon a éclaté et projeté les cartes (écrit par la scène du ballon) ; `cards` en est la
   * version lissée (0 → 1, relève du ballon par les cartes : palette du rose au lilas).
   */
  popped: false,
  cards: 0,
  /** Surexposition rose de la sortie du tunnel (0 → 1, multiplie l'exposition de l'étalonnage). */
  exposure: 0,
  /** Explosion du ballon : point du monde d'où jaillissent les cartes, rayon, instant (s, horloge de la scène). */
  burst: { x: 0, y: 0, z: 0, radius: 0.5, at: -1, instant: false },
  contact: 0,
  /** Éclair bref (explosion du ballon) : ajouté au voile, écrit par la variante. */
  flash: 0,
};
