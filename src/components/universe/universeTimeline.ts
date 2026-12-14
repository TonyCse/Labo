import { smoothstep, spaceFactor } from '@/components/tunnel/tunnelTimeline';

// Chronologie de la fin du parcours (sortie du tunnel, ballon, cartes, contact), partagée par le DOM
// et le canvas, sans three. Unité : la progression `scrollRuntime.universe` (arrivée du ballon), en
// écrans (0 = la scène entre par le bas, 1 = son haut atteint le haut de l'écran).
// `scrollRuntime.cards` et `scrollRuntime.contact` : arrivée des cartes et du contact, idem. Le propre
// de chaque scène vit dans son dossier (`components/contact/variants`).

/** Bascule de scène, au plus blanc du passage de la lumière. */
export const UNIVERSE_PHASE_AT = 0.56;

/** La lumière du bout du tunnel fonce vers nous (une fois les textes du tunnel partis). */
export const rushFactor = (universe: number) => smoothstep(universe, 0.14, 0.56);

/** Voile blanc : monte jusqu'à la bascule, puis se dissipe sur le nouvel univers. */
export const whiteoutFactor = (universe: number) =>
  smoothstep(universe, 0.24, 0.54) * (1 - smoothstep(universe, 0.58, 0.96));

/** Sortie de l'espace (le thème choisi revient), masquée par le voile. */
export const leaveSpaceFactor = (universe: number) => smoothstep(universe, 0.5, 0.58);

/** Le nouvel univers apparaît sous le voile. */
export const revealFactor = (universe: number) => smoothstep(universe, 0.5, 0.6);

/**
 * Sans WebGL (cartes dessinées en 2D) : les cartes paraissent à l'arrivée de leur scène. Avec WebGL,
 * elles jaillissent de l'explosion du ballon (T3, `universeRuntime.cards`).
 */
export const cardsRevealFactor = (cards: number) => smoothstep(cards, 0.45, 0.6);

/**
 * T2 : surexposition rose (adaptation de l'œil) : l'exposition monte avec la ruée vers la lumière, puis
 * redescend sur l'aurora du ballon.
 */
export const overexposeFactor = (universe: number) =>
  smoothstep(universe, 0.16, 0.5) * (1 - smoothstep(universe, 0.56, 1.05));

// Passage au contact, en progression du contact (négative pendant la pause épinglée de la scène) :
// la scène fait place (les yeux s'écartent), puis le panneau se matérialise presque sur place et son
// contenu suit en cascade.

/** La scène fait place au contact. */
export const contactFactor = (contact: number) => smoothstep(contact, -0.1, 0.85);

/** Le panneau du contact apparaît (fondu, net, léger envol) ; puis son contenu. */
export const contactArriveFactor = (contact: number) => smoothstep(contact, 0.15, 0.88);
export const contactContentFactor = (contact: number) => smoothstep(contact, 0.42, 1);

/** Part d'espace (ciel nocturne forcé) : entrée du tunnel, jusqu'au passage de la lumière. */
export function spaceAmount(tunnel: number, universe: number): number {
  return spaceFactor(tunnel) * (1 - leaveSpaceFactor(universe));
}
