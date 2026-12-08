import { useThree } from '@react-three/fiber';
import { lazy, Suspense, useEffect, type ComponentType, type LazyExoticComponent } from 'react';
import { precompileScene } from '@/components/canvas/Controllers';
import { holdSceneReady } from '@/components/canvas/readiness';
import { useLab } from '@/store/useLab';
import { contactEvents } from './contactEvents';
import { useContactVariant } from './contactVariant';
import { ExitVeil } from './ExitVeil';
import { stageProgress } from './stageScroll';
import type { ContactVariantId, ContactVariantProps } from './variants/types';

// Partie 3D de la fin du parcours (dans le canvas unique) : voile du passage de la lumière, commun,
// puis la scène de la variante active seulement, chargée à la demande. Changer de variante démonte
// l'ancienne (ses effets libèrent géométries, matériaux et textures) avant de monter la nouvelle.

const SCENES: Partial<Record<ContactVariantId, LazyExoticComponent<ComponentType<ContactVariantProps>>>> = {
  eyes: lazy(() => import('./variants/eyes/Universe')),
  balloon: lazy(() => import('./variants/balloon/BalloonScene')),
  cards: lazy(() => import('./variants/cards/CardsScene')),
};

const revealForm = () => useContactVariant.getState().revealForm();

/** Premier chargement : la précompilation (SceneReady) attend la scène de la variante. */
let releaseFirstScene: (() => void) | null = null;
let firstSceneMounted = false;

/** Monté avec la scène (dans son Suspense) : lève l'attente, ou précompile la nouvelle variante. */
function SceneMounted() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    firstSceneMounted = true;
    if (releaseFirstScene) {
      releaseFirstScene();
      releaseFirstScene = null;
      return;
    }
    if (!useLab.getState().ready) return;
    // Changement de variante : ses shaders compilent maintenant, pas à son apparition. Une image plus
    // tard : en développement, StrictMode démonte puis remonte la scène (matériaux libérés) et
    // compileAsync interrogerait des programmes supprimés.
    const frame = requestAnimationFrame(() => void precompileScene(gl, scene, camera).catch(() => undefined));
    return () => cancelAnimationFrame(frame);
  }, [gl, scene, camera]);
  return null;
}

export function ContactStage() {
  const resolved = useContactVariant((s) => s.resolved);
  const variant = useContactVariant((s) => s.variant);
  const replayKey = useContactVariant((s) => s.replayKey);
  const reducedMotion = useLab((s) => s.reducedMotion);
  const Scene = resolved ? SCENES[variant] : undefined;

  useEffect(() => {
    if (!useLab.getState().ready && !releaseFirstScene && !firstSceneMounted) releaseFirstScene = holdSceneReady(8000);
  }, []);

  return (
    <>
      <ExitVeil />
      {Scene && (
        <Suspense key={variant} fallback={null}>
          <Scene
            progress={stageProgress}
            events={contactEvents}
            revealForm={revealForm}
            reducedMotion={reducedMotion}
            replayKey={replayKey}
          />
          <SceneMounted />
        </Suspense>
      )}
    </>
  );
}
