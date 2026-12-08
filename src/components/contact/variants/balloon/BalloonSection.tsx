'use client';

import gsap from 'gsap';
import { useEffect, useRef, type CSSProperties } from 'react';
import { stageProgress, useStageScroll } from '@/components/contact/stageScroll';
import { trackSheen } from '@/components/ui/GlassButton';
import { revealFactor } from '@/components/universe/universeTimeline';
import { RECIPE_INGREDIENTS } from '@/config/experience';
import { formulaName } from '@/lib/oklch';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import type { ContactVariantProps } from '../types';
import { BALLOON_STAGE_VH } from './balloon.config';
import { announcePop, balloonColor, balloonRuntime, resetBalloonState, useBalloon } from './balloonState';
import { Splats } from './Splats';

// Variante « ballon » (partie DOM) : au bout du tunnel, c'est rose. Le canvas gonfle le ballon au
// défilement et le fait éclater contre la punaise ; le DOM porte le message, la note manuscrite qui
// montre le geste, les taches de l'explosion (sous le formulaire) et l'étiquette « Merci ! ».

const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export default function BalloonSection({ events, revealForm, reducedMotion, replayKey }: ContactVariantProps) {
  const section = useRef<HTMLElement>(null);
  const texts = useRef<HTMLDivElement>(null);
  const pressure = useRef<HTMLSpanElement>(null);
  const shown = useRef<boolean | null>(null);
  const note = useRef<HTMLDivElement>(null);
  const noteArrows = useRef<SVGSVGElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const recipe = useLab((s) => s.recipe);
  const recipeColor = useLab((s) => s.recipeColor);
  const webgl = useLab((s) => s.webgl);
  const popped = useBalloon((s) => s.popped);
  const code = recipe.map((item) => RECIPE_INGREDIENTS.findIndex((i) => i.id === item.id) + 1).join('');

  const color = balloonColor(recipeColor);

  useStageScroll(section, BALLOON_STAGE_VH, (universe) => {
    const element = section.current;
    if (!element) return;
    const p = stageProgress.current;
    const next = universe > 0.9;
    if (next !== shown.current) {
      shown.current = next;
      element.dataset.shown = String(next);
    }
    // Le message s'efface pendant que le ballon gonfle (écriture directe, sans transition CSS)
    if (texts.current) {
      const fade = smooth(p, 0.12, 0.32);
      texts.current.style.opacity = (1 - fade).toFixed(3);
      texts.current.style.translate = `0 ${(-fade * 1.5).toFixed(3)}rem`;
    }
    const tuning = useTuning.getState().balloon;
    if (pressure.current) {
      const bar = 1 + 1.6 * Math.min(p / tuning.popAt, 1);
      pressure.current.textContent = bar.toFixed(1).replace('.', ',');
    }
    // Sans WebGL : le DOM décide seul de l'explosion
    if (useLab.getState().webgl !== false) return;
    if (universe < 0.3) {
      if (useBalloon.getState().popped) resetBalloonState();
      return;
    }
    if (p >= tuning.popAt && !useBalloon.getState().popped) {
      announcePop({
        x: window.innerWidth / 2,
        y: window.innerHeight * 0.46,
        r: Math.min(window.innerWidth, window.innerHeight) * 0.3,
        instant: reducedMotion,
      });
      window.setTimeout(revealForm, reducedMotion ? 0 : 600);
    }
  });

  // « Rejouer » : le message réapparaît avec le ballon dégonflé
  useEffect(() => {
    const element = section.current;
    if (!element || replayKey === 0 || shown.current !== true) return;
    if (useLab.getState().webgl === false) resetBalloonState();
    element.dataset.shown = 'false';
    const timer = window.setTimeout(() => (element.dataset.shown = 'true'), 450);
    return () => window.clearTimeout(timer);
  }, [replayKey]);

  // Hook de dev (comme window.__lab) : positions écran du ballon, de sa ficelle et de la punaise
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const w = window as unknown as { __balloon?: typeof balloonRuntime };
    w.__balloon = balloonRuntime;
    return () => {
      delete w.__balloon;
    };
  }, []);

  // Note manuscrite collée au ballon et étiquette « Merci ! » au bout de la ficelle du petit ballon
  useEffect(() => {
    const noteEl = note.current;
    const arrows = noteArrows.current;
    const tagEl = tag.current;
    if (!noteEl || !arrows || !tagEl) return;
    const toBalloon = arrows.querySelector<SVGPathElement>('.balloon-note__arrow');
    const toPin = arrows.querySelector<SVGPathElement>('.balloon-note__dash');
    let on: boolean | null = null;
    let tagOn: boolean | null = null;
    const tick = () => {
      const a = balloonRuntime.anchor;
      const p = stageProgress.current;
      const ready = a.visible && revealFactor(scrollRuntime.universe) >= 1 && scrollRuntime.universe > 0.9;
      // Mouvement réduit : le ballon arrive gonflé, il n'y a pas de geste à montrer
      const next = ready && p < 0.14 && !useLab.getState().reducedMotion;
      if (next !== on) {
        on = next;
        noteEl.dataset.on = String(next);
        arrows.dataset.on = String(next);
      }
      if (ready) {
        const width = window.innerWidth;
        const narrow = width < 640;
        const r = Math.max(a.r, 24);
        const box = noteEl.getBoundingClientRect();
        // Grand écran : en haut à droite du ballon ; petit écran : au-dessus, à gauche
        const x = narrow ? Math.max(16, a.x - box.width * 0.75) : a.x + r + 36;
        const y = narrow ? a.y - r - box.height - 46 : a.y - r - box.height * 0.35;
        noteEl.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
        const fade = 1 - smooth(p, 0.05, 0.13);
        noteEl.style.opacity = fade.toFixed(3);
        arrows.style.opacity = fade.toFixed(3);
        // Flèche vers le ballon (sous la première ligne), tirets vers la pointe de la punaise
        const fromX = narrow ? x + box.width * 0.5 : x - 6;
        const fromY = narrow ? y + box.height + 6 : y + box.height * 0.32;
        const toX = narrow ? a.x - r * 0.25 : a.x + r * 0.78;
        const toY = narrow ? a.y - r - 8 : a.y - r * 0.5;
        const bend = narrow ? -28 : 34;
        toBalloon?.setAttribute(
          'd',
          `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} Q ${((fromX + toX) / 2 - bend).toFixed(1)} ${((fromY + toY) / 2 - bend * 0.4).toFixed(1)} ${toX.toFixed(1)} ${toY.toFixed(1)}`,
        );
        const pin = balloonRuntime.pin;
        const startX = narrow ? x + box.width - 8 : x + box.width * 0.4;
        const startY = y - 8;
        const endX = pin.x + (narrow ? 10 : 18);
        const endY = pin.y + 14;
        toPin?.setAttribute(
          'd',
          `M ${startX.toFixed(1)} ${startY.toFixed(1)} Q ${(Math.max(startX, endX) + 40).toFixed(1)} ${(endY + (startY - endY) * 0.25).toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)}`,
        );
      }
      const t = balloonRuntime.tag;
      if (t.visible !== tagOn) {
        tagOn = t.visible;
        tagEl.dataset.on = String(t.visible);
      }
      if (t.visible) {
        tagEl.style.translate = `${t.x.toFixed(1)}px ${t.y.toFixed(1)}px`;
        tagEl.style.rotate = `${t.angle.toFixed(3)}rad`;
      }
    };
    gsap.ticker.add(tick);
    return () => gsap.ticker.remove(tick);
  }, []);

  return (
    <section
      id="univers"
      ref={section}
      aria-labelledby="univers-title"
      data-shown="false"
      data-free="true"
      data-popped={popped}
      className="universe balloon-stage relative"
      style={
        {
          height: `${BALLOON_STAGE_VH}vh`,
          '--formula': recipeColor ?? 'var(--color-neon-cyan)',
          '--balloon': color,
        } as CSSProperties
      }
    >
      <div className="sticky top-0 h-svh min-h-[560px] overflow-hidden">
        {webgl === false && !popped && <BalloonFallback />}

        <div
          ref={texts}
          className="stage-texts pointer-events-none absolute inset-x-0 bottom-0 mx-auto flex max-w-[1440px] flex-col gap-5 px-5 pb-7 sm:px-8 sm:pb-9 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="universe-intro max-w-[34rem]">
            <p className="micro mb-3 sm:mb-4">Exp. 004 — Le ballon</p>
            <h2
              id="univers-title"
              tabIndex={-1}
              className="font-display text-[clamp(1.6rem,3.9vw,3.3rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-balance"
            >
              Au bout du tunnel, c’est rose.
            </h2>
            <p className="mt-4 hidden max-w-[28rem] text-[0.98rem] leading-relaxed text-[var(--fg-muted)] sm:block sm:text-[1.05rem]">
              Votre formule est sous pression. Faites défiler pour gonfler le ballon jusqu’à la punaise, ou
              cliquez dessus pour l’aider.
            </p>
            <a
              href="#contact"
              className="glass glass--pill glass-button universe-cta balloon-cta pointer-events-auto mt-5 sm:mt-6"
              data-ui
              onPointerMove={trackSheen}
            >
              Nous contacter
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path
                  d="M6 2v8M2.5 6.5 6 10l3.5-3.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
          </div>

          <div className="universe-status hidden flex-col items-start gap-2 sm:flex lg:items-end" aria-hidden="true">
            {recipeColor && (
              <p className="micro flex items-center gap-2.5">
                <span className="formula-swatch" />
                <span>
                  Formule n° {code} — <span className="text-[var(--fg)]">{formulaName(recipeColor)}</span>
                </span>
              </p>
            )}
            <p className="micro">
              Pression <span ref={pressure} className="text-[var(--fg)]">1,0</span> bar
            </p>
          </div>
        </div>
      </div>

      {/* Hors du conteneur épinglé : posés sur l'écran, au-dessus du canvas */}
      <Splats events={events} reducedMotion={reducedMotion} />
      <div ref={note} className="balloon-note" data-on="false" aria-hidden="true">
        <p>gonflez-le en défilant</p>
        <p className="balloon-note__then">… jusqu’à la punaise !</p>
      </div>
      <svg ref={noteArrows} className="balloon-note-arrows" data-on="false" aria-hidden="true">
        <defs>
          <marker id="balloon-note-head" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
            <path d="M1 1.5 7.5 5 1 8.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
          <marker id="balloon-note-head-pink" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse">
            <path d="M1 1.5 7.5 5 1 8.5" fill="none" stroke="var(--balloon)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>
        <path className="balloon-note__arrow" markerEnd="url(#balloon-note-head)" />
        <path className="balloon-note__dash" markerEnd="url(#balloon-note-head-pink)" />
      </svg>
      <div ref={tag} className="balloon-tag" data-on="false" aria-hidden="true">
        <span>Merci !</span>
      </div>

      {webgl === false && popped && <div className="balloon-fallback-backdrop" aria-hidden="true" />}
    </section>
  );
}

/** Sans WebGL : punaise et ballon dessinés, fixes (l'explosion reste en DOM). */
function BalloonFallback() {
  return (
    <svg className="balloon-fallback" viewBox="0 0 200 320" aria-hidden="true">
      <path d="M100 6c-12 0-18 6-18 12s8 9 18 9 18-3 18-9-6-12-18-12Z" fill="#1b2a55" />
      <path d="M100 27v26" stroke="#a7aebb" strokeWidth="2.2" strokeLinecap="round" />
      <path
        d="M100 92c-40 0-62 34-62 72 0 46 34 80 62 86 28-6 62-40 62-86 0-38-22-72-62-72Z"
        fill="var(--balloon)"
      />
      <path d="M93 250h14l-7 10Z" fill="var(--balloon)" />
      <ellipse cx="74" cy="128" rx="14" ry="7" fill="#fff" opacity="0.75" transform="rotate(-38 74 128)" />
      <path d="M100 260c-6 14 8 20 0 34s6 18 2 24" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}
