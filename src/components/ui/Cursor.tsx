'use client';

import { useEffect, useRef } from 'react';
import { useLab } from '@/store/useLab';

/**
 * Curseur verre : point net + anneau dépoli qui suit avec inertie. Il grossit sur la fiole
 * (« Secouer ») et sur les éléments interactifs. Aucun état React : classes et transform directs.
 */
export function Cursor() {
  const root = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const dot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const el = root.current;
    const ringEl = ring.current;
    const dotEl = dot.current;
    if (!el || !ringEl || !dotEl) return;
    document.documentElement.dataset.cursor = 'on';

    const target = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const current = { ...target };
    let visible = false;
    let frame = 0;

    const onMove = (event: PointerEvent) => {
      target.x = event.clientX;
      target.y = event.clientY;
      if (!visible) {
        visible = true;
        current.x = target.x;
        current.y = target.y;
        el.classList.remove('is-hidden');
      }
      const element = event.target instanceof Element ? event.target : null;
      const interactive = element?.closest('a, button, [role="button"], label');
      el.classList.toggle('is-link', Boolean(interactive));
      // Champs de saisie : curseur texte natif, la bulle s'efface
      el.classList.toggle('is-text', Boolean(element?.closest('input:not([type="checkbox"]), textarea')));
    };
    const onLeave = () => {
      visible = false;
      el.classList.add('is-hidden');
    };
    const onDown = () => el.classList.add('is-down');
    const onUp = () => el.classList.remove('is-down');

    const tick = () => {
      const reduced = useLab.getState().reducedMotion;
      const k = reduced ? 1 : 0.2;
      current.x += (target.x - current.x) * k;
      current.y += (target.y - current.y) * k;
      ringEl.style.transform = `translate3d(${current.x}px, ${current.y}px, 0)`;
      dotEl.style.transform = `translate3d(${target.x}px, ${target.y}px, 0)`;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    const offHover = useLab.subscribe(
      (s) => s.hovered,
      (hovered) => el.classList.toggle('is-flask', hovered),
    );

    window.addEventListener('pointermove', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      offHover();
      window.removeEventListener('pointermove', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      delete document.documentElement.dataset.cursor;
    };
  }, []);

  return (
    <div ref={root} className="lab-cursor is-hidden" aria-hidden="true">
      <div ref={ring} className="lab-cursor__ring">
        <span className="lab-cursor__lens" />
        <span className="lab-cursor__label micro">
          <span className="lab-cursor__shake">Secouer</span>
          <span className="lab-cursor__pour">Verser</span>
          <span className="lab-cursor__wink">Clin d’œil</span>
          <span className="lab-cursor__inflate">Gonfler</span>
          <span className="lab-cursor__pull">Tirer</span>
          <span className="lab-cursor__flip">Retourner</span>
        </span>
      </div>
      <div ref={dot} className="lab-cursor__dot" />
    </div>
  );
}
