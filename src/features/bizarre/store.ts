import { create } from 'zustand';
import { colorwaySpec, mixSpec, type ColorSpec } from './colors';
import { COLOR_ORDER, MANIFESTO_WORDS, type ColorKey, type FocusPart, type IngredientId, type QualityTier } from './config';
import { DEFAULT_PARAMS, paramsToSearch, writeRootDataset, type BizarreParams } from './params';
import type { Theme } from './theme';

// État de /bizarre (zustand, sans three) : paramètres de la planche, coloris affiché, réglages de
// l'overlay. Lecture transiente dans useFrame (`useBizarre.getState()`).

interface BizarreState extends BizarreParams {
  /** Coloris affiché : `color` s'il est imposé par l'URL, sinon celui du cycle. */
  current: ColorKey;
  overlayOpacity: number;
  overlayDifference: boolean;
  /** Recale la maquette sur la composition de référence (`MOCKUP_FIT`). */
  overlayFit: boolean;
  overlayHidden: boolean;
  reducedMotion: boolean;
  quality: QualityTier;
  /** Scène prête (fiole chargée, shaders compilés) : le canvas paraît (`html[data-bz-ready]`). */
  ready: boolean;
  /**
   * Étape du défilement : 0 l'accueil (BIZARRE), 1 à N le mot du manifeste le plus proche de sa pose,
   * `RECIPE_STAGE` la formule (pastilles), `BURST_STAGE` la fin (pression, éclatement). Écrite au
   * défilement.
   */
  word: number;
  /** Pastilles versées dans la fiole (ordre d'arrivée). */
  recipe: IngredientId[];
  /** Fiole éclatée (fin de la page) : plus de fiole ni de bouton clavier. */
  burst: boolean;
  /** Mode clair / sombre (interrupteur de l'en-tête, `theme.ts`). */
  theme: Theme;
}

/** Étape de la formule, après le dernier mot du manifeste, puis de la fin (pression, éclatement). */
export const RECIPE_STAGE = MANIFESTO_WORDS.length + 1;
export const BURST_STAGE = RECIPE_STAGE + 1;

export const useBizarre = create<BizarreState>()(() => ({
  ...DEFAULT_PARAMS,
  current: COLOR_ORDER[0],
  overlayOpacity: 0.5,
  overlayDifference: false,
  overlayFit: true,
  overlayHidden: false,
  reducedMotion: false,
  quality: 'high',
  ready: false,
  word: 0,
  recipe: [],
  burst: false,
  theme: 'light',
}));

/**
 * Teinte montrée par la fiole : le mélange des pastilles dans la formule, le coloris du mot dans le
 * manifeste, sinon celui de l'accueil (`current`). Mémorisée : même état, même objet.
 */
let shown: { key: string; spec: ColorSpec } | null = null;
export function displaySpec(s: {
  current: ColorKey;
  word: number;
  recipe: readonly IngredientId[];
  focus?: readonly FocusPart[] | null;
}): ColorSpec {
  // Banc d'essai des pastilles : le mélange dès qu'une pastille est versée
  const bench = s.focus?.includes('pastilles') && s.recipe.length > 0;
  const word = s.word >= RECIPE_STAGE || bench ? null : s.word > 0 ? MANIFESTO_WORDS[s.word - 1]?.color : s.current;
  const key = word ?? `mix:${s.recipe.join('+')}`;
  if (shown?.key !== key) shown = { key, spec: word ? colorwaySpec(word) : mixSpec(s.recipe) };
  return shown.spec;
}

/** Verse une pastille dans la fiole (sans effet si elle y est déjà). */
export function addIngredient(id: IngredientId) {
  const { recipe } = useBizarre.getState();
  if (!recipe.includes(id)) useBizarre.setState({ recipe: [...recipe, id] });
}

/** Retire des pastilles de la fiole (les autres y restent : leur mélange ; aucune : eau claire). */
export function removeIngredients(ids: readonly IngredientId[]) {
  const { recipe } = useBizarre.getState();
  const kept = recipe.filter((id) => !ids.includes(id));
  if (kept.length !== recipe.length) useBizarre.setState({ recipe: kept });
}

/** Vide la fiole (eau claire). */
export function clearRecipe() {
  if (useBizarre.getState().recipe.length) useBizarre.setState({ recipe: [] });
}

/**
 * Change des paramètres de la planche : état, attributs de `<html>` (lus par le CSS) et URL
 * (`replaceState`, pour copier un lien partageable).
 */
export function applyParams(patch: Partial<BizarreParams>, { writeUrl = true } = {}) {
  const s = useBizarre.getState();
  const next: BizarreParams = {
    focus: s.focus,
    color: s.color,
    overlay: s.overlay,
    freeze: s.freeze,
    debug: s.debug,
    ...patch,
  };
  const current = next.color ?? s.current;
  useBizarre.setState({ ...next, current });
  writeRootDataset(next, current);
  if (writeUrl) {
    const url = `${window.location.pathname}${paramsToSearch(next)}${window.location.hash}`;
    window.history.replaceState(window.history.state, '', url);
  }
}

/**
 * Coloris suivant (JAUNE → LILAS → BLEU → NOIR, en boucle). Un coloris imposé suit dans l'URL. Dans le
 * manifeste, le coloris est celui du mot : rien ne change.
 */
export function nextColor() {
  const { current, color, word } = useBizarre.getState();
  if (word > 0) return;
  const key = COLOR_ORDER[(COLOR_ORDER.indexOf(current) + 1) % COLOR_ORDER.length];
  if (color) {
    applyParams({ color: key });
  } else {
    useBizarre.setState({ current: key });
    document.documentElement.setAttribute('data-bz-color', key);
  }
}
