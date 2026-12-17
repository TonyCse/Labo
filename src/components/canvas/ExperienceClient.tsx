'use client';

import dynamic from 'next/dynamic';
import { lazy, Suspense, useEffect, useSyncExternalStore } from 'react';
import { detectQualityTier, prefersReducedMotion, supportsWebGL2 } from '@/lib/quality';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';

// three, R3F et la scène ne sont chargés que côté client, dans un chunk séparé.
const Experience = dynamic(() => import('./Experience'), { ssr: false });
const DebugPanel = lazy(() => import('@/components/ui/DebugPanel'));

const noopSubscribe = () => () => {};
let webglSupport: boolean | null = null;
/** Résultat mis en cache : le test crée un contexte WebGL. */
const getWebGLSupport = () => (webglSupport ??= supportsWebGL2());

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';
const subscribeReducedMotion = (callback: () => void) => {
  const media = window.matchMedia(reducedMotionQuery);
  media.addEventListener('change', callback);
  return () => media.removeEventListener('change', callback);
};

/** Fiole statique quand WebGL est indisponible : le contenu DOM reste complet. */
/** Sans WebGL : capture de la fiole selon le thème, bords fondus par masques linéaires. */
function StaticFallback() {
  const image = 'lab-fallback h-[62svh] w-auto object-contain';
  return (
    <div className="pointer-events-none fixed inset-0 -z-10 flex items-center justify-center" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/flask-fallback-light.webp" alt="" width={720} height={900} className={`${image} dark:hidden`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/images/flask-fallback-dark.webp" alt="" width={720} height={900} className={`${image} hidden dark:block`} />
    </div>
  );
}

export function ExperienceClient() {
  const webgl = useSyncExternalStore(noopSubscribe, getWebGLSupport, () => null);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
  const debug = useLab((s) => s.debug);
  // Scène prête (modèle chargé, shaders compilés) : le canvas paraît en fondu, la fiole entre en scène
  const ready = useLab((s) => s.ready);

  // Réglages d'environnement poussés dans le store (lus en transient dans le canvas)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    useLab.setState({ debug: params.has('debug'), quality: detectQualityTier() });
    // Développement : store accessible depuis la console et les tests de capture
    if (process.env.NODE_ENV !== 'production') {
      const dev = window as Window & { __lab?: typeof useLab; __tuning?: typeof useTuning };
      dev.__lab = useLab;
      dev.__tuning = useTuning;
    }
  }, []);

  useEffect(() => {
    useLab.setState({ reducedMotion });
  }, [reducedMotion]);

  useEffect(() => {
    if (webgl === null) return;
    useLab.setState({ webgl });
    // Sans WebGL : rien à attendre
    if (webgl === false) useLab.setState({ ready: true, introDone: true });
  }, [webgl]);

  return (
    <>
      {webgl === false ? (
        <StaticFallback />
      ) : (
        <div
          className="pointer-events-none fixed inset-0 -z-10 transition-opacity duration-700 ease-out"
          style={{ opacity: ready ? 1 : 0 }}
          aria-hidden="true"
        >
          {webgl && <Experience />}
        </div>
      )}
      {debug && (
        <Suspense fallback={null}>
          <DebugPanel />
        </Suspense>
      )}
    </>
  );
}
