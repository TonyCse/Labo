/**
 * Mots DOM du tunnel (ordre de TUNNEL_WORDS), enregistrés par la section et placés par le canvas à
 * chaque frame (projection de leur point sur la trajectoire). Chaque mot porte une chronologie GSAP
 * (condensation lettre par lettre) que le canvas scrube. Sans module three : importable côté DOM.
 */
export const tunnelRuntime = {
  words: [] as (HTMLElement | null)[],
  /** Chronologies en pause (0 = vapeur, 1 = condensé), créées par la section. */
  timelines: [] as ({ progress(value: number): unknown } | null)[],
  /** Part de l'écran encore couverte par la fumée de T1 (0 à 1), écrite par ShatterSmoke. */
  smokeCover: 0,
};
