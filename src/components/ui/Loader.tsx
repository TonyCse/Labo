'use client';

import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { LOADER } from '@/config/experience';
import { shadeHex } from '@/lib/oklch';
import { useLab } from '@/store/useLab';
import { createLoaderLiquid, LOADER_BUBBLES, LOADER_LOOK, type LoaderLiquid, loaderWave } from './loaderLiquid';

/** Délai max avant de laisser la page lisible même si la scène tarde (ms). */
const SAFETY_TIMEOUT = 12000;
/** Segments de la surface. */
const SEGMENTS = 64;
/** Boîte des glyphes du mot en Unbounded 800 à 100 px (mesurée), en attendant la mesure réelle. */
const FALLBACK_BOX = { left: 6, right: 320, top: -77, bottom: 2 };
const VIEW_PAD = 2;

// Liquide du chargement, avec ses teintes profonde et claire (mêmes décalages que la fiole)
const LIQUID = LOADER.liquid;
const LIQUID_DEEP = shadeHex(LIQUID, -0.14, 0.02);
const LIQUID_LIGHT = shadeHex(LIQUID, 0.07);
const PALETTE = {
  '--liquid': LIQUID,
  '--liquid-deep': LIQUID_DEEP,
  '--liquid-light': LIQUID_LIGHT,
  '--loader-zoom': LOADER.zoom,
  '--loader-exit': `${LOADER.exit}s`,
} as CSSProperties;

type Phase = 'fill' | 'exit' | 'gone';

const bubblesKeys = Array.from({ length: LOADER.bubbles }, (_, i) => `bubble-${i}`);

interface Bubble {
  x: number;
  y: number;
  r: number;
  speed: number;
  phase: number;
  alive: boolean;
  wait: number;
}

const viewRect = (box: typeof FALLBACK_BOX): [number, number, number, number] => [
  box.left - VIEW_PAD,
  box.top - VIEW_PAD,
  box.right - box.left + VIEW_PAD * 2,
  box.bottom - box.top + VIEW_PAD * 2,
];
const viewBox = (box: typeof FALLBACK_BOX) => viewRect(box).join(' ');

/**
 * Chargement : le mot « Labo » se remplit par le bas du liquide de la fiole, au rythme de la progression
 * réelle (téléchargement puis compilation). Plein, il plonge vers l'écran pendant que la scène apparaît.
 * Rendu WebGL (`loaderLiquid.ts`, même éclairage que le liquide de la fiole, lettres en verre) ; sans
 * WebGL, repli SVG (dégradé, surface, ménisque, volutes, bulles). Une boucle rAF, aucun rendu React par image.
 */
export function Loader() {
  const [phase, setPhase] = useState<Phase>('fill');
  const root = useRef<HTMLDivElement>(null);
  const word = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const liquid = useRef<LoaderLiquid | null>(null);
  const glFailed = useRef(false);
  const svg = useRef<SVGSVGElement>(null);
  const cap = useRef<SVGPathElement>(null);
  const body = useRef<SVGPathElement>(null);
  const swirl = useRef<SVGPathElement>(null);
  const shade = useRef<SVGPathElement>(null);
  const rim = useRef<SVGPathElement>(null);
  const bodyGradient = useRef<SVGLinearGradientElement>(null);
  const swirlGradient = useRef<SVGRadialGradientElement>(null);
  const shadeGradient = useRef<SVGRadialGradientElement>(null);
  const circles = useRef<(SVGCircleElement | null)[]>([]);
  const percent = useRef<HTMLSpanElement>(null);
  const box = useRef({ ...FALLBACK_BOX });

  // Boîte exacte des glyphes, une fois la police chargée (et en secours après 1,5 s)
  useEffect(() => {
    let cancelled = false;
    const family = getComputedStyle(document.documentElement).getPropertyValue('--font-display').trim() || 'sans-serif';
    const font = `800 100px ${family}`;
    let glKey = '';
    const measure = () => {
      if (cancelled) return;
      const ctx = document.createElement('canvas').getContext('2d');
      if (ctx) {
        ctx.font = font;
        const m = ctx.measureText(LOADER.word);
        if (m.actualBoundingBoxAscent > 0) {
          box.current = {
            left: -m.actualBoundingBoxLeft,
            right: m.actualBoundingBoxRight,
            top: -m.actualBoundingBoxAscent,
            bottom: m.actualBoundingBoxDescent,
          };
        }
      }
      svg.current?.setAttribute('viewBox', viewBox(box.current));
      // Rendu WebGL une fois les glyphes connus ; refait si la mesure change (la vraie police arrive après
      // le minuteur de secours). Sans WebGL, le SVG reste
      const key = viewBox(box.current);
      if (!glFailed.current && canvas.current && word.current && !(liquid.current && glKey === key)) {
        glKey = key;
        liquid.current?.dispose(true);
        liquid.current = null;
        const dark = document.documentElement.getAttribute('data-theme') === 'dark';
        try {
          liquid.current = createLoaderLiquid(canvas.current, {
            word: LOADER.word,
            font,
            view: viewRect(box.current),
            top: box.current.top,
            bottom: box.current.bottom,
            color: LIQUID,
            deep: LIQUID_DEEP,
            light: LIQUID_LIGHT,
            background: dark ? '#050507' : '#F8F8F6',
            dark,
          });
        } catch {
          liquid.current = null;
        }
        if (liquid.current) {
          const rect = word.current.getBoundingClientRect();
          liquid.current.resize(rect.width, rect.height);
          if (root.current) root.current.dataset.gl = 'true';
        } else {
          glFailed.current = true;
          if (root.current) delete root.current.dataset.gl;
        }
      }
      if (root.current) root.current.dataset.measured = 'true';
    };
    const timer = window.setTimeout(measure, 1500);
    document.fonts.load(font, LOADER.word).then(measure, measure);
    // Taille du canvas : celle du mot (hors transformation de la plongée)
    const observer = new ResizeObserver(() => {
      const element = word.current;
      if (element && liquid.current) liquid.current.resize(element.offsetWidth, element.offsetHeight);
    });
    if (word.current) observer.observe(word.current);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      observer.disconnect();
      liquid.current?.dispose();
      liquid.current = null;
    };
  }, []);

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const started = performance.now();
    let last = started;
    let frame = 0;
    let time = 0;
    let shown = 0;
    let slosh = 0;
    let printed = -1;
    let fullAt = -1;
    let exiting = false;
    const bubbleData = new Float32Array(LOADER_BUBBLES * 4);
    const bubbles: Bubble[] = Array.from({ length: LOADER.bubbles }, () => ({
      x: 0,
      y: 0,
      r: 0,
      speed: 0,
      phase: Math.random() * Math.PI * 2,
      alive: false,
      wait: Math.random() * 1.4,
    }));

    // Surface libre : deux houles croisées ; `shift` décale la phase (bord lointain de la surface)
    const surfaceAt = (x: number, level: number, amp: number, height: number, shift = 0) => {
      const k1 = (Math.PI * 2) / (height * 2.3);
      const k2 = (Math.PI * 2) / (height * 0.95);
      const w = LOADER.waveSpeed;
      return (
        level +
        amp *
          (0.62 * Math.sin(k1 * x + time * w + shift) + 0.38 * Math.sin(k2 * x - time * w * 1.37 + 1.7 + shift * 1.6))
      );
    };

    const tick = (now: number) => {
      // L'horodatage d'une image peut précéder `performance.now()` lu au montage : pas de temps négatif
      const dt = Math.min(Math.max((now - last) / 1000, 0), 0.05);
      last = Math.max(now, last);
      if (!reduced) time += dt;

      // Progression : suit la réelle (plafonnée à 96 % avant la compilation), jamais plus vite que `minFill`
      const { loadProgress, ready } = useLab.getState();
      const finished = ready || now - started > SAFETY_TIMEOUT;
      const target = finished ? 1 : Math.min(loadProgress, 96) / 100;
      const before = shown;
      let chase = (target - shown) * (1 - Math.exp(-dt * LOADER.follow));
      if (finished) chase = Math.max(chase, dt * 0.3);
      // Le liquide ne redescend jamais (la progression de drei recule quand de nouveaux fichiers s'ajoutent)
      shown = Math.max(shown, Math.min(target, shown + Math.min(Math.max(chase, 0), dt / LOADER.minFill)));
      if (finished && 1 - shown < 0.002) shown = 1;
      const value = Math.floor(shown * 100);
      if (value !== printed && percent.current) {
        percent.current.textContent = String(value);
        printed = value;
      }

      // Ballottement : la surface s'agite quand le liquide monte vite, puis se calme
      const velocity = dt > 0 ? (shown - before) / dt : 0;
      slosh += (Math.min(1, velocity * LOADER.minFill) - slosh) * (1 - Math.exp(-dt * 2.5));

      const b = box.current;
      const height = b.bottom - b.top;
      const amp = height * (reduced ? LOADER.wave * 0.4 : LOADER.wave + LOADER.slosh * slosh);
      // 0 : surface sous les lettres, crêtes comprises ; 1 : au-dessus, creux compris
      // En WebGL, la nappe (bord lointain) et le ménisque montent au-dessus du bord avant
      const reach = liquid.current ? height * (LOADER_LOOK.band + LOADER_LOOK.meniscusRise + LOADER_LOOK.ripple * 2) : 0;
      const low = b.bottom + amp + reach + 1;
      const high = b.top - amp - 1;
      const level = low + (high - low) * shown;
      const x0 = b.left - VIEW_PAD;
      const x1 = b.right + VIEW_PAD;
      const floor = Math.max(level, b.bottom) + amp + height * 0.2;
      const farLevel = level - height * 0.035 - amp * 0.35;
      const gl = liquid.current;
      // Bord avant de la surface (celui du shader en WebGL)
      const frontAt = (x: number) =>
        gl ? level + loaderWave(x, 1, time, amp, height, LOADER.waveSpeed) : surfaceAt(x, level, amp, height);

      // Repli SVG : surface (bords avant et lointain), volume en dégradé, volutes
      if (!gl) {
        let front = '';
        let far = '';
        for (let i = 0; i <= SEGMENTS; i++) {
          const x = x0 + ((x1 - x0) * i) / SEGMENTS;
          const command = i === 0 ? 'M' : 'L';
          front += `${command}${x.toFixed(2)} ${surfaceAt(x, level, amp, height).toFixed(2)}`;
          far += `${command}${x.toFixed(2)} ${surfaceAt(x, farLevel, amp * 0.85, height, 0.9).toFixed(2)}`;
        }
        const close = `L${x1.toFixed(2)} ${floor.toFixed(2)}L${x0.toFixed(2)} ${floor.toFixed(2)}Z`;
        cap.current?.setAttribute('d', far + close);
        body.current?.setAttribute('d', front + close);
        swirl.current?.setAttribute('d', front + close);
        shade.current?.setAttribute('d', front + close);
        rim.current?.setAttribute('d', front);
        bodyGradient.current?.setAttribute('y1', (level - amp).toFixed(2));
        bodyGradient.current?.setAttribute('y2', (level + height * 1.25).toFixed(2));
        const span = x1 - x0;
        swirlGradient.current?.setAttribute('cx', (x0 + span * (0.5 + 0.38 * Math.sin(time * 0.21))).toFixed(2));
        swirlGradient.current?.setAttribute('cy', (level + height * (0.5 + 0.2 * Math.sin(time * 0.33 + 1))).toFixed(2));
        swirlGradient.current?.setAttribute('r', (height * 0.75).toFixed(2));
        shadeGradient.current?.setAttribute('cx', (x0 + span * (0.5 + 0.4 * Math.sin(time * 0.17 + 2.4))).toFixed(2));
        shadeGradient.current?.setAttribute('cy', (level + height * (0.95 + 0.15 * Math.sin(time * 0.27))).toFixed(2));
        shadeGradient.current?.setAttribute('r', (height * 0.9).toFixed(2));
      }

      // Bulles : naissent au fond, montent en ondulant, crèvent à la surface
      for (let i = 0; i < bubbles.length; i++) {
        const bubble = bubbles[i];
        const circle = circles.current[i];
        if (!circle) continue;
        if (reduced) {
          circle.setAttribute('r', '0');
          continue;
        }
        if (!bubble.alive) {
          bubble.wait -= dt;
          if (bubble.wait <= 0 && level < b.bottom - height * 0.12) {
            bubble.alive = true;
            bubble.r = height * LOADER.bubbleSize * (0.45 + Math.random() * 0.8);
            bubble.x = b.left + Math.random() * (b.right - b.left);
            bubble.y = b.bottom + bubble.r;
            bubble.speed = height * LOADER.bubbleSpeed * (0.7 + Math.random() * 0.6);
          }
        }
        if (bubble.alive) {
          bubble.y -= bubble.speed * dt;
          const x = bubble.x + Math.sin(time * 3 + bubble.phase) * bubble.r * 0.7;
          if (bubble.y - bubble.r * 0.3 < frontAt(x)) {
            bubble.alive = false;
            bubble.wait = Math.random() * 0.9;
          }
          bubbleData[i * 4] = x;
          bubbleData[i * 4 + 1] = bubble.y;
          bubbleData[i * 4 + 2] = bubble.r;
          if (!gl) {
            circle.setAttribute('cx', x.toFixed(2));
            circle.setAttribute('cy', bubble.y.toFixed(2));
          }
        }
        bubbleData[i * 4 + 3] = bubble.alive ? 1 : 0;
        if (!gl) circle.setAttribute('r', bubble.alive ? bubble.r.toFixed(2) : '0');
      }
      gl?.render({ time, level, amp, speed: LOADER.waveSpeed, bubbles: bubbleData });

      // Plein : courte pause, puis la plongée ; démontage une fois la scène découverte
      if (finished && shown >= 1) {
        if (fullAt < 0) fullAt = now;
        if (!exiting && now - fullAt > LOADER.hold * 1000) {
          exiting = true;
          setPhase('exit');
        }
        if (exiting && now - fullAt > (LOADER.hold + LOADER.exit + 0.15) * 1000) {
          liquid.current?.dispose();
          liquid.current = null;
          setPhase('gone');
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  if (phase === 'gone') return null;
  return (
    <div
      ref={root}
      className={`lab-loader${phase === 'exit' ? ' lab-loader--exit' : ''}`}
      style={PALETTE}
      role="status"
      aria-live="polite"
      aria-busy={phase === 'fill'}
    >
      <p className="sr-only">{phase === 'fill' ? 'Chargement de l’expérience…' : 'Expérience prête.'}</p>
      <div className="lab-loader__stage" aria-hidden="true">
        <div ref={word} className="lab-loader__word">
        <svg ref={svg} className="lab-loader__svg" viewBox={viewBox(FALLBACK_BOX)}>
          <defs>
            <clipPath id="lab-loader-glyphs">
              <text className="lab-loader__glyphs" x={0} y={0}>
                {LOADER.word}
              </text>
            </clipPath>
            <linearGradient ref={bodyGradient} id="lab-loader-body" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={0} y2={100}>
              <stop offset={0} style={{ stopColor: 'var(--liquid-light)' }} />
              <stop offset={0.05} style={{ stopColor: 'var(--liquid)' }} />
              <stop offset={0.32} style={{ stopColor: 'var(--liquid)' }} />
              <stop offset={1} style={{ stopColor: 'var(--liquid-deep)' }} />
            </linearGradient>
            <radialGradient ref={swirlGradient} id="lab-loader-swirl" gradientUnits="userSpaceOnUse" cx={0} cy={0} r={60}>
              <stop offset={0} style={{ stopColor: 'var(--liquid-light)', stopOpacity: 0.5 }} />
              <stop offset={1} style={{ stopColor: 'var(--liquid-light)', stopOpacity: 0 }} />
            </radialGradient>
            <radialGradient ref={shadeGradient} id="lab-loader-shade" gradientUnits="userSpaceOnUse" cx={0} cy={0} r={60}>
              <stop offset={0} style={{ stopColor: 'var(--liquid-deep)', stopOpacity: 0.4 }} />
              <stop offset={1} style={{ stopColor: 'var(--liquid-deep)', stopOpacity: 0 }} />
            </radialGradient>
          </defs>
          {/* Le mot vide, puis le liquide découpé dans ses lettres */}
          <text className="lab-loader__glyphs lab-loader__empty" x={0} y={0}>
            {LOADER.word}
          </text>
          <g clipPath="url(#lab-loader-glyphs)">
            <path ref={cap} className="lab-loader__cap" />
            <path ref={body} fill="url(#lab-loader-body)" />
            <path ref={shade} fill="url(#lab-loader-shade)" />
            <path ref={swirl} fill="url(#lab-loader-swirl)" />
            <g className="lab-loader__bubbles">
              {bubblesKeys.map((key, i) => (
                <circle
                  key={key}
                  ref={(element) => {
                    circles.current[i] = element;
                  }}
                  r={0}
                />
              ))}
            </g>
            <path ref={rim} className="lab-loader__rim" />
          </g>
        </svg>
        <canvas ref={canvas} className="lab-loader__gl" />
        </div>
        <p className="lab-loader__label micro">
          <span>Préparation de la formule…</span>{' '}
          <span className="lab-loader__percent">
            <span ref={percent}>0</span>&nbsp;%
          </span>
        </p>
      </div>
    </div>
  );
}
