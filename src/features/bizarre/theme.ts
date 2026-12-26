import { THEME_KEY } from './config';
import { useBizarre } from './store';

// Mode clair / sombre de /bizarre (sans three) : l'interrupteur de l'en-tête (`dom/ThemeToggle.tsx`, astre
// dessiné par `canvas/Astre.tsx`) bascule `useBizarre.theme`, `html[data-bz-theme]` et le choix gardé
// (`localStorage`). Posé avant le premier rendu par le script d'amorçage (`?theme=dark|light`, sinon le
// choix gardé, sinon clair). La page n'en tient pas encore compte (2026-12-26, demandé : l'interrupteur
// seul, la page entière plus tard) : seul l'astre change (soleil, la lune tombe devant lui, éclipse, lune).

export type Theme = 'light' | 'dark';

export const themeRuntime = {
  /** Bouton de l'interrupteur (mesuré par le canvas : l'astre est dessiné sous lui). */
  button: null as HTMLButtonElement | null,
  hovered: false,
  pressed: false,
  focusVisible: false,
  /**
   * Avancée de la bascule (écrite par le canvas) : 0 le jour (soleil), 1 la nuit (lune éclairée) ; durée selon
   * la chute de la lune (du haut de l'écran jusqu'au soleil). Hook de dev
   * `window.__bizarreTheme` : `hold` ≥ 0 impose `t` (captures image par image).
   */
  t: 0,
  hold: -1,
  /** Page sombre sous l'astre (0 tant que la page n'applique pas le thème) : éblouissement dosé pour le noir. */
  page: 0,
  /**
   * Bouton flottant écarté (téléphone : il serait sur la carte du formulaire de contact ; écrit par `scroll.ts`,
   * avec `html[data-bz-astre-away]`).
   */
  away: false,
};

/** Thème posé par le script d'amorçage (avant l'hydratation). */
export function initialTheme(): Theme {
  return document.documentElement.getAttribute('data-bz-theme') === 'dark' ? 'dark' : 'light';
}

/** Passe au thème `theme` (état, attribut de `<html>`, choix gardé). */
export function setTheme(theme: Theme) {
  useBizarre.setState({ theme });
  document.documentElement.setAttribute('data-bz-theme', theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Stockage refusé (navigation privée stricte) : le choix vaut pour la visite
  }
}

export function toggleTheme() {
  setTheme(useBizarre.getState().theme === 'dark' ? 'light' : 'dark');
}
