'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { detectQualityTier, prefersReducedMotion, supportsWebGL2 } from '@/lib/quality';
import { showColor } from './colors';
import { ControlPanel } from './debug/ControlPanel';
import { afterFirstPaint, preloadArrival } from './firstPaint';
import { BizarreCursor } from './dom/BizarreCursor';
import { BizarreGhost } from './dom/BizarreGhost';
import { Overlay } from './debug/Overlay';
import { parseParams } from './params';
import { attachScroll } from './scroll';
import { applyParams, displaySpec, useBizarre } from './store';
import { initialTheme } from './theme';
import { useBizarreTuning } from './tuning';

// Partie client de /bizarre : lit les paramètres de l'URL, branche le défilement (accueil, manifeste),
// monte le canvas (sans SSR), le curseur contextuel (fantôme au toucher), l'overlay et le panneau ?debug.
// Teinte montrée : le mélange de la formule, le coloris du mot du manifeste, sinon celui de l'accueil.

const loadCanvas = () => import('./canvas/BizarreCanvas');
const BizarreCanvas = dynamic(loadCanvas, { ssr: false });
// Panneau Leva des réglages : chargé seulement avec ?debug
const TuningPanel = dynamic(() => import('./debug/TuningPanel'), { ssr: false });

let webglSupport: boolean | null = null;
const getWebGLSupport = () => (webglSupport ??= supportsWebGL2());

export function BizarreClient() {
  // Code du canvas, modèle de la fiole et carte du verre demandés une fois la première image peinte
  // (`firstPaint.ts` : LCP de Lighthouse) ; sonde WebGL une image plus tard (2026-12-26) : créer un contexte
  // peut bloquer le fil principal (860 ms à froid), l'affiche de l'arrivée (fond, BIZARRE) attendait
  // derrière elle.
  const [webgl, setWebgl] = useState<boolean | null>(webglSupport);
  useEffect(() => {
    if (webglSupport !== null) return;
    let frame = 0;
    const cancel = afterFirstPaint(() => {
      preloadArrival();
      loadCanvas().catch(() => undefined);
      frame = requestAnimationFrame(() => setWebgl(getWebGLSupport()));
    });
    return () => {
      cancel();
      cancelAnimationFrame(frame);
    };
  }, []);
  const overlay = useBizarre((s) => s.overlay);
  const debug = useBizarre((s) => s.debug);

  useEffect(() => {
    useBizarre.setState({ reducedMotion: prefersReducedMotion(), quality: detectQualityTier(), theme: initialTheme() });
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
