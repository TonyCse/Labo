import { smoothstep, spaceFactor } from '@/components/tunnel/tunnelTimeline';
import { UNIVERSE_VH } from '@/config/experience';

// Chronologie du nouvel univers (scène 5), partagée par le DOM et le canvas, sans three.
// Unité : la progression `scrollRuntime.universe`, en écrans (0 = la section entre par le bas,
// 1 = son haut atteint le haut de l'écran). `scrollRuntime.contact` : arrivée du contact, idem.

export const UNIVERSE_END = UNIVERSE_VH / 100;
/** Bascule de scène, au plus blanc du passage de la lumière. */
export const UNIVERSE_PHASE_AT = 0.56;
/** Les yeux s'ouvrent une fois le voile presque dissipé. */
export const WAKE_AT = 0.72;

/** La lumière du bout du tunnel fonce vers nous (une fois les textes du tunnel partis). */
export const rushFactor = (universe: number) => smoothstep(universe, 0.14, 0.56);

/** Voile blanc : monte jusqu'à la bascule, puis se dissipe sur le nouvel univers. */
export const whiteoutFactor = (universe: number) =>
  smoothstep(universe, 0.24, 0.54) * (1 - smoothstep(universe, 0.58, 0.96));

/** Sortie de l'espace (le thème choisi revient), masquée par le voile. */
export const leaveSpaceFactor = (universe: number) => smoothstep(universe, 0.5, 0.58);

/** Le nouvel univers apparaît sous le voile. */
export const revealFactor = (universe: number) => smoothstep(universe, 0.5, 0.6);

// Passage au contact, en progression du contact (négative pendant la pause épinglée de l'univers) :
// le message s'en va d'abord, les yeux s'écartent, puis le panneau se matérialise presque sur place
// et son contenu suit en cascade.

/** Les yeux s'écartent pour laisser la place au contact. */
export const contactFactor = (contact: number) => smoothstep(contact, -0.1, 0.85);

/** Le message de l'univers monte et s'efface. */
export const universeExitFactor = (contact: number) => smoothstep(contact, -0.2, 0.22);

/** Le panneau du contact apparaît (fondu, net, léger envol) ; puis son contenu. */
export const contactArriveFactor = (contact: number) => smoothstep(contact, 0.15, 0.88);
export const contactContentFactor = (contact: number) => smoothstep(contact, 0.42, 1);

/** Part d'espace (ciel nocturne forcé) : entrée du tunnel, jusqu'au passage de la lumière. */
export function spaceAmount(tunnel: number, universe: number): number {
  return spaceFactor(tunnel) * (1 - leaveSpaceFactor(universe));
}
