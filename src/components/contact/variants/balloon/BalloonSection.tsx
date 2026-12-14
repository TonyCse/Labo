'use client';

import gsap from 'gsap';
import { useEffect, useRef, type CSSProperties } from 'react';
import { stageProgress, useStageScroll } from '@/components/contact/stageScroll';
import { trackSheen } from '@/components/ui/GlassButton';
import { revealFactor } from '@/components/universe/universeTimeline';
import { RECIPE_INGREDIENTS } from '@/config/experience';
import { formulaName } from '@/lib/oklch';
import { scrollRuntime } from '@/lib/scroll';
import { cursorRuntime, requestGhost } from '@/store/useCursor';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import type { StageProps } from '../types';
import { BALLOON_STAGE_VH } from './balloon.config';
import { announcePop, balloonColor, balloonRuntime, resetBalloonState, useBalloon } from './balloonState';

// Scène du ballon (partie DOM), juste après le tunnel : au bout du tunnel, c'est rose. Le canvas
// gonfle le ballon au défilement et le fait éclater contre la punaise ; le DOM porte le message. Le
// geste n'est pas écrit dans la page : le curseur porte la note manuscrite et l'anneau de pression,
// `#univers-aide` le dit aux lecteurs d'écran. Les cartes prennent ensuite la relève (scène suivante).

const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export default function BalloonSection({ reducedMotion }: Pick<StageProps, 'reducedMotion'>) {
  const section = useRef<HTMLElement>(null);
  const texts = useRef<HTMLDivElement>(null);
  const pressure = useRef<HTMLSpanElement>(null);
  const shown = useRef<boolean | null>(null);
  const recipe = useLab((s) => s.recipe);
  const recipeColor = useLab((s) => s.recipeColor);
  const webgl = useLab((s) => s.webgl);
  const popped = useBalloon((s) => s.popped);
  const code = recipe.map((item) => RECIPE_INGREDIENTS.findIndex((i) => i.id === item.id) + 1).join('');

  const color = balloonColor(recipeColor);

  useStageScroll(section, BALLOON_STAGE_VH, 'balloon', (universe) => {
    const element = section.current;
    if (!element) return;
    const p = stageProgress.balloon.current;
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
    }
  });

  // Hook de dev (comme window.__lab) : positions écran du ballon, de sa ficelle et de la punaise
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const w = window as unknown as { __balloon?: typeof balloonRuntime };
    w.__balloon = balloonRuntime;
    return () => {
      delete w.__balloon;
    };
  }, []);

  // Curseur : il porte la note « Gonflez-le en défilant… jusqu'à la punaise ! » et l'anneau de pression
  // (jusqu'à l'éclatement) ; toucher : pastille fantôme à côté du ballon, une fois
  useEffect(() => {
    let owned = false;
    const tick = () => {
      const a = balloonRuntime.anchor;
      const p = stageProgress.balloon.current;
      const ready =
        a.visible && revealFactor(scrollRuntime.universe) >= 1 && scrollRuntime.universe > 0.9 && !useBalloon.getState().popped;
      // Mouvement réduit : le ballon arrive gonflé, il n'y a pas de geste à montrer
      const reduced = useLab.getState().reducedMotion;
      cursorRuntime.notes.balloon = ready && !reduced && p < 0.45;
      if (ready && !reduced) {
        owned = true;
        cursorRuntime.progress = Math.min(p / useTuning.getState().balloon.popAt, 1);
        requestGhost('balloon', 'gonfler', a.x + Math.max(a.r, 24) + 70, a.y, 'balloon');
      } else if (owned) {
        owned = false;
        cursorRuntime.progress = -1;
      }
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      cursorRuntime.notes.balloon = false;
      if (owned) cursorRuntime.progress = -1;
    };
  }, []);

  return (
    <section
      id="univers"
      ref={section}
      aria-labelledby="univers-title"
      aria-describedby="univers-aide"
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
      <p id="univers-aide" className="sr-only">
        Faites défiler pour gonfler le ballon jusqu’à la punaise (un clic sur le ballon l’aide) : il éclate et libère
        sept cartes.
      </p>
      <div className="sticky top-0 h-svh min-h-[560px] overflow-hidden">
        {webgl === false && !popped && <BalloonFallback />}

        <div
          ref={texts}
          className="stage-texts pointer-events-none absolute inset-x-0 bottom-0 mx-auto flex max-w-[1440px] flex-col gap-5 px-5 pb-7 sm:px-8 sm:pb-9 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="universe-intro max-w-[34rem]">
            <h2
              id="univers-title"
              tabIndex={-1}
              className="font-display text-[clamp(1.6rem,3.9vw,3.3rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-balance"
            >
              Au bout du tunnel, c’est rose.
            </h2>
            <p className="mt-4 hidden max-w-[28rem] text-base lg:text-lg leading-relaxed text-[var(--fg-muted)] sm:block">
              Votre formule est sous pression : ce ballon ne demande qu’à grossir.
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
