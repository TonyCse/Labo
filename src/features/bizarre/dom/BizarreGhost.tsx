'use client';

import { useEffect, useRef } from 'react';
import { CursorIcons } from '@/components/ui/CursorIcons';
import { flaskRuntime } from '../flask/flaskRuntime';
import { useBizarre } from '../store';

/**
 * Toucher : pas de curseur. Comme sur l'accueil (ui/CursorGhost), une pastille fantôme « Secouer »
 * (icône, appui qui pulse) paraît une fois près de la fiole, peu après l'arrivée de la scène, puis
 * s'efface. Ni en mouvement réduit (règle de l'accueil), ni au gel (captures).
 */

/** Délai après l'arrivée de la scène, durée d'affichage (ms). */
const DELAY = 900;
const HOLD = 2800;

export function BizarreGhost() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (!el || !window.matchMedia('(pointer: coarse)').matches) return;
    let show = 0;
    let hide = 0;
    let shown = false;
    const check = (s: { ready: boolean }) => {
      if (shown || !s.ready) return;
      shown = true;
      show = window.setTimeout(() => {
        const { reducedMotion, freeze, focus } = useBizarre.getState();
        if (reducedMotion || freeze || flaskRuntime.radius <= 0 || (focus && !focus.includes('fiole'))) return;
        // (x, y) : centre de la pastille, sur le ballon à droite, borné à l'écran
        const half = Math.max(el.offsetWidth, 140) / 2 + 12;
        const x = Math.min(Math.max(flaskRuntime.x + flaskRuntime.radius * 0.45, half), window.innerWidth - half);
        const y = flaskRuntime.y + flaskRuntime.radius * 0.15;
        el.style.translate = `calc(${x.toFixed(1)}px - 50%) ${(y - 22).toFixed(1)}px`;
        el.dataset.on = 'true';
        hide = window.setTimeout(() => (el.dataset.on = 'false'), HOLD);
      }, DELAY);
    };
    const off = useBizarre.subscribe(check);
    check(useBizarre.getState());
    return () => {
      off();
      window.clearTimeout(show);
      window.clearTimeout(hide);
    };
  }, []);

  return (
    <div ref={root} className="bz-ghost" data-on="false" data-shape="secouer" aria-hidden="true">
      <span className="bz-ghost__pill">
        <CursorIcons />
        <span className="bz-ghost__verb">Secouer</span>
      </span>
      <span className="bz-ghost__tap" />
    </div>
  );
}
