'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useRef, type RefObject } from 'react';
import { syncPhase } from '@/components/sections/phase';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useContactVariant } from './contactVariant';

// Défilement de la scène d'une variante (section `#univers`, épinglée par `position: sticky`).
// `scrollRuntime.universe` : en écrans, 0 = la section entre par le bas, 1 = son haut atteint le haut
// de l'écran (cran « univers »). Sortie du tunnel et voile se lisent sur cette progression
// (universeTimeline) ; `stageProgress` suit l'épinglage : 0 au cran, 1 quand la scène se libère.

export const stageProgress = { current: 0 };

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

/**
 * ScrollTrigger de la scène : écrit les progressions puis appelle `onUpdate(universe)`.
 * Tué au démontage (changement de variante) ; la progression revient au repos.
 */
export function useStageScroll(
  ref: RefObject<HTMLElement | null>,
  stageVh: number,
  onUpdate?: (universe: number) => void,
) {
  const callback = useRef(onUpdate);
  useEffect(() => {
    callback.current = onUpdate;
  });

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    registerScrollPlugins();
    const pinned = Math.max(stageVh / 100 - 1, 0.01);
    const update = (self: ScrollTrigger) => {
      const universe = (self.scroll() - self.start) / window.innerHeight;
      scrollRuntime.universe = universe;
      stageProgress.current = clamp01((universe - 1) / pinned);
      syncPhase();
      // Retour dans le tunnel : la scène se réinitialise, le formulaire révélé se cache
      if (universe < 0.3 && useContactVariant.getState().formRevealed) useContactVariant.getState().hideForm();
      callback.current?.(universe);
    };
    const trigger = ScrollTrigger.create({
      trigger: element,
      start: 'top bottom',
      end: 'bottom top',
      onUpdate: update,
      onRefresh: update,
    });
    return () => {
      trigger.kill();
      scrollRuntime.universe = -1;
      stageProgress.current = 0;
    };
  }, [ref, stageVh]);
}
