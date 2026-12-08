// Variante « cartes » : réglages (exposés dans Leva en ?debug, dossier « cards »). Sans three :
// importable par le DOM et par la config générale.

/** Hauteur de la scène (vh), sortie du tunnel comprise : 2 écrans de chorégraphie épinglée. */
export const CARDS_STAGE_VH = 300;

/** Le mot, une lettre par carte, et l'enseigne de chaque carte (♥ ♦ rouges, ♠ ♣ bleues). */
export const CARD_LETTERS = ['C', 'O', 'N', 'T', 'A', 'C', 'T'] as const;
export type Suit = 'heart' | 'diamond' | 'spade' | 'club';
export const CARD_SUITS: readonly Suit[] = ['heart', 'diamond', 'spade', 'heart', 'club', 'diamond', 'spade'];
/** Sur petit écran : CON / TACT. */
export const CARD_BREAK = 3;

export const CARDS_DEFAULTS = {
  /** Chorégraphie (progression de la scène épinglée, 0 → 1). */
  chaosEnd: 0.22,
  gatherEnd: 0.56,
  alignEnd: 0.76,
  /** Le formulaire apparaît sous le mot ; en remontant sous `formAt - 0,06`, il se cache. */
  formAt: 0.84,
  /** Cascade des arrivées : part de la durée du rassemblement que prend chaque carte. */
  gatherSpan: 0.42,
  /**
   * Lissage de la progression suivie par les cartes (par seconde, ≈ 1 / retard) : le défilement arrive
   * par pixels entiers ou par à-coups, que les lettres démultiplient.
   */
  scrub: 9,
  /** Mot : largeur occupée (part de l'écran), montée de la diagonale (par pas), inclinaison des cartes. */
  wordWidth: 0.8,
  wordHeight: 0.34,
  rise: 0.34,
  tilt: 0.12,
  gap: 0.1,
  /** Tourbillon : rayon (part de la demi-hauteur), vitesse, rotation propre, flexion, traînées. */
  vortex: 0.78,
  vortexSpeed: 0.55,
  spin: 2.2,
  flex: 0.22,
  trail: 0.55,
  /** Vague du mot aligné : amplitude (part d'une carte) et vitesse. */
  wave: 0.07,
  waveSpeed: 1.5,
  /** Survol : soulèvement, inclinaison vers le curseur, coin corné (dos entrevu). */
  hoverLift: 0.22,
  hoverTilt: 0.42,
  peel: 0.5,
  /** Ressorts (glisser, retour à la place). */
  stiffness: 90,
  damping: 13,
  /** Battage (double-clic) et cascade de victoire (envoi réussi), en secondes. */
  shuffle: 1.9,
  cascadeGravity: 3.2,
  cascadeBounce: 0.74,
};

export type CardsTuning = typeof CARDS_DEFAULTS;
