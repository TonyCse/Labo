import { spaceAmount, UNIVERSE_PHASE_AT } from '@/components/universe/universeTimeline';
import { scrollRuntime } from '@/lib/scroll';
import { useLab, type Phase } from '@/store/useLab';

/** La recette (puis le tunnel) prend la main quand sa section couvre la moitié de l'écran. */
export const RECIPE_PHASE_AT = 0.5;
export const TUNNEL_PHASE_AT = 0.5;

/**
 * Scène courante déduite des progressions de défilement. Chaque section écrit sa progression
 * puis appelle cette fonction : une seule règle, quel que soit l'ordre des ScrollTrigger.
 * Pose aussi sur <html> la scène (`data-scene`) et l'espace (`data-space` : jetons sombres).
 */
export function syncPhase() {
  const { manifesto, recipe, tunnel, universe } = scrollRuntime;
  const phase: Phase =
    universe > UNIVERSE_PHASE_AT
      ? 'universe'
      : tunnel > TUNNEL_PHASE_AT
        ? 'tunnel'
        : recipe > RECIPE_PHASE_AT
          ? 'recipe'
          : manifesto > -0.4
            ? 'manifesto'
            : 'hero';
  useLab.getState().setPhase(phase);
  const html = document.documentElement;
  // Espace du tunnel : toujours nocturne, quel que soit le thème choisi, jusqu'au passage de la lumière
  html.toggleAttribute('data-space', spaceAmount(tunnel, universe) > 0.45);
  if (html.dataset.scene !== phase) html.dataset.scene = phase;
}
