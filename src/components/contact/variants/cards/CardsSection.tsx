'use client';

import gsap from 'gsap';
import { Fragment, useEffect, useRef, type CSSProperties } from 'react';
import { stageProgress, useStageScroll } from '@/components/contact/stageScroll';
import { trackSheen } from '@/components/ui/GlassButton';
import { revealFactor } from '@/components/universe/universeTimeline';
import { RECIPE_INGREDIENTS } from '@/config/experience';
import { formulaName } from '@/lib/oklch';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { useContactVariant } from '../../contactVariant';
import type { ContactVariantProps } from '../types';
import { CARD_ASPECT, drawCardFace, loadCardFont } from './cardFaces';
import { CARD_BREAK, CARD_LETTERS, CARDS_STAGE_VH } from './cards.config';
import { cardsRuntime, type RestMode } from './cardsState';

// Variante « cartes » (partie DOM) : message de la scène, traits d'impact quand une carte se pose,
// note manuscrite (« double-cliquez »), place du mot quand le formulaire paraît (au-dessus du panneau,
// dans l'en-tête ou hors de l'écran, selon la place) et, sans WebGL, le mot en cartes dessinées.

const smooth = (x: number, a: number, b: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

/** Largeur du mot en hauteurs de carte (7 cartes, écart de 10 % d'une largeur). */
const WORD_SPAN = CARD_ASPECT * (CARD_LETTERS.length + (CARD_LETTERS.length - 1) * 0.1);
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Où ranger le mot quand le formulaire est là (px CSS), et où poser le panneau en conséquence. */
function measureRest(panelHeight: number): { mode: RestMode; x: number; y: number; cardHeight: number; panelTop: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const away = { mode: 'away' as RestMode, x: vw / 2, y: 0, cardHeight: 0, panelTop: 0 };
  const bar = document.querySelector('header')?.firstElementChild;
  const logo = bar?.firstElementChild?.getBoundingClientRect();
  const buttons = bar?.lastElementChild?.getBoundingClientRect();
  const headerBottom = logo ? logo.bottom : 64;

  // 1. Au-dessus du panneau : bloc (mot + écart + panneau) centré sous l'en-tête
  const space = vh - 16 - (headerBottom + 8) - panelHeight;
  const gap = Math.min(Math.max(space * 0.18, 10), 28);
  const height = Math.min(132, space - gap, (vw * 0.86) / WORD_SPAN);
  if (height >= 56) {
    const top = headerBottom + 8 + (space - gap - height) / 2;
    return { mode: 'above', x: vw / 2, y: top + height / 2, cardHeight: height, panelTop: top + height + gap };
  }
  // 2. Dans la bande de l'en-tête, entre le logo et les boutons
  if (logo && buttons) {
    const cardHeight = Math.min(40, logo.height - 4);
    const width = cardHeight * WORD_SPAN;
    const left = logo.right + 16;
    const right = buttons.left - 16;
    if (right - left >= width) {
      const x = Math.min(Math.max(vw / 2, left + width / 2), right - width / 2);
      return { mode: 'header', x, y: logo.top + logo.height / 2, cardHeight, panelTop: 0 };
    }
  }
  return away;
}

export default function CardsSection({ revealForm, reducedMotion, replayKey }: ContactVariantProps) {
  const section = useRef<HTMLElement>(null);
  const texts = useRef<HTMLDivElement>(null);
  const shown = useRef<boolean | null>(null);
  const impacts = useRef<SVGSVGElement>(null);
  const note = useRef<HTMLDivElement>(null);
  const fallback = useRef<HTMLDivElement>(null);
  const recipe = useLab((s) => s.recipe);
  const recipeColor = useLab((s) => s.recipeColor);
  const webgl = useLab((s) => s.webgl);
  const code = recipe.map((item) => RECIPE_INGREDIENTS.findIndex((i) => i.id === item.id) + 1).join('');

  useStageScroll(section, CARDS_STAGE_VH, (universe) => {
    const element = section.current;
    if (!element) return;
    const p = stageProgress.current;
    const next = universe > 0.9;
    if (next !== shown.current) {
      shown.current = next;
      element.dataset.shown = String(next);
    }
    // Le message s'efface quand les cartes commencent à se rassembler (écriture directe)
    if (texts.current) {
      const fade = smooth(p, 0.08, 0.2);
      texts.current.style.opacity = (1 - fade).toFixed(3);
      texts.current.style.translate = `0 ${(-fade * 1.5).toFixed(3)}rem`;
    }
    // Sans WebGL : le DOM décide seul du formulaire
    if (useLab.getState().webgl !== false) return;
    const { formAt } = useTuning.getState().cards;
    const contact = useContactVariant.getState();
    if (p >= formAt && !contact.formRevealed) revealForm();
    else if (p < formAt - 0.06 && contact.formRevealed && !document.activeElement?.closest('.contact-panel')) {
      contact.hideForm();
    }
  });

  // « Rejouer » : le message réapparaît
  useEffect(() => {
    const element = section.current;
    if (!element || replayKey === 0 || shown.current !== true) return;
    element.dataset.shown = 'false';
    const timer = window.setTimeout(() => (element.dataset.shown = 'true'), 450);
    return () => window.clearTimeout(timer);
  }, [replayKey]);

  // Hook de dev : positions écran des cartes, place du mot rangé
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const w = window as unknown as { __cards?: typeof cardsRuntime };
    w.__cards = cardsRuntime;
    return () => {
      delete w.__cards;
    };
  }, []);

  // Place du mot quand le formulaire paraît ; en mode « above », le panneau descend sous le mot
  useEffect(() => {
    const contact = document.getElementById('contact');
    const panel = contact?.querySelector<HTMLElement>('.contact-panel');
    if (!contact || !panel) return;
    let raf = 0;
    // Hauteur du panneau retenue : la plus grande depuis le dernier redimensionnement (le message
    // de réussite, plus court, ne fait pas sauter le mot ni le panneau)
    let panelHeight = 0;
    let viewport = '';
    const apply = () => {
      // Le formulaire allégé (sujets retirés) compte comme un autre format
      const size = `${window.innerWidth}x${window.innerHeight}:${panel.dataset.lean ?? ''}`;
      if (size !== viewport) {
        viewport = size;
        panelHeight = 0;
      }
      panelHeight = Math.max(panelHeight, panel.offsetHeight);
      const rest = measureRest(panelHeight);
      cardsRuntime.rest.mode = rest.mode;
      cardsRuntime.rest.x = rest.x;
      cardsRuntime.rest.y = rest.y;
      cardsRuntime.rest.cardHeight = rest.cardHeight;
      contact.dataset.band = rest.mode;
      if (rest.mode === 'above') contact.style.setProperty('--contact-band', `${rest.panelTop.toFixed(1)}px`);
      else contact.style.removeProperty('--contact-band');
    };
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(apply);
    };
    apply();
    const observer = new ResizeObserver(schedule);
    observer.observe(panel);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      delete contact.dataset.band;
      contact.style.removeProperty('--contact-band');
      cardsRuntime.rest.cardHeight = 0;
      cardsRuntime.rest.mode = 'away';
    };
  }, []);

  // Traits d'impact (arrivée d'une carte dans la diagonale) et note « double-cliquez »
  useEffect(() => {
    const svg = impacts.current;
    const noteEl = note.current;
    if (!svg || !noteEl) return;
    const seen = [...cardsRuntime.arrivals];
    const fine = window.matchMedia('(pointer: fine)');
    let on: boolean | null = null;
    const burst = (index: number) => {
      const card = cardsRuntime.cards[index];
      if (!card.visible) return;
      const group = document.createElementNS(SVG_NS, 'g');
      group.setAttribute('class', 'cards-impact');
      group.setAttribute(
        'transform',
        `translate(${card.x.toFixed(1)} ${card.y.toFixed(1)}) rotate(${((card.angle * 180) / Math.PI).toFixed(2)})`,
      );
      const rays = 9;
      for (let k = 0; k < rays; k++) {
        const a = (k / rays) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const cos = Math.cos(a);
        const sin = Math.sin(a);
        // Départ juste hors du bord de la carte, trait de 14 à 30 px vers l'extérieur
        const edge = Math.min(card.hw / Math.max(Math.abs(cos), 1e-3), card.hh / Math.max(Math.abs(sin), 1e-3));
        const r0 = edge + 7;
        const r1 = r0 + 14 + Math.random() * 16;
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('x1', (cos * r0).toFixed(1));
        line.setAttribute('y1', (sin * r0).toFixed(1));
        line.setAttribute('x2', (cos * r1).toFixed(1));
        line.setAttribute('y2', (sin * r1).toFixed(1));
        line.setAttribute('pathLength', '1');
        line.style.animationDelay = `${(Math.random() * 0.06).toFixed(3)}s`;
        group.appendChild(line);
      }
      svg.appendChild(group);
      window.setTimeout(() => group.remove(), 800);
    };
    const tick = () => {
      cardsRuntime.arrivals.forEach((count, index) => {
        if (count > seen[index]) {
          seen[index] = count;
          if (!useLab.getState().reducedMotion) burst(index);
        }
      });
      // Note : le mot est aligné et attend (pointeur fin : le double-clic a un sens)
      const ready =
        cardsRuntime.aligned &&
        fine.matches &&
        !useLab.getState().reducedMotion &&
        revealFactor(scrollRuntime.universe) >= 1 &&
        stageProgress.current >= useTuning.getState().cards.alignEnd - 0.02;
      if (ready !== on) {
        on = ready;
        noteEl.dataset.on = String(ready);
      }
      if (ready) {
        const word = cardsRuntime.word;
        const box = noteEl.getBoundingClientRect();
        // Sous le mot, la flèche (à gauche de la note) pointe vers son milieu
        const x = Math.min((word.left + word.right) / 2 - box.width * 0.12, window.innerWidth - box.width - 16);
        const y = Math.min(word.bottom + 6, window.innerHeight - box.height - 90);
        noteEl.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
      }
    };
    gsap.ticker.add(tick);
    return () => {
      gsap.ticker.remove(tick);
      svg.replaceChildren();
    };
  }, []);

  // Sans WebGL : le mot en cartes dessinées (canvas 2D), au centre puis rangé comme en 3D
  useEffect(() => {
    const root = fallback.current;
    if (webgl !== false || !root) return;
    let cancelled = false;
    const canvases = [...root.querySelectorAll('canvas')];
    const draw = () => {
      canvases.forEach((canvas, index) => {
        const w = 240;
        const h = Math.round(w / CARD_ASPECT);
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) drawCardFace(ctx, { kind: 'letter', index }, w, h);
      });
    };
    draw();
    void loadCardFont().then(() => !cancelled && draw());
    const state = { x: window.innerWidth / 2, y: window.innerHeight * 0.46, h: 0, o: 0 };
    const tick = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const narrow = vw / vh < 0.95;
      const span = narrow ? CARD_ASPECT * 4.3 : WORD_SPAN;
      let h = Math.min(vh * (narrow ? 0.2 : 0.3), (vw * (narrow ? 0.86 : 0.8)) / span);
      let x = vw / 2;
      let y = vh * 0.46;
      let o = revealFactor(scrollRuntime.universe);
      const rest = cardsRuntime.rest;
      const rested = useContactVariant.getState().formRevealed;
      if (rested) {
        if (rest.mode === 'away' || rest.cardHeight === 0) o = 0;
        else {
          x = rest.x;
          y = rest.y - Math.max(0, scrollRuntime.contact - 1) * vh;
          h = rest.cardHeight;
        }
      }
      const k = state.h === 0 || reducedMotion ? 1 : 0.14;
      state.x += (x - state.x) * k;
      state.y += (y - state.y) * k;
      state.h += (h - state.h) * k;
      state.o += (o - state.o) * k;
      root.style.translate = `${state.x.toFixed(1)}px ${state.y.toFixed(1)}px`;
      root.style.setProperty('--card-h', `${state.h.toFixed(1)}px`);
      root.style.opacity = state.o.toFixed(3);
      root.dataset.lines = String(narrow && !(rested && rest.mode !== 'away'));
    };
    gsap.ticker.add(tick);
    return () => {
      cancelled = true;
      gsap.ticker.remove(tick);
    };
  }, [webgl, reducedMotion]);

  return (
    <section
      id="univers"
      ref={section}
      aria-labelledby="univers-title"
      data-shown="false"
      data-free="true"
      className="universe cards-stage relative"
      style={
        {
          height: `${CARDS_STAGE_VH}vh`,
          '--formula': recipeColor ?? 'var(--color-neon-cyan)',
        } as CSSProperties
      }
    >
      <div className="sticky top-0 h-svh min-h-[560px] overflow-hidden">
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
              Cartes sur table.
            </h2>
            <p className="mt-4 hidden max-w-[28rem] text-base lg:text-lg leading-relaxed text-[var(--fg-muted)] sm:block">
              Votre formule a tiré sept cartes. Faites défiler : elles se rangent d’elles-mêmes, et il ne
              reste plus qu’à jouer la vôtre.
            </p>
            <a
              href="#contact"
              className="glass glass--pill glass-button universe-cta pointer-events-auto mt-5 sm:mt-6"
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
              Main de <span className="text-[var(--fg)]">7</span> cartes
            </p>
          </div>
        </div>
      </div>

      {/* Hors du conteneur épinglé : posés sur l'écran, au-dessus du canvas */}
      <svg ref={impacts} className="cards-impacts" aria-hidden="true" />
      <div ref={note} className="cards-note" data-on="false" aria-hidden="true">
        <svg viewBox="0 0 60 40" className="cards-note__arrow" aria-hidden="true">
          <path d="M52 34C40 30 22 26 10 8" pathLength={1} />
          <path d="M6 17 9.5 7.5 19 10" pathLength={1} />
        </svg>
        <p>double-cliquez pour battre les cartes</p>
      </div>
      {webgl === false && (
        <div ref={fallback} className="cards-fallback" aria-hidden="true" data-lines="false">
          {CARD_LETTERS.map((_, index) => (
            <Fragment key={index}>
              {index === CARD_BREAK && <span className="cards-fallback__break" />}
              <canvas />
            </Fragment>
          ))}
        </div>
      )}
    </section>
  );
}
