'use client';

import 'lenis/dist/lenis.css';
import { useEffect } from 'react';
import { initSteps } from '@/components/sections/steps';
import { initSmoothScroll } from '@/lib/scroll';

/**
 * Monte Lenis une fois pour toute la page, puis le défilement cranté (un geste = une scène).
 * `?free` dans l'URL : défilement libre, les liens d'ancre restent à Lenis.
 */
export function SmoothScroll() {
  useEffect(() => {
    const free = new URLSearchParams(window.location.search).has('free');
    const stopScroll = initSmoothScroll({ anchors: free });
    const stopSteps = free ? () => {} : initSteps();
    return () => {
      stopSteps();
      stopScroll();
    };
  }, []);
  return null;
}
