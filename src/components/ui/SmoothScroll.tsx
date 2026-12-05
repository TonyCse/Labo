'use client';

import 'lenis/dist/lenis.css';
import { useEffect } from 'react';
import { initSmoothScroll } from '@/lib/scroll';

/** Monte Lenis une fois pour toute la page (les liens d'ancre défilent en douceur). */
export function SmoothScroll() {
  useEffect(() => initSmoothScroll(), []);
  return null;
}
