import { create } from 'zustand';
import { COLOR_ORDER, MANIFESTO_WORDS, type ColorKey, type QualityTier } from './config';
import { DEFAULT_PARAMS, paramsToSearch, writeRootDataset, type BizarreParams } from './params';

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
  /** Mot du manifeste le plus proche de sa pose (0 : l'accueil, BIZARRE), écrit au défilement. */
  word: number;
}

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
}));

/** Coloris montré par la fiole : celui du mot du manifeste, sinon celui de l'accueil (`current`). */
export function displayColor(s: { current: ColorKey; word: number }): ColorKey {
  return s.word > 0 ? (MANIFESTO_WORDS[s.word - 1]?.color ?? s.current) : s.current;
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
