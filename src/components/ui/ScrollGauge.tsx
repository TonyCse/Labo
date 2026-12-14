'use client';

import { useEffect, useRef } from 'react';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';

/**
 * Jauge A (étape E) : un filet de 1 px au bord droit, une graduation fine tous les 10 %, un point de la
 * couleur du liquide qui descend avec la page. Ni cadre ni texte ; elle paraît pendant le défilement et
 * s'estompe ensuite. En option B (`gauge.mode`), la progression passe par la fiole et ce filet disparaît.
 */
export function ScrollGauge() {
  const mode = useTuning((s) => s.gauge.mode);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = root.current;
    if (mode !== 'A' || !el) return;
    let hide = 0;
    const update = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(Math.max(window.scrollY / max, 0), 1) : 0;
      el.style.setProperty('--progress', progress.toFixed(4));
    };
    const onScroll = () => {
      update();
      el.dataset.on = 'true';
      window.clearTimeout(hide);
      hide = window.setTimeout(() => (el.dataset.on = 'false'), useTuning.getState().gauge.linger * 1000);
    };
    const paint = (color: string) => el.style.setProperty('--gauge-dot', color);
    update();
    paint(useLab.getState().targetColor);
    const offColor = useLab.subscribe((s) => s.targetColor, paint);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.clearTimeout(hide);
      offColor();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', update);
    };
  }, [mode]);

  if (mode !== 'A') return null;
  return (
    <div ref={root} className="scroll-gauge" data-on="false" aria-hidden="true">
      <span className="scroll-gauge__done" />
      {Array.from({ length: 11 }, (_, index) => (
        <span key={index} className="scroll-gauge__tick" data-major={index % 5 === 0} style={{ top: `${index * 10}%` }} />
      ))}
      <span className="scroll-gauge__dot" />
    </div>
  );
}
