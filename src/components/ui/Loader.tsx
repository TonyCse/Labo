'use client';

import { useEffect, useRef, useState } from 'react';
import { useLab } from '@/store/useLab';

/** Délai max avant de laisser la page lisible même si la scène tarde. */
const SAFETY_TIMEOUT = 12000;

/**
 * « Préparation de la formule… 42 % » : progression réelle (relayée par le canvas),
 * lissée en rAF et écrite directement dans le DOM. Disparaît en fondu quand la scène est prête.
 */
export function Loader() {
  const ready = useLab((s) => s.ready);
  const [timedOut, setTimedOut] = useState(false);
  const [gone, setGone] = useState(false);
  const percent = useRef<HTMLSpanElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const done = ready || timedOut;

  useEffect(() => {
    const timer = window.setTimeout(() => setTimedOut(true), SAFETY_TIMEOUT);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let shown = 0;
    let frame = 0;
    const tick = () => {
      const { loadProgress, ready: isReady } = useLab.getState();
      // La compilation des shaders suit le téléchargement : on plafonne à 96 % avant « prêt »
      const target = isReady ? 100 : Math.min(loadProgress, 96);
      shown += (target - shown) * 0.08;
      if (target - shown < 0.4) shown = target;
      const value = Math.floor(shown);
      if (percent.current) percent.current.textContent = String(value);
      if (bar.current) bar.current.style.transform = `scaleX(${shown / 100})`;
      if (!(isReady && value >= 100)) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setGone(true), 1400);
    return () => window.clearTimeout(timer);
  }, [done]);

  if (gone) return null;
  return (
    <div
      className={`lab-loader fixed inset-0 z-[90] flex items-center justify-center bg-[var(--bg)] transition-opacity duration-1000 ease-[var(--ease-glass)] ${
        done ? 'pointer-events-none opacity-0 delay-300' : 'opacity-100'
      }`}
      role="status"
      aria-live="polite"
      aria-busy={!done}
    >
      <div className="flex w-[min(78vw,320px)] flex-col gap-4">
        <p className="micro flex items-baseline justify-between">
          <span>Préparation de la formule…</span>
          <span className="font-display text-[1.6rem] font-semibold normal-case tracking-[-0.04em] text-[var(--fg)]">
            <span ref={percent}>0</span>
            <span className="ml-0.5 text-base">%</span>
          </span>
        </p>
        {/* Éprouvette graduée qui se remplit */}
        <span className="relative block h-[3px] overflow-hidden rounded-full bg-[var(--fg-faint)]" aria-hidden="true">
          <span
            ref={bar}
            className="absolute inset-0 origin-left rounded-full bg-[linear-gradient(90deg,#FFD21F,#FF2E9A)] dark:bg-[linear-gradient(90deg,#00F0FF,#FF2BD6)]"
            style={{ transform: 'scaleX(0)' }}
          />
        </span>
        <span className="micro flex justify-between" aria-hidden="true">
          <span>0</span>
          <span>25</span>
          <span>50</span>
          <span>75</span>
          <span>100 ml</span>
        </span>
      </div>
    </div>
  );
}
