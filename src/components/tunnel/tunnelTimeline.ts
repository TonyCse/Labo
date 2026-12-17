import { TUNNEL_VH } from '@/config/experience';

// Chronologie du tunnel, transition T1 comprise, partagée par le DOM et le canvas, sans three.
// Unité : la progression `scrollRuntime.tunnel`, en écrans (0 = la section entre par le bas : la
// recette remplit l'écran ; 1 = son haut atteint le haut de l'écran ; TUNNEL_END = fin de la
// traversée épinglée).
//
// T1 (la fiole éclate) occupe le début de la section : surchauffe, bris (éclats et gerbe de liquide
// rejoués au défilement), fumée blanc-gris qui noircit et gonfle jusqu'à couvrir l'écran, nuit posée
// sous la fumée, étoiles qui s'allument une à une, une pause dans la nuit étoilée (`T1_PAUSE`), puis
// trou tourbillonnant qui s'ouvre sur le tunnel.

export const TUNNEL_END = TUNNEL_VH / 100;

/** La fiole éclate (en descendant) ; au-dessus, elle est entière (elle se reconstitue en remontant). */
export const SHATTER_AT = 0.05;
/** Rejeu des éclats et de la gerbe : de l'éclatement à cette distance (écrans). */
const SHARD_SPAN = 1.05;
/** Mouvement réduit : la fiole disparaît sous le voile noir (couvrant) au lieu d'éclater. */
export const REDUCED_BREAK_AT = 0.95;
/** Arrivée du cran depuis la recette : fumée noire amincie, les étoiles percent (le trou attend). */
export const T1_LAND = 1.5;
/**
 * Pause (écrans) entre la fumée et le début du tunnel : tout ce qui suit (trou, anneaux, Voie lactée,
 * traversée, mots) est décalé d'autant, la section aussi (`TUNNEL_VH`, `TUNNEL_WORDS[].at`).
 */
export const T1_PAUSE = 0.45;
/** Le trou tourbillonnant commence à s'ouvrir (après l'arrivée du cran et la pause). */
export const HOLE_AT = 1.35 + T1_PAUSE;
/** Fin de T1 : la fumée s'est retirée, on est à l'entrée du tunnel. */
export const T1_END = 2.35 + T1_PAUSE;
/** La traversée commence pendant que la fumée s'ouvre : on est aspiré dans le tunnel. */
export const TRAVEL_START = 1.7 + T1_PAUSE;

export function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Surchauffe de la fiole juste avant l'éclatement (s'ajoute à celle de la recette complète). */
export const heatFactor = (progress: number) => smoothstep(progress, -0.02, SHATTER_AT);

/**
 * Rejeu de la simulation des éclats (0 → 1) : ralenti au départ (vitesse de lecture qui monte),
 * comme une prise de vue à haute vitesse.
 */
export function shardPlayback(progress: number): number {
  const x = Math.min(Math.max((progress - SHATTER_AT) / SHARD_SPAN, 0), 1);
  return x * (0.35 + 0.65 * x);
}

/** Fumée : assombrissement (blanc-gris → noir) et couverture de l'écran depuis la fiole. */
export const smokeDarkFactor = (progress: number) => smoothstep(progress, 0.4, 1.0);
export const smokeCoverFactor = (progress: number) => smoothstep(progress, 0.38, 1.05);
/** Dans le noir, la fumée s'amincit par endroits : les étoiles percent. */
export const smokeThinFactor = (progress: number) => smoothstep(progress, 1.12, 1.5);
/** Trou tourbillonnant qui s'ouvre depuis le centre et emporte la fumée. */
export const smokeHoleFactor = (progress: number) => smoothstep(progress, HOLE_AT, T1_END);

/** Bascule vers l'espace (ciel nocturne, bloom), posée sous la fumée totale. */
export const spaceFactor = (progress: number) => smoothstep(progress, 1.04, 1.2);

/** Les étoiles s'allument une à une (seuil propre à chaque étoile). */
export const starsFactor = (progress: number) => smoothstep(progress, 1.12, 1.95);

/** Le tunnel émerge : arches allumées en cascade de l'avant vers le fond. */
export const ringsFactor = (progress: number) => smoothstep(progress, HOLE_AT + 0.05, T1_END + 0.1);

/** La Voie lactée se lève avec l'ouverture du trou (après les premières étoiles). */
export const milkyWayFactor = (progress: number) => smoothstep(progress, HOLE_AT - 0.05, T1_END - 0.05);

/** Mouvement réduit : le voile noir se lève à l'ouverture du tunnel. */
export const veilLiftFactor = (progress: number) => smoothstep(progress, HOLE_AT - 0.05, HOLE_AT + 0.65);

/** Distance parcourue (en écrans de défilement) depuis le début de la traversée. */
export const travelScreens = (progress: number) => Math.max(progress - TRAVEL_START, 0);

/** Distance (en écrans) entre la caméra et un repère placé à `at` : négative une fois dépassé. */
export const screensAhead = (at: number, progress: number) => at - Math.max(progress, TRAVEL_START);

/** Approche finale : la lumière du fond grandit et le message de fin apparaît. */
export const arrival = (progress: number) => smoothstep(progress, TUNNEL_END - 1.5, TUNNEL_END - 0.1);

/**
 * T2 : la lumière du bout du tunnel est le ballon vu de loin. Son cœur vire du blanc-bleu au rose
 * au fil de la traversée ; le halo rose grandit et teinte les dernières arches.
 */
export const pinkFactor = (progress: number) => smoothstep(progress, TRAVEL_START + 1.2, TUNNEL_END - 0.2);
