import { MANIFESTO_WORDS, type BizarreTuning } from './config';
import type { HeroLayout } from './layout';

// Chronologie du manifeste (sans three), partagée par le DOM et le canvas. Défilement en hauteurs
// d'écran de composition (100svh). Mot 0 = BIZARRE (l'accueil, qui part avec la page) ; mots 1 à N :
// chacun monte du bas de l'écran, ralentit à la place de BIZARRE (derrière la fiole) puis repart vers
// le haut, sur une cubique (vitesse `hold` × la moyenne à la pose, plus vive aux bords).

type Manifesto = BizarreTuning['manifesto'];

export const WORD_COUNT = MANIFESTO_WORDS.length + 1;
/** Étape de la formule (pastilles), après le dernier mot (`RECIPE_STAGE` du store), puis de la fin. */
const RECIPE = MANIFESTO_WORDS.length + 1;
const BURST = RECIPE + 1;

/** Défilement (écrans) où la formule est en place (ses pastilles parues, le dernier mot sorti). */
function recipeEnd(m: Manifesto) {
  return wordCenter(MANIFESTO_WORDS.length, m) + m.recipeAt;
}

/** Début de la montée en pression (écrans). */
function pressureStart(m: Manifesto) {
  return recipeEnd(m) + m.pressureFrom;
}

/** Longueur de la montée en pression (écrans) : `pressureSpan`, sa fin (les fêlures) allongée de `resistSpan`. */
function pressureLength(m: Manifesto) {
  return Math.max(m.pressureSpan, 0.05) + Math.max(m.resistSpan, 0);
}

/**
 * Défilement (écrans) du haut de la page au mot liquide formé (formule, montée en pression, éclatement,
 * `burstTail`) : le zoom dans le trou du R part de là.
 */
export function manifestoScreens(m: Manifesto) {
  return pressureStart(m) + pressureLength(m) + m.burstTail;
}

/**
 * Défilement total de la page (écrans) : jusqu'au mot liquide, puis le zoom dans le R, le tunnel et la
 * sortie par le col du ballon et son éclatement (même somme que `exitScreens` de `portal.ts`), enfin le
 * château de cartes (`castleScreens` de `castle.ts`).
 */
export function pageScreens(t: Pick<BizarreTuning, 'manifesto' | 'portal' | 'castle'>) {
  return endScreens(t) + Math.max(t.castle.span, 0.1);
}

/** Défilement (écrans) jusqu'au bout de la sortie du ballon (son éclatement) : le château part de là. */
export function endScreens(t: Pick<BizarreTuning, 'manifesto' | 'portal'>) {
  const p = t.portal;
  const exit = Math.max(p.exitSpan, 0.1) + Math.max(p.turnSpan, 0.1) + Math.max(p.inflateSpan, 0.1) + Math.max(p.popSpan, 0.1);
  return manifestoScreens(t.manifesto) + Math.max(p.zoomSpan, 0.05) + Math.max(p.tunnelSpan, 0) + exit;
}

/**
 * Zone de résistance (écrans) : des premières fêlures (part `resistFrom` de la pression) à l'éclatement.
 * Il y faut plus de défilement, de plus en plus (`resistHard`), et la page y est repoussée si l'on s'arrête.
 */
export function resistZone(m: Manifesto) {
  const start = pressureStart(m) + Math.max(m.pressureSpan, 0.05) * m.resistFrom;
  return { start, end: pressureStart(m) + pressureLength(m) };
}

/**
 * Pression de la fiole (0 → 1 au défilement) ; 1 : seuil de l'éclatement passé. Jusqu'à `resistFrom`,
 * au rythme de `pressureSpan` ; ensuite elle avance de moins en moins vite sur la zone de résistance
 * (`1 - e^(-k q)` normalisé : un peu plus lente qu'avant au départ, e^k fois plus lente au bout).
 */
export function pressureShare(screens: number, m: Manifesto) {
  const x = screens - pressureStart(m);
  const span = Math.max(m.pressureSpan, 0.05);
  const from = Math.min(Math.max(m.resistFrom, 0), 1);
  if (x <= span * from) return Math.max(0, x / span);
  const zone = resistZone(m);
  const q = Math.min(1, (screens - zone.start) / Math.max(zone.end - zone.start, 0.01));
  const k = Math.max(m.resistHard, 0.01);
  return from + (1 - from) * ((1 - Math.exp(-k * q)) / (1 - Math.exp(-k)));
}

/** Formule (0 → 1) : pastilles qui paraissent pendant que le dernier mot sort par le haut. */
export function recipeShare(screens: number, m: Manifesto) {
  const end = recipeEnd(m);
  const span = Math.max(m.recipeIn, 0.02);
  return Math.min(1, Math.max(0, (screens - end + span) / span));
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

/**
 * Étape active (teinte de la fiole) : le mot dont la pose est la plus proche, avec une hystérésis ; la
 * formule une fois ses pastilles à moitié parues (le dernier mot est alors sorti) ; la fin dès que la
 * pression monte.
 */
export function activeWord(screens: number, previous: number, m: Manifesto) {
  if (screens >= pressureStart(m) + (previous === BURST ? -0.03 : 0.03)) return BURST;
  const recipeFrom = recipeEnd(m) - m.recipeIn * 0.6;
  if (screens >= recipeFrom + (previous >= RECIPE ? -0.03 : 0.03)) return RECIPE;
  const raw = (screens - m.first) / Math.max(m.step, 0.05) + 1.5;
  let index = Math.min(MANIFESTO_WORDS.length, Math.max(0, Math.floor(raw)));
  // Près d'une frontière, on garde le mot précédent (pas de clignotement d'un coloris à l'autre)
  const margin = 0.03 / Math.max(m.step, 0.05);
  if (index !== previous && previous < RECIPE && Math.abs(raw - Math.round(raw)) < margin && Math.abs(index - previous) === 1) {
    index = previous;
  }
  return index;
}

function fadeOut(t: number) {
  const k = Math.min(1, Math.max(0, t));
  return 1 - k * k * (3 - 2 * k);
}

/** Part des capitales encrée (le bas du dégradé se fond dans le papier) : la légende part avec elle. */
const INKED = 0.9;

/**
 * Légende du mot (0 → 1). Avant la pose : selon la phase, fondue en arrivant jusqu'à `caption`. Après :
 * pleine tant que le mot est là, fondue pendant que ses lettres passent le haut de l'écran (du haut
 * des capitales à la fin de leur partie encrée), `shift` = décalage du mot (px).
 */
export function captionShare(u: number, shift: number, layout: HeroLayout, m: Manifesto) {
  if (u <= 0) {
    const edge = Math.max(m.caption, 0.02);
    return fadeOut((-u - edge * 0.5) / (edge * 0.5));
  }
  const top = layout.baseline - layout.capHeight + shift;
  return fadeOut(-top / Math.max(layout.capHeight * INKED, 1));
}
