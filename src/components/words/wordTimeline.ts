import { MANIFESTO_TAIL_VH, MANIFESTO_VH_PER_WORD, MANIFESTO_WORDS } from '@/config/experience';
import { mix } from '@/lib/math';

// Chronologie d'un mot du manifeste, en progression locale t = P - i (P : progression en mots).
//   t -0.18 → 0.04  entrée par le bas de l'écran, jusque sous le ballon
//   t  0.04 → 0.34  montée derrière le ballon (ralentit au centre : effet loupe maximal)
//   t  0.34 → 0.62  sortie par le col, jusqu'au-dessus de la fiole (« pop » à l'arrivée)
//   t  0.62 → 0.86  pause au-dessus de la fiole
//   t  0.86 → 1.12  fuite par le haut, pendant que le mot suivant entre

export const WORD_ENTER = -0.18;
export const WORD_EXIT = 1.12;
/** Le mot teinte le liquide dès qu'il atteint le centre du ballon. */
export const WORD_ACTIVATE = 0.3;
export const WORD_POP = 0.64;
/** Fin de la pause au-dessus de la fiole (début de la fuite). */
export const WORD_HOLD_END = 0.86;

/**
 * Progression (en mots) atteinte quand le manifeste se libère : bas de la section en bas d'écran
 * (section de `MANIFESTO_VH_PER_WORD` par mot plus la pause finale, contenu épinglé d'un écran).
 */
export const MANIFESTO_SPAN =
  (MANIFESTO_WORDS.length * MANIFESTO_VH_PER_WORD + MANIFESTO_TAIL_VH - 100) / MANIFESTO_VH_PER_WORD;

/** Positions clés du centre du mot, en fractions de la hauteur d'écran depuis le centre (vers le haut). */
export interface WordKeys {
  enter: number;
  below: number;
  ball: number;
  top: number;
  exit: number;
}

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const span = (t: number, a: number, b: number) => clamp01((t - a) / (b - a));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const easeInCubic = (x: number) => x * x * x;
const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

/** Mot actif pour une progression donnée : le dernier à avoir atteint le ballon (-1 : aucun). */
export function activeWordIndex(progress: number, count: number): number {
  const index = Math.floor(progress - WORD_ACTIVATE);
  return index < 0 ? -1 : Math.min(index, count - 1);
}

/** Hauteur à l'écran du mot pour sa progression locale. */
export function wordScreenY(t: number, keys: WordKeys): number {
  if (t <= WORD_ENTER) return keys.enter;
  if (t < 0.04) return mix(keys.enter, keys.below, easeOutCubic(span(t, WORD_ENTER, 0.04)));
  if (t < 0.34) return mix(keys.below, keys.ball, easeInOutSine(span(t, 0.04, 0.34)));
  if (t < 0.62) return mix(keys.ball, keys.top, easeInOutSine(span(t, 0.34, 0.62)));
  if (t < WORD_HOLD_END) return keys.top;
  return mix(keys.top, keys.exit, easeInCubic(span(t, WORD_HOLD_END, WORD_EXIT)));
}

/** Mouvement réduit : le mot apparaît en fondu au-dessus de la fiole, puis s'efface. */
export function wordReducedOpacity(t: number): number {
  return span(t, 0.18, 0.34) * (1 - span(t, WORD_HOLD_END, 1.0));
}

/** Rebond d'échelle à l'arrivée au-dessus de la fiole. */
export function wordPop(t: number): number {
  const x = (t - WORD_POP) / 0.05;
  return Math.exp(-x * x);
}
