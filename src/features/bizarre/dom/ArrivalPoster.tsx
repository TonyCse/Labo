'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { WORD } from '../config';
import { clusterAnchors, heroLayout } from '../layout';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { arrivalSpec, paintArrival, type ArrivalPainted } from './arrivalPaint';

// Affiche de l'arrivée (2026-12-26, demandé : « le fond, la fiole et le mot BIZARRE ne sont pas directement
// affichés ») : sous le canvas, la trame du fond et BIZARRE tels que la scène les dessine au repos (t = 0),
// tracés en 2D par `paintArrival` (`arrivalPaint.ts`) : pendant l'analyse du HTML par le script en ligne
// posé juste après (BizarrePage : trame au premier rendu, mot dès que sa police est là), puis ici
// (redimensionnement, police arrivée après l'hydratation). Le canvas WebGL paraît par-dessus en fondu court
// (`--bz-arrive`) : seule la fiole (et le verre du bouton) s'y voit apparaître. Puis l'affiche est retirée.
// Le mot suit le défilement comme celui de la scène (`scroll.ts` lui écrit le même décalage). Sans WebGL,
// la trame reste (le mot est alors celui du repli CSS). Le script en ligne a déjà tracé les canvas : pas
// d'alerte d'hydratation pour leurs attributs (`suppressHydrationWarning`).

/** Fondu du canvas sur l'affiche (ms) : `--bz-arrive` de bizarre.css. */
const ARRIVE_MS = 350;

/** Dev : la composition recopiée par `paintArrival` doit rester celle de `heroLayout` / `clusterAnchors`. */
function checkPainted(painted: ArrivalPainted | null) {
  if (!painted) return;
  const { width, compose, layout, anchors, scale } = painted;
  const ref = heroLayout(width, compose);
  const refAnchors = clusterAnchors(ref, width, compose, scale);
  const values = (l: typeof layout, a: typeof anchors) => [l.baseline, l.wordLeft, l.wordWidth, l.capHeight, l.flask.x, l.flask.y, l.flask.radius, ...a.flatMap((p) => [p.x, p.y])];
  const mine = values(layout, anchors);
  const theirs = values(ref, refAnchors);
  if (layout.portrait !== ref.portrait || mine.some((v, i) => Math.abs(v - theirs[i]) > 1e-3)) {
    console.warn('ArrivalPoster : paintArrival ne suit plus heroLayout / clusterAnchors (layout.ts)', { mine, theirs });
  }
}

export function ArrivalPoster() {
  const root = useRef<HTMLDivElement>(null);

  // Déjà tracée par le script en ligne : complétée (mot) et retracée au redimensionnement tant qu'elle sert
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    let fontReady = false;
    let alive = true;
    const draw = () => {
      const painted = paintArrival(arrivalSpec(useBizarreTuning.getState()), el, fontReady);
      if (process.env.NODE_ENV !== 'production') checkPainted(painted);
    };
    draw();
    document.fonts
      .load(`${WORD.weight} 100px ${WORD.family}`, WORD.text)
      .catch(() => [])
      .then(() => {
        if (!alive) return;
        fontReady = true;
        draw();
      });
    window.addEventListener('resize', draw);
    // Mode sombre basculé pendant qu'elle sert (avant l'arrivée, ou sans WebGL : la trame reste) : retracée
    const themed = new MutationObserver(draw);
    themed.observe(document.documentElement, { attributeFilter: ['data-bz-dark'] });
    return () => {
      alive = false;
      themed.disconnect();
      window.removeEventListener('resize', draw);
    };
  }, []);

  // Canvas paru (fondu passé) : retirée, ses images libérées
  useEffect(() => {
    let timer = 0;
    const retire = () => {
      timer = window.setTimeout(() => {
        const el = root.current;
        if (!el) return;
        el.hidden = true;
        for (const canvas of el.querySelectorAll('canvas')) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }, ARRIVE_MS + 150);
    };
    if (useBizarre.getState().ready) retire();
    const unsubscribe = useBizarre.subscribe((s, previous) => {
      if (s.ready && !previous.ready) retire();
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, []);

  return (
    <div ref={root} className="bz-poster" aria-hidden="true" suppressHydrationWarning>
      <canvas className="bz-poster__dots" suppressHydrationWarning />
      <div className="bz-poster__word" suppressHydrationWarning>
        <canvas suppressHydrationWarning />
      </div>
      {/* Hauteur de la composition (100svh, comme .bz-page) */}
      <div className="bz-poster__svh" />
    </div>
  );
}
