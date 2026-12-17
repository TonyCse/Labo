'use client';

import { useEffect, useRef } from 'react';
import { beginScrub, endScrub, scrubTo } from '@/components/sections/steps';
import { useCursor } from '@/store/useCursor';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);

/**
 * Jauge A (étape E) : un filet de 1 px au bord droit, une graduation fine tous les 10 %, un point de la
 * couleur du liquide qui descend avec la page. Ni cadre ni texte ; elle paraît pendant le défilement et
 * s'estompe ensuite. Le point se saisit (zone de prise invisible le long du filet, curseur « Glisser ») :
 * la page le suit sans cran, puis se pose sur le cran le plus proche au relâchement (`beginScrub`).
 * En option B (`gauge.mode`), la progression passe par la fiole et ce filet disparaît.
 */
export function ScrollGauge() {
  const mode = useTuning((s) => s.gauge.mode);
  const root = useRef<HTMLDivElement>(null);
  const grip = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = root.current;
    const handle = grip.current;
    if (mode !== 'A' || !el || !handle) return;
    const html = document.documentElement;
    let hide = 0;
    let dragging = -1;
    let hovering = false;
    const maxScroll = () => Math.max(html.scrollHeight - window.innerHeight, 0);
    const setProgress = (progress: number) => el.style.setProperty('--progress', progress.toFixed(4));
    // Pendant le glisser, le point suit le pointeur (la page le rejoint en douceur)
    const update = () => {
      if (dragging >= 0) return;
      const max = maxScroll();
      setProgress(max > 0 ? clamp01(window.scrollY / max) : 0);
    };
    const show = () => {
      el.dataset.on = 'true';
      window.clearTimeout(hide);
      if (dragging >= 0 || hovering) return;
      hide = window.setTimeout(() => (el.dataset.on = 'false'), useTuning.getState().gauge.linger * 1000);
    };
    const onScroll = () => {
      update();
      show();
    };

    const follow = (clientY: number) => {
      const rect = el.getBoundingClientRect();
      const progress = clamp01((clientY - rect.top) / Math.max(rect.height, 1));
      setProgress(progress);
      scrubTo(progress * maxScroll());
    };
    const onDown = (event: PointerEvent) => {
      if (dragging >= 0 || (event.pointerType === 'mouse' && event.button !== 0)) return;
      event.preventDefault();
      dragging = event.pointerId;
      handle.setPointerCapture(event.pointerId);
      el.dataset.drag = 'true';
      html.dataset.grabbing = 'true';
      useCursor.getState().setGrip('gauge');
      beginScrub();
      follow(event.clientY);
      show();
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerId === dragging) follow(event.clientY);
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== dragging) return;
      dragging = -1;
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      delete el.dataset.drag;
      delete html.dataset.grabbing;
      if (useCursor.getState().grip === 'gauge') useCursor.getState().setGrip(null);
      endScrub();
      show();
    };
    const onEnter = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      hovering = true;
      el.dataset.hover = 'true';
      show();
    };
    const onLeave = () => {
      hovering = false;
      delete el.dataset.hover;
      show();
    };

    const paint = (color: string) => el.style.setProperty('--gauge-dot', color);
    update();
    paint(useLab.getState().targetColor);
    const offColor = useLab.subscribe((s) => s.targetColor, paint);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', update);
    handle.addEventListener('pointerdown', onDown);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    handle.addEventListener('pointerenter', onEnter);
    handle.addEventListener('pointerleave', onLeave);
    return () => {
      window.clearTimeout(hide);
      offColor();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', update);
      handle.removeEventListener('pointerdown', onDown);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      handle.removeEventListener('pointerenter', onEnter);
      handle.removeEventListener('pointerleave', onLeave);
      if (dragging >= 0) {
        delete html.dataset.grabbing;
        if (useCursor.getState().grip === 'gauge') useCursor.getState().setGrip(null);
        endScrub();
      }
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
      {/* Zone de prise : tout le filet (le point y saute puis suit le pointeur) ; ignorée par les scènes */}
      <span ref={grip} className="scroll-gauge__grip" data-cursor="glisser" data-ui />
    </div>
  );
}
