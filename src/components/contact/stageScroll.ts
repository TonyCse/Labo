'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useRef, type RefObject } from 'react';
import { syncPhase } from '@/components/sections/phase';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useContactForm } from './formReveal';

// Défilement des scènes de la fin du parcours, épinglées par `position: sticky` : le ballon
// (`#univers`, juste après le tunnel) puis les cartes (`#cartes`).
// Arrivée en écrans (`scrollRuntime.universe` pour le ballon, `scrollRuntime.cards` pour les cartes) :
// 0 = la section entre par le bas, 1 = son haut atteint le haut de l'écran (cran de la scène).
// Sortie du tunnel et voile se lisent sur l'arrivée du ballon (universeTimeline) ; `stageProgress`
// suit l'épinglage : 0 au cran, 1 quand la scène se libère.

export type StageId = 'balloon' | 'cards';

export const stageProgress: Record<StageId, { current: number }> = {
  balloon: { current: 0 },
  cards: { current: 0 },
};

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

function writeArrival(stage: StageId, value: number) {
  if (stage === 'balloon') scrollRuntime.universe = value;
  else scrollRuntime.cards = value;
}

/**
 * ScrollTrigger d'une scène : écrit ses progressions puis appelle `onUpdate(arrivée)`.
 * Tué au démontage ; la progression revient au repos.
 */
export function useStageScroll(
  ref: RefObject<HTMLElement | null>,
  stageVh: number,
  stage: StageId,
  onUpdate?: (arrival: number) => void,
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
    const progress = stageProgress[stage];
    const update = (self: ScrollTrigger) => {
      const arrival = (self.scroll() - self.start) / window.innerHeight;
      writeArrival(stage, arrival);
      progress.current = clamp01((arrival - 1) / pinned);
      syncPhase();
      // Retour avant les cartes : le formulaire révélé se cache
      if (stage === 'cards' && arrival < 0.3 && useContactForm.getState().formRevealed) useContactForm.getState().hideForm();
      callback.current?.(arrival);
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
      writeArrival(stage, -1);
      progress.current = 0;
    };
  }, [ref, stageVh, stage]);
}
