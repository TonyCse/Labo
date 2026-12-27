import { THEME_KEY } from './config';
import { useBizarre } from './store';

// Mode clair / sombre de /bizarre (sans three) : l'interrupteur de l'en-tête (`dom/ThemeToggle.tsx`, astre
// dessiné par `canvas/Astre.tsx`) bascule `useBizarre.theme`, `html[data-bz-theme]` et le choix gardé
// (`localStorage`). Posé avant le premier rendu par le script d'amorçage (`?theme=dark|light`, sinon le
// choix gardé, sinon clair). Vers la nuit, la lune tombe devant le soleil (éclipse) ; vers le jour, le soleil
// tombe devant la lune, qui s'efface derrière lui. La page suit (2026-12-27, demandé : look « Encre », papier
// et encre inversés) : part sombre `themeRuntime.dark` (0 → 1), écrite par le canvas au fil de l'éclipse (la
// page s'assombrit quand la lune couvre le soleil, s'éclaire quand le soleil la couvre), lue par le fond, les
// mots et la fiole ; `html[data-bz-dark]` (posé à mi-chemin, et par le script d'amorçage) bascule le DOM
// (`--bz-bg`, `--bz-ink`, en transition). Sans le canvas (sans WebGL, ou pas encore là) : basculé au moment
// où l'astre CSS couvre l'autre (`SWITCH_MS`), ou d'emblée en mouvement réduit.

export type Theme = 'light' | 'dark';

export const themeRuntime = {
  /** Bouton de l'interrupteur (mesuré par le canvas : l'astre est dessiné sous lui). */
  button: null as HTMLButtonElement | null,
  hovered: false,
  pressed: false,
  focusVisible: false,
  /**
   * Bascule (écrite par le canvas) : trajet en cours, `moon` (du jour à la nuit : la lune tombe devant le
   * soleil) ou `sun` (de la nuit au jour : le soleil tombe devant la lune), et son avancée `t` (0 → 1 ; au
   * bout, l'autre trajet prend le relais à 0 : posé le jour = `moon` à 0, la nuit = `sun` à 0). Hook de dev
   * `window.__bizarreTheme` : `hold` ≥ 0 impose `t` sur `path` (captures image par image).
   */
  path: 'moon' as 'moon' | 'sun',
  t: 0,
  hold: -1,
  /** Part sombre de la page (0 : jour, 1 : nuit), au fil de l'éclipse (`writeDark`). */
  dark: 0,
  /** Canvas monté (l'astre WebGL écrit `dark`) ; sinon `setTheme` bascule la page lui-même. */
  live: false,
};

/** Sans le canvas : bascule du DOM quand l'astre CSS couvre l'autre (`bz-moon-in` 30 % de 1,9 s, `bz-sun-in` 42 % de 1,4 s). */
const SWITCH_MS = 600;
let switchTimer = 0;

/** Part sombre de la page ; `html[data-bz-dark]` posé ou retiré à mi-chemin (seulement s'il change). */
export function writeDark(k: number) {
  themeRuntime.dark = k;
  const root = document.documentElement;
  const on = k >= 0.5;
  if (on !== root.hasAttribute('data-bz-dark')) root.toggleAttribute('data-bz-dark', on);
}

/** Thème posé par le script d'amorçage (avant l'hydratation) ; la page est posée dans ce thème. */
export function initialTheme(): Theme {
  const theme: Theme = document.documentElement.getAttribute('data-bz-theme') === 'dark' ? 'dark' : 'light';
  writeDark(theme === 'dark' ? 1 : 0);
  return theme;
}

/** Passe au thème `theme` (état, attribut de `<html>`, choix gardé). */
export function setTheme(theme: Theme) {
  useBizarre.setState({ theme });
  document.documentElement.setAttribute('data-bz-theme', theme);
  // Sans le canvas, rien ne suit l'éclipse : la page bascule quand l'astre CSS couvre l'autre
  window.clearTimeout(switchTimer);
  if (!themeRuntime.live) {
    const k = theme === 'dark' ? 1 : 0;
    const { reducedMotion, freeze } = useBizarre.getState();
    if (reducedMotion || freeze) writeDark(k);
    else switchTimer = window.setTimeout(() => writeDark(k), SWITCH_MS);
  }
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Stockage refusé (navigation privée stricte) : le choix vaut pour la visite
  }
}

export function toggleTheme() {
  setTheme(useBizarre.getState().theme === 'dark' ? 'light' : 'dark');
}
