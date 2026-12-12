import { lazy, Suspense, useEffect } from 'react';
import { holdSceneReady } from '@/components/canvas/readiness';
import { useLab } from '@/store/useLab';
import { contactEvents } from './contactEvents';
import { revealForm } from './formReveal';
import { ExitVeil } from './ExitVeil';

// Partie 3D de la fin du parcours (dans le canvas unique) : voile du passage de la lumière, puis le
// ballon et les cartes, qui s'enchaînent. Chargées à part (code des scènes hors du bundle principal).

const BalloonScene = lazy(() => import('./variants/balloon/BalloonScene'));
const CardsScene = lazy(() => import('./variants/cards/CardsScene'));

/** Premier chargement : la précompilation (SceneReady) attend les deux scènes. */
let releaseFirstScene: (() => void) | null = null;
let firstSceneMounted = false;

/** Monté avec les scènes (dans leur Suspense) : lève l'attente de la précompilation. */
function ScenesMounted() {
  useEffect(() => {
    firstSceneMounted = true;
    releaseFirstScene?.();
    releaseFirstScene = null;
  }, []);
  return null;
}

export function ContactStage() {
  useEffect(() => {
    if (!useLab.getState().ready && !releaseFirstScene && !firstSceneMounted) releaseFirstScene = holdSceneReady(8000);
  }, []);

  return (
    <>
      <ExitVeil />
      <Suspense fallback={null}>
        <BalloonScene />
        <CardsScene events={contactEvents} revealForm={revealForm} />
        <ScenesMounted />
      </Suspense>
    </>
  );
}
