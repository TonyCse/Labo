'use client';

import dynamic from 'next/dynamic';
import { useEffect, useSyncExternalStore } from 'react';
import { detectQualityTier, prefersReducedMotion, supportsWebGL2 } from '@/lib/quality';
import { showColor } from './colors';
import { ControlPanel } from './debug/ControlPanel';
import { BizarreCursor } from './dom/BizarreCursor';
import { BizarreGhost } from './dom/BizarreGhost';
import { Overlay } from './debug/Overlay';
import { parseParams } from './params';
import { attachScroll } from './scroll';
import { applyParams, displaySpec, useBizarre } from './store';
import { useBizarreTuning } from './tuning';

// Partie client de /bizarre : lit les paramètres de l'URL, branche le défilement (accueil, manifeste),
// monte le canvas (sans SSR), le curseur contextuel (fantôme au toucher), l'overlay et le panneau ?debug.
// Teinte montrée : le mélange de la formule, le coloris du mot du manifeste, sinon celui de l'accueil.

const BizarreCanvas = dynamic(() => import('./canvas/BizarreCanvas'), { ssr: false });
// Panneau Leva des réglages : chargé seulement avec ?debug
const TuningPanel = dynamic(() => import('./debug/TuningPanel'), { ssr: false });

let webglSupport: boolean | null = null;
const getWebGLSupport = () => (webglSupport ??= supportsWebGL2());
const noopSubscribe = () => () => {};

export function BizarreClient() {
  const webgl = useSyncExternalStore(noopSubscribe, getWebGLSupport, () => null);
  const overlay = useBizarre((s) => s.overlay);
  const debug = useBizarre((s) => s.debug);

  useEffect(() => {
    useBizarre.setState({ reducedMotion: prefersReducedMotion(), quality: detectQualityTier() });
    applyParams(parseParams(window.location.search), { writeUrl: false });
    // Premier pas du défilement (position restaurée au rechargement) avant le premier coloris
    const detach = attachScroll();
    showColor(displaySpec(useBizarre.getState()), { instant: true });
    let shown = displaySpec(useBizarre.getState()).id;
    const unsubscribe = useBizarre.subscribe((s) => {
      const spec = displaySpec(s);
      if (spec.id === shown) return;
      shown = spec.id;
      showColor(spec, { instant: s.freeze || s.reducedMotion });
    });
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { __bizarre: useBizarre, __bizarreTuning: useBizarreTuning });
    return () => {
      unsubscribe();
      detach();
    };
  }, []);

  useEffect(() => {
    if (webgl !== null) document.documentElement.toggleAttribute('data-bz-nogl', !webgl);
  }, [webgl]);

  return (
    <>
      {webgl && <BizarreCanvas />}
      <BizarreCursor warm={webgl !== false} />
      {webgl && <BizarreGhost />}
      {overlay && <Overlay />}
      {debug && <ControlPanel />}
      {debug && <TuningPanel />}
    </>
  );
}
