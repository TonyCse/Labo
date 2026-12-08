import { CARD_LETTERS } from './cards.config';

// Variante « cartes » : état partagé entre la scène 3D (canvas) et la scène DOM, sans three ni React.
// Le canvas écrit chaque image la place des cartes lettres à l'écran ; le DOM y pose les traits
// d'impact, la note manuscrite et calcule où le mot se range quand le formulaire est là.

export interface ScreenCard {
  /** Centre (px CSS), demi-largeur et demi-hauteur (px), angle (rad, sens horaire à l'écran). */
  x: number;
  y: number;
  hw: number;
  hh: number;
  angle: number;
  visible: boolean;
}

/**
 * Place du mot quand le formulaire est affiché, décidée par le DOM selon la hauteur libre :
 * `above` : au-dessus du panneau (le panneau descend), `header` : petit, dans la bande de l'en-tête,
 * `away` : le mot s'en va (petits écrans).
 */
export type RestMode = 'above' | 'header' | 'away';

export const cardsRuntime = {
  cards: CARD_LETTERS.map((): ScreenCard => ({ x: 0, y: 0, hw: 0, hh: 0, angle: 0, visible: false })),
  /** Arrivées dans la diagonale : compteur par carte (le DOM y pose les traits d'impact). */
  arrivals: CARD_LETTERS.map(() => 0),
  /** Mot rangé : centre et hauteur d'une carte (px CSS). */
  rest: { mode: 'away' as RestMode, x: 0, y: 0, cardHeight: 0 },
  /** Le mot est aligné (vague douce) : la note « double-cliquez » peut paraître. */
  aligned: false,
  /** Mot à l'écran (px CSS) : boîte englobante des cartes lettres. */
  word: { left: 0, top: 0, right: 0, bottom: 0 },
};

/** Remet l'état partagé au repos (démontage, rejouer). */
export function resetCardsRuntime() {
  cardsRuntime.cards.forEach((card) => (card.visible = false));
  cardsRuntime.aligned = false;
}
