import { MANIFESTO_WORDS, type BizarreTuning } from './config';
import type { HeroLayout } from './layout';

// Chronologie du manifeste (sans three), partagée par le DOM et le canvas. Défilement en hauteurs
// d'écran de composition (100svh). Mot 0 = BIZARRE (l'accueil, qui part avec la page) ; mots 1 à N :
// chacun monte du bas de l'écran, ralentit à la place de BIZARRE (derrière la fiole) puis repart vers
// le haut, sur une cubique (vitesse `hold` × la moyenne à la pose, plus vive aux bords).

type Manifesto = BizarreTuning['manifesto'];

export const WORD_COUNT = MANIFESTO_WORDS.length + 1;

/** Défilement total (écrans) : du haut de la page au dernier mot posé, plus la marge de fin. */
export function manifestoScreens(m: Manifesto) {
  return m.first + (MANIFESTO_WORDS.length - 1) * m.step + m.tail;
}

/** Défilement (écrans) auquel le mot `i` (1 à N) est posé. */
export function wordCenter(i: number, m: Manifesto) {
  return m.first + (i - 1) * m.step;
}

/** Position du mot `i` sur son trajet : -1 (sous l'écran) → 0 (posé) → 1 (au-dessus). */
export function wordPhase(i: number, screens: number, m: Manifesto) {
  return (screens - wordCenter(i, m)) / Math.max(m.travel, 0.05);
}

/**
 * Décalage vertical (px, positif vers le bas) du mot posé, à la phase `u`. `down` / `up` : course
 * jusqu'à sortir de l'écran par le bas / le haut.
 */
export function wordShift(u: number, down: number, up: number, hold: number) {
  const k = Math.min(1, Math.max(-1, u));
  const m = hold * Math.min(down, up);
  const c = k < 0 ? down - m : up - m;
  return -(m * k + c * k * k * k);
}

/**
 * Courses de sortie d'un mot posé (px) : sa boîte à la pose (capitales, accents, pied du dégradé)
 * selon la mise en page, `view` = hauteur du canvas (100lvh : jusqu'au vrai bas de l'écran).
 */
export function wordTravel(layout: HeroLayout, view: number) {
  const top = layout.baseline - layout.capHeight * 1.32;
  const bottom = layout.baseline + layout.capHeight * 0.12;
  return { down: view - top + 6, up: bottom + 6 };
}

/** Mot actif (coloris de la fiole) : celui dont la pose est la plus proche, avec une hystérésis. */
export function activeWord(screens: number, previous: number, m: Manifesto) {
  const raw = (screens - m.first) / Math.max(m.step, 0.05) + 1.5;
  let index = Math.min(MANIFESTO_WORDS.length, Math.max(0, Math.floor(raw)));
  // Près d'une frontière, on garde le mot précédent (pas de clignotement d'un coloris à l'autre)
  const margin = 0.03 / Math.max(m.step, 0.05);
  if (index !== previous && Math.abs(raw - Math.round(raw)) < margin && Math.abs(index - previous) === 1) index = previous;
  return index;
}

/** Légende du mot (0 → 1) selon sa phase : pleine autour de la pose, fondue jusqu'à `caption`. */
export function captionShare(u: number, m: Manifesto) {
  const a = Math.abs(u);
  const edge = Math.max(m.caption, 0.02);
  const t = Math.min(1, Math.max(0, (a - edge * 0.5) / (edge * 0.5)));
  return 1 - t * t * (3 - 2 * t);
}
