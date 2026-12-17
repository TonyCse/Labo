// Variante « cartes » : réglages (exposés dans Leva en ?debug, dossier « cards »). Sans three :
// importable par le DOM et par la config générale.
import { CARD_MODEL } from './cards.constants';

/** Hauteur de la scène (vh), sortie du tunnel comprise : 2 écrans de chorégraphie épinglée. */
export const CARDS_STAGE_VH = 300;

/** Le mot, une lettre par carte, imprimée sur une carte du jeu « 52-Card Deck » (maquette v2). */
export const CARD_LETTERS = ['C', 'O', 'N', 'T', 'A', 'C', 'T'] as const;
export type Suit = 'heart' | 'diamond' | 'spade' | 'club';
export type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
export interface PlayingCard {
  rank: Rank;
  suit: Suit;
}
/** 7 ♥, D ♠, 10 ♦, A ♣, 3 ♥, R ♣, 2 ♠ (maquette `docs/da-v2/cartes.png`). */
export const CARD_FACES: readonly PlayingCard[] = [
  { rank: '7', suit: 'heart' },
  { rank: 'Q', suit: 'spade' },
  { rank: '10', suit: 'diamond' },
  { rank: 'A', suit: 'club' },
  { rank: '3', suit: 'heart' },
  { rank: 'K', suit: 'club' },
  { rank: '2', suit: 'spade' },
];
/** Figurantes : cartes ordinaires qui volent autour du mot. */
export const EXTRA_CARDS: readonly PlayingCard[] = [
  { rank: '2', suit: 'diamond' },
  { rank: '5', suit: 'spade' },
  { rank: '9', suit: 'heart' },
  { rank: '4', suit: 'club' },
  { rank: 'J', suit: 'diamond' },
  { rank: '8', suit: 'spade' },
  { rank: '6', suit: 'heart' },
  { rank: 'A', suit: 'diamond' },
];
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
  /**
   * Mot : largeur occupée (part de l'écran), hauteur des cartes au plus (part de l'écran : les cartes du
   * modèle sont étroites, 0,56), montée de la diagonale (par pas), inclinaison des cartes.
   */
  wordWidth: 0.9,
  wordHeight: 0.42,
  rise: 0.34,
  tilt: 0.12,
  gap: 0.04,
  /** Tourbillon : rayon (part de la demi-hauteur), vitesse, rotation propre, flexion, traînées. */
  vortex: 0.78,
  vortexSpeed: 0.55,
  spin: 2.2,
  flex: 0.22,
  trail: 0.55,
  /** Vague du mot aligné : amplitude (part d'une carte) et vitesse. */
  wave: 0.035,
  waveSpeed: 1.5,
  /**
   * Mot formé (maquette) : arc léger qui monte vers la droite (`arcRise`, part d'une hauteur de carte
   * d'un bout à l'autre) et se bombe (`arcBow`), inclinaison propre à chaque carte, léger chevauchement.
   */
  overlap: 0.06,
  arcRise: 0.45,
  arcBow: 0.04,
  arcTilt: 0.09,
  /** Ombres douces : portée sur la carte voisine, tache au sol sous le mot. */
  shadow: 0.34,
  groundShadow: 0.24,
  /**
   * Carton : épaisseur (part de la largeur, celle du modèle), couleur de la tranche (celle du modèle),
   * relief du dos (carte de normales du modèle), grain toilé (relief, cotes par largeur), rugosités, vernis.
   */
  thickness: CARD_MODEL.thickness as number,
  edge: CARD_MODEL.edgeColor as string,
  backRelief: 0.6,
  linen: 0.12,
  linenScale: 150,
  paperRough: 0.42,
  inkRough: 0.82,
  varnish: 0.35,
  /** Part de couleur propre : le papier reste blanc sous l'éclairage du studio. */
  selfLight: 0.2,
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
