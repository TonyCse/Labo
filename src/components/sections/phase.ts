import { scrollRuntime } from '@/lib/scroll';
import { useLab, type Phase } from '@/store/useLab';

/** La recette (puis le tunnel) prend la main quand sa section couvre la moitié de l'écran. */
export const RECIPE_PHASE_AT = 0.5;
export const TUNNEL_PHASE_AT = 0.5;

/**
 * Scène courante déduite des progressions de défilement. Chaque section écrit sa progression
 * puis appelle cette fonction : une seule règle, quel que soit l'ordre des ScrollTrigger.
 */
export function syncPhase() {
  const { manifesto, recipe, tunnel } = scrollRuntime;
  const phase: Phase =
    tunnel > TUNNEL_PHASE_AT
      ? 'tunnel'
      : recipe > RECIPE_PHASE_AT
        ? 'recipe'
        : manifesto > -0.4
          ? 'manifesto'
          : 'hero';
  useLab.getState().setPhase(phase);
}
