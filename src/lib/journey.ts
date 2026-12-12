// Parcours en quatre univers : le labo (accueil, manifeste, recette), la galaxie (tunnel), le ballon
// et les cartes. Poids de chaque univers (somme 1), recalculés à chaque image par `SpaceController`
// (canvas/Controllers.tsx) depuis la progression du défilement : étalonnage, aurora et tout réglage
// « par univers » s'y mêlent sans à-coup aux transitions. Sans three (lisible côté DOM).

export const UNIVERSES = ['labo', 'galaxy', 'balloon', 'cards'] as const;
export type UniverseKey = (typeof UNIVERSES)[number];

export const journeyRuntime: Record<UniverseKey, number> = { labo: 1, galaxy: 0, balloon: 0, cards: 0 };

/**
 * Poids des univers. `space` : part de la galaxie (nuit du tunnel), `end` : arrivée du ballon (sortie
 * du tunnel), `cards` : relève du ballon par les cartes ; chacun de 0 à 1.
 */
export function setJourneyWeights(space: number, end: number, cards: number) {
  const rest = 1 - space;
  journeyRuntime.galaxy = space;
  journeyRuntime.labo = rest * (1 - end);
  journeyRuntime.balloon = rest * end * (1 - cards);
  journeyRuntime.cards = rest * end * cards;
}
