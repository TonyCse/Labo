import { TUNNEL_VH } from '@/config/experience';

// Chronologie du tunnel (scène 4), partagée par le DOM et le canvas, sans three.
// Unité : la progression `scrollRuntime.tunnel`, en écrans (0 = la section entre par le bas,
// 1 = son haut atteint le haut de l'écran, TUNNEL_END = fin de la traversée épinglée).

export const TUNNEL_END = TUNNEL_VH / 100;
/** La traversée commence un peu avant l'épinglage : le mouvement est déjà lancé à l'arrivée. */
export const TRAVEL_START = 0.7;
/** Sans validation, la recette se termine d'elle-même à ce point de l'entrée. */
export const AUTO_FINISH_AT = 0.3;

export function smoothstep(x: number, edge0: number, edge1: number): number {
  const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
  return t * t * (3 - 2 * t);
}

/** Bascule vers l'espace : ciel nocturne, étoiles et bloom, quel que soit le thème choisi. */
export const spaceFactor = (progress: number) => smoothstep(progress, 0.12, 0.95);

/**
 * Traversée de la peinture de l'explosion : elle s'ouvre depuis la fiole et s'écarte vers les
 * bords, une fois la nuit déjà tombée derrière elle (le tunnel apparaît dans la trouée).
 */
export const paintClear = (progress: number) => smoothstep(progress, 0.4, 1);

/** Départ de la fiole vers la lumière du fond. */
export const departFactor = (progress: number) => smoothstep(progress, 0.55, 2.2);

/** Distance parcourue (en écrans de défilement) depuis le début de la traversée. */
export const travelScreens = (progress: number) => Math.max(progress - TRAVEL_START, 0);

/** Distance (en écrans) entre la caméra et un repère placé à `at` : négative une fois dépassé. */
export const screensAhead = (at: number, progress: number) => at - Math.max(progress, TRAVEL_START);

/** Approche finale : la lumière du fond grandit et le message de fin apparaît. */
export const arrival = (progress: number) => smoothstep(progress, TUNNEL_END - 1.5, TUNNEL_END - 0.1);
