import { COLOR_ORDER, FOCUS_PARTS, PALETTE, THEME_KEY, type ColorKey, type FocusPart } from './config';

// Paramètres d'URL de la planche de validation : ?focus= ?color= ?overlay=1 ?freeze=1 ?debug ; ?theme=dark|light (lu
// seulement par le script d'amorçage, `theme.ts`).
// Lus dans `window.location` (pas de useSearchParams avec cacheComponents).

export interface BizarreParams {
  /** Éléments affichés seuls (null : la page entière). */
  focus: FocusPart[] | null;
  /** Coloris imposé (null : cycle normal, au clic sur la fiole). */
  color: ColorKey | null;
  overlay: boolean;
  freeze: boolean;
  debug: boolean;
}

export const DEFAULT_PARAMS: BizarreParams = { focus: null, color: null, overlay: false, freeze: false, debug: false };

function parseFocus(raw: string | null): FocusPart[] | null {
  if (!raw) return null;
  const keys = raw.split(',').map((k) => k.trim());
  if (keys.includes('page')) return null;
  const parts = FOCUS_PARTS.filter((p) => keys.includes(p));
  return parts.length > 0 ? parts : null;
}

export function parseParams(search: string): BizarreParams {
  const q = new URLSearchParams(search);
  const color = q.get('color');
  return {
    focus: parseFocus(q.get('focus')),
    color: (COLOR_ORDER as readonly string[]).includes(color ?? '') ? (color as ColorKey) : null,
    overlay: q.get('overlay') === '1',
    freeze: q.get('freeze') === '1',
    debug: q.has('debug'),
  };
}

/** Chaîne de requête (avec `?`, vide si rien) dans un ordre stable, pour des liens lisibles. */
export function paramsToSearch(p: BizarreParams): string {
  const parts: string[] = [];
  if (p.focus) parts.push(`focus=${p.focus.join(',')}`);
  if (p.color) parts.push(`color=${p.color}`);
  if (p.overlay) parts.push('overlay=1');
  if (p.freeze) parts.push('freeze=1');
  if (p.debug) parts.push('debug');
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

/** Banc d'essai des pastilles (`?focus=pastilles`, seule ou avec d'autres parties). */
export function isPillBench(focus: readonly FocusPart[] | null): boolean {
  return focus !== null && focus.includes('pastilles');
}

/**
 * Élément visible selon le focus. `pastilles` seule : tout l'accueil derrière les pastilles (la
 * réfraction de la vraie scène) ; avec d'autres parties, celles-là seulement.
 */
export function isPartVisible(focus: readonly FocusPart[] | null, part: FocusPart): boolean {
  return focus === null || focus.includes(part) || (focus.length === 1 && focus[0] === 'pastilles');
}

/**
 * Attributs de `<html>` lus par le CSS (focus, coloris, gel) : posés par le script d'amorçage avant
 * le premier rendu (pas de flash), puis tenus à jour par `applyParams`.
 */
export function writeRootDataset(p: BizarreParams, color: ColorKey) {
  const root = document.documentElement;
  if (p.focus) root.setAttribute('data-bz-focus', p.focus.join(' '));
  else root.removeAttribute('data-bz-focus');
  root.setAttribute('data-bz-color', color);
  root.toggleAttribute('data-bz-freeze', p.freeze);
  root.toggleAttribute('data-bz-overlay', p.overlay);
}

/**
 * Position gardée au départ de la page (écrans, `sessionStorage`, écrite par `scroll.ts`) : rechargée (ou
 * revenue par l'historique) au-delà de `DEEP_FROM` écran, l'accueil, BIZARRE et le repère restent cachés
 * (`html[data-bz-deep]`) jusqu'au premier pas du défilement, qui les place (sinon l'état du haut de page
 * paraissait le temps de l'hydratation). Chrome restaure le défilement avant le premier rendu.
 */
export const SCROLL_KEY = 'bz-scroll';
export const DEEP_FROM = 0.05;

const ACCENTS = Object.fromEntries(COLOR_ORDER.map((k) => [k, PALETTE[k].accent]));

/** Script d'amorçage (ES5, sans dépendance), exécuté avant l'hydratation. */
export const BOOT_SCRIPT = `(function(){try{
var q=new URLSearchParams(location.search),d=document.documentElement;
var parts=${JSON.stringify(FOCUS_PARTS)},order=${JSON.stringify(COLOR_ORDER)},accents=${JSON.stringify(ACCENTS)};
var f=q.get('focus');
if(f){var keys=f.split(','),l=[];if(keys.indexOf('page')<0){for(var i=0;i<parts.length;i++){if(keys.indexOf(parts[i])>=0)l.push(parts[i]);}}
if(l.length)d.setAttribute('data-bz-focus',l.join(' '));}
var c=q.get('color');if(order.indexOf(c)<0)c=order[0];
d.setAttribute('data-bz-color',c);d.style.setProperty('--bz-accent',accents[c]);
if(q.get('freeze')==='1')d.setAttribute('data-bz-freeze','');
if(q.get('overlay')==='1')d.setAttribute('data-bz-overlay','');
var th=q.get('theme');if(th!=='dark'&&th!=='light'){try{th=localStorage.getItem('${THEME_KEY}');}catch(e){th=null;}}
d.setAttribute('data-bz-theme',th==='dark'?'dark':'light');if(th==='dark')d.setAttribute('data-bz-dark','');
var n=performance.getEntriesByType('navigation')[0];
if(n&&(n.type==='reload'||n.type==='back_forward')&&parseFloat(sessionStorage.getItem('${SCROLL_KEY}'))>${DEEP_FROM}){d.setAttribute('data-bz-deep','');setTimeout(function(){d.removeAttribute('data-bz-deep');},5000);}
}catch(e){}})();`;
