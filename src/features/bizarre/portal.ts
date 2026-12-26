import type { BizarreTuning } from './config';
import { manifestoScreens } from './manifesto';

// Après la fin (sans three) : une fois le mot liquide formé, le défilement plonge la caméra dans le trou
// du R (il perce depuis son centre, grandit jusqu'à couvrir l'écran ; on y voit le tunnel, loin derrière),
// puis la traverse dans le tunnel (repris de l'accueil), enfin la sortie (« on était dans le ballon ») :
// les parois deviennent une membrane de latex rose, la lumière du bout est le col du ballon ; la caméra le
// franchit (blanc), se retourne et découvre le ballon de dehors, sur le papier, qui gonfle au défilement
// (`exitShape`). Tout est fonction du défilement lissé, réversible ;
// seul le départ attend que le mot soit lisible (l'éclatement se joue en temps réel ; la page y est retenue,
// `scroll.ts`) et le portail prêt : un défilement arrivé avant malgré tout est rattrapé en douceur. Appelé par le pas du
// défilement (`stepScroll`) : DOM et canvas en phase.

type Manifesto = BizarreTuning['manifesto'];
type Portal = BizarreTuning['portal'];

export const portalRuntime = {
  /** Défilement (écrans) depuis le début du zoom, rattrapage compris. */
  progress: 0,
  /** Zoom dans le R (0 → 1), puis tunnel (écrans depuis son entrée). */
  zoom: 0,
  tunnel: 0,
  /** Zoom au bout : le trou couvre l'écran, le reste de la scène n'est plus dessiné. */
  cover: false,
  /** Avance permise (écrans) : 0 tant que le mot n'est pas lisible (ou le portail pas prêt), puis croît à `catchUp` / s. */
  cap: 0,
  /** Sortie (écrans après le tunnel) : membrane, col franchi, retournement, gonflement. */
  exit: 0,
  /** Col franchi : le papier est revenu, le ballon est dehors (le tunnel n'est plus dessiné). */
  paper: false,
  /** Relais du tunnel au ballon vu de dedans (0 → 1, fondu enchaîné, `exitShape`). */
  handoff: 0,
  /** Marche de la caméra du ballon (0 → 1, `exitShape`) : dedans, le col, dehors, le tour. */
  walk: 0,
  /**
   * Portail prêt à être dessiné (écrit par `canvas/Portal.tsx`) : programmes du tunnel compilés et liés, trou du R
   * trouvé (champ du mot calculé). Le défilement n'entre pas dans le zoom avant (sinon il avançait sans rien montrer).
   */
  ready: false,
};

/**
 * Marche de la caméra du ballon (`walk` 0 → 1, `canvas/Balloon.tsx`) : elle part dans le ballon, `start`
 * sous le centre visé (le regard vers le haut de la paroi, comme dans le tunnel retourné), recule le long de
 * l'axe en distance logarithmique (1 - (1 - w / `reach`)^`ease` : elle part lancée, comme le recul du tunnel,
 * et ralentit) jusqu'au cadrage final ; elle passe le col vers 0,2 et en sort vers `out` (l'en-tête repasse en
 * sombre). Sans three : partagé avec le DOM.
 */
export const BALLOON_WALK = { start: 0.12, reach: 0.92, ease: 2.16, out: 0.25 } as const;

/** Longueur de la sortie (écrans) : membrane et col, retournement, gonflement, éclatement. */
export function exitScreens(p: Portal) {
  return inflatedAt(p) + Math.max(p.popSpan, 0.1);
}

/** Ballon gonflé au maximum (écrans après le tunnel) : l'aiguille tombe (`balloon/pop.ts`). */
export function inflatedAt(p: Portal) {
  return Math.max(p.exitSpan, 0.1) + Math.max(p.turnSpan, 0.1) + Math.max(p.inflateSpan, 0.1);
}

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Pas du portail. `screens` : défilement lissé (écrans) ; `released` : mot de la fin lisible (`burstReleased`) ;
 * `waiting` : portail pas encore prêt à être dessiné (le zoom ne part pas : il avançait sans rien montrer, puis
 * le trou paraissait d'un coup déjà grand ; une fois prêt, rattrapé à `catchUp`) ; `instant` : gel, mouvement
 * réduit ou premier pas (position restaurée : pas de rattrapage).
 */
export function stepPortal(dt: number, screens: number, m: Manifesto, p: Portal, released: boolean, waiting: boolean, instant: boolean) {
  const r = portalRuntime;
  const span = Math.max(p.zoomSpan, 0.05);
  const tunnel = Math.max(p.tunnelSpan, 0);
  const total = span + tunnel + exitScreens(p);
  const raw = Math.min(total, Math.max(0, screens - manifestoScreens(m)));
  if (!released) r.cap = 0;
  else if (instant || r.cap === Number.POSITIVE_INFINITY) r.cap = Number.POSITIVE_INFINITY;
  else if (waiting && r.progress <= 0) r.cap = 0;
  else r.cap = Math.max(r.cap, r.progress) + dt * Math.max(p.catchUp, 0.05);
  r.progress = Math.min(raw, r.cap);
  r.zoom = Math.min(1, r.progress / span);
  r.tunnel = Math.min(tunnel, Math.max(0, r.progress - span));
  r.exit = Math.max(0, r.progress - span - tunnel);
  r.cover = r.zoom >= 1;
  r.paper = r.exit >= Math.max(p.exitSpan, 0.1);
  const ex = exitShape(r.exit, p);
  r.handoff = ex.handoff;
  r.walk = ex.walk;
}

/** Marche de la caméra du ballon quand le col est franchi (fin du relais, `paper`). */
export function paperWalk(p: Portal) {
  const e = Math.max(p.exitSpan, 0.1);
  const hand = Math.min(Math.max(p.handFrom, 0.3), 0.98);
  return (e * (1 - hand)) / (e * (1 - hand) + Math.max(p.turnSpan, 0.1));
}

/** Étapes du zoom (`zoom` 0 → 1), partagées par le canvas et le DOM. */
export function portalShape(zoom: number, p: Portal) {
  const k = Math.min(1, Math.max(0, (zoom - p.scaleFrom) / Math.max(1 - p.scaleFrom, 0.05)));
  const a = Math.min(1, Math.max(0, (zoom - 0.1) / 0.9));
  return {
    /** Le trou perce depuis son centre jusqu'au bord de la lettre. */
    open: smoothstep(0, Math.max(p.openTo, 0.01), zoom),
    /** Part du grossissement, en logarithme (lente au départ et à l'arrivée). */
    scale: k * k * (3 - 2 * k),
    /** Le trou gagne le centre de l'écran. */
    center: smoothstep(p.centerFrom, Math.max(p.centerTo, p.centerFrom + 0.01), zoom),
    /** Recul restant de la caméra du tunnel (part de `approach`), qui s'avance vers l'entrée. */
    approach: 1 - Math.pow(a, 1.5),
    /** Anneaux allumés de l'avant vers le fond, étoiles une à une. */
    rings: smoothstep(0.04, 0.7, zoom),
    stars: smoothstep(0, 0.45, zoom),
    /** Légende du mot : partie au premier défilement. */
    caption: 1 - smoothstep(0, 0.12, zoom),
    /** Écran presque tout dans le tunnel : en-tête et curseur passent en clair. */
    night: zoom >= 0.68,
  };
}

/**
 * Étapes de la sortie (`exit`, écrans après le tunnel), partagées par le canvas et le DOM : la galaxie
 * rosit (`rose`), pivot de la caméra vers d'où elle vient (2026-12-25, demandé : on sort « par le cul » du
 * ballon, en le voyant devant soi ; retournée, elle revoit le chemin de l'aller), recul vers le col,
 * membrane de latex en approchant (parois roses, anneaux en stries, lumière du bout devenue le col), relais
 * vers le ballon vu de dedans (2026-12-26, demandé : plus d'éclair blanc, « on sort du cul du ballon »,
 * fondu enchaîné sur le même latex et la même galaxie), recul à travers le col, tour dehors, gonflement.
 */
export function exitShape(exit: number, p: Portal) {
  const e = Math.max(p.exitSpan, 0.1);
  const turn = Math.max(p.turnSpan, 0.1);
  const out = exit - e;
  const from = Math.min(Math.max(p.pivotFrom, 0), 0.9);
  const to = Math.min(Math.max(p.pivotTo, from + 0.05), 1);
  // Le recul ne s'emballe qu'à mi-demi-tour : retournée, la caméra voit d'abord le chemin parcouru
  const start = (from + to) / 2;
  const k = Math.min(1, Math.max(0, (exit / e - start) / Math.max(1 - start, 0.05)));
  const memFrom = Math.min(Math.max(p.membraneFrom, 0), 0.95);
  const hand = Math.min(Math.max(p.handFrom, 0.3), 0.98);
  return {
    /** Galaxie teintée par la lumière qui passe le latex (rien n'est caché). */
    rose: smoothstep(0, e * Math.max(p.roseTo, 0.01), exit),
    /** Membrane opaque (parois, anneaux en stries, lumière du bout devenue le col) : en approchant du col. */
    latex: smoothstep(e * memFrom, e * Math.min(Math.max(p.membraneTo, memFrom + 0.02), 1), exit),
    /** Pivot vers l'arrière (0 → 1) : la caméra regarde d'où elle vient. */
    pivot: smoothstep(e * from, e * to, exit),
    /** Recul vers le col (0 → 1), qui accélère. */
    rush: k * k * (2 - k),
    /**
     * Relais (0 → 1, fin de `exitSpan`) : le tunnel se fond dans le ballon vu de dedans (même latex, même
     * galaxie), sans éclair ; col franchi (`paper`), le tunnel n'est plus dessiné.
     */
    handoff: smoothstep(e * hand, e, exit),
    /** Marche de la caméra du ballon (0 → 1) : de dedans (relais) à travers le col, puis le tour dehors. */
    walk: Math.min(1, Math.max(0, (exit - e * hand) / (e * (1 - hand) + turn))),
    paper: out >= 0,
    turn: Math.min(1, Math.max(0, out / turn)),
    inflate: Math.min(1, Math.max(0, (out - turn) / Math.max(p.inflateSpan, 0.1))),
  };
}
