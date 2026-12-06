'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useRef, type CSSProperties } from 'react';
import { tunnelRuntime } from '@/components/tunnel/tunnelRuntime';
import { AUTO_FINISH_AT, travelScreens, TUNNEL_END } from '@/components/tunnel/tunnelTimeline';
import { RECIPE_INGREDIENTS, TUNNEL_VH, TUNNEL_WORDS } from '@/config/experience';
import { formulaName } from '@/lib/oklch';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { syncPhase } from './phase';

// Tunnel (scène 4) : section haute dont le contenu est épinglé (sticky). Le canvas fait défiler
// les arches néon et projette les pilules des mots sur les parois ; le DOM porte les textes.
// Mouvement réduit ou sans WebGL : décor immobile et liste statique des mots.

/** Profondeur affichée (décor) : mètres parcourus par écran de défilement. */
const METERS_PER_SCREEN = 12;

type Stage = 'intro' | 'travel' | 'end';

export function TunnelSection() {
  const section = useRef<HTMLElement>(null);
  const depth = useRef<HTMLSpanElement>(null);
  const texts = useRef<HTMLDivElement>(null);
  const pills = useRef<(HTMLDivElement | null)[]>([]);
  const recipe = useLab((s) => s.recipe);
  const recipeColor = useLab((s) => s.recipeColor);
  const reducedMotion = useLab((s) => s.reducedMotion);
  const webgl = useLab((s) => s.webgl);
  const staticWords = reducedMotion || webgl === false;
  const code = recipe.map((item) => RECIPE_INGREDIENTS.findIndex((i) => i.id === item.id) + 1).join('');

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    registerScrollPlugins();
    let stage: Stage | null = null;

    const update = (self: ScrollTrigger) => {
      const progress = (self.scroll() - self.start) / window.innerHeight;
      scrollRuntime.tunnel = progress;
      syncPhase();
      const lab = useLab.getState();
      // Entrée sans validation : la recette se termine d'elle-même et l'explosion part quand même
      if (progress > AUTO_FINISH_AT && !lab.recipeColor) lab.finishRecipe(true);
      // Écritures DOM directes : aucun rendu React pendant le défilement
      const next: Stage = progress >= TUNNEL_END - 0.75 ? 'end' : progress > 1.5 ? 'travel' : 'intro';
      if (next !== stage) {
        stage = next;
        element.dataset.stage = next;
      }
      if (depth.current) {
        depth.current.textContent = String(Math.round(travelScreens(progress) * METERS_PER_SCREEN)).padStart(3, '0');
      }
    };

    const trigger = ScrollTrigger.create({
      trigger: element,
      start: 'top bottom',
      end: 'bottom bottom',
      onUpdate: update,
      onRefresh: update,
    });
    return () => {
      trigger.kill();
      scrollRuntime.tunnel = -1;
      document.documentElement.removeAttribute('data-space');
    };
  }, []);

  // Pilules : enregistrées pour le canvas, tailles relevées hors des frames
  useEffect(() => {
    const elements = pills.current;
    tunnelRuntime.pills = elements;
    const measure = () => {
      tunnelRuntime.sizes = elements.map((el) => ({ width: el?.offsetWidth ?? 0, height: el?.offsetHeight ?? 0 }));
      // Position dans le conteneur épinglé (plein écran) : vaut aussi à l'écran pendant la traversée
      if (texts.current) tunnelRuntime.textTop = texts.current.offsetTop;
    };
    measure();
    const observer = new ResizeObserver(measure);
    elements.forEach((el) => el && observer.observe(el));
    if (texts.current) observer.observe(texts.current);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
      tunnelRuntime.pills = [];
    };
  }, []);

  return (
    <section
      id="tunnel"
      ref={section}
      aria-labelledby="tunnel-title"
      data-stage="intro"
      data-static={staticWords}
      className="tunnel relative"
      style={{ height: `${TUNNEL_VH}vh`, '--formula': recipeColor ?? 'var(--color-neon-cyan)' } as CSSProperties}
    >
      <div className="sticky top-0 h-svh min-h-[560px] overflow-hidden">
        {/* Les mots en texte : liste statique (mouvement réduit, sans WebGL) ou réservée aux lecteurs d'écran */}
        <ul className="tunnel-list" aria-label="Nos métiers">
          {TUNNEL_WORDS.map((word) => (
            <li key={word.text} className="tunnel-pill glass" data-revealed="true">
              <span className="tunnel-pill__content">
                <span className="micro">{word.note}</span>
                <span className="tunnel-pill__word font-display">{word.text}</span>
              </span>
            </li>
          ))}
        </ul>

        <div
          ref={texts}
          className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto flex max-w-[1440px] flex-col gap-5 px-5 pb-7 sm:px-8 sm:pb-9 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="grid max-w-[34rem]">
            <div className="tunnel-intro [grid-area:1/1]">
              <p className="micro mb-3 sm:mb-4">Exp. 003 — La réaction</p>
              <h2
                id="tunnel-title"
                tabIndex={-1}
                className="font-display text-[clamp(1.55rem,3.6vw,3rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-balance"
              >
                Entrez dans la réaction.
              </h2>
              <p className="mt-4 hidden max-w-[27rem] text-[0.98rem] leading-relaxed text-[var(--fg-muted)] sm:block sm:text-[1.05rem]">
                Votre formule a tout fait exploser. Suivez la lumière : nos métiers apparaissent en chemin.
              </p>
            </div>
            <div className="tunnel-end [grid-area:1/1]">
              <p className="micro mb-3 sm:mb-4">Exp. 003 — Sortie du tunnel</p>
              <h3 className="font-display text-[clamp(1.45rem,3.2vw,2.6rem)] font-semibold leading-[1.06] tracking-[-0.045em] text-balance">
                La lumière s’ouvre.
              </h3>
              <p className="mt-3 hidden max-w-[27rem] text-[0.98rem] leading-relaxed text-[var(--fg-muted)] sm:block">
                Continuez : un nouvel univers vous attend de l’autre côté.
              </p>
              <span className="mt-5 flex items-center gap-3" aria-hidden="true">
                <span className="relative h-8 w-px overflow-hidden bg-[var(--fg-faint)]">
                  <span className="absolute inset-x-0 top-0 h-1/2 animate-[scroll-cue_2.4s_var(--ease-glass)_infinite] bg-[var(--fg)]" />
                </span>
                <span className="micro">Défiler</span>
              </span>
            </div>
          </div>

          <div className="tunnel-status flex flex-col items-start gap-2 lg:items-end" aria-hidden="true">
            <p className="micro flex items-center gap-2.5">
              <span className="formula-swatch" />
              <span>
                {recipeColor ? (
                  <>
                    Formule n° {code} — <span className="text-[var(--fg)]">{formulaName(recipeColor)}</span>
                  </>
                ) : (
                  'Formule en attente'
                )}
              </span>
            </p>
            <p className="micro">
              Profondeur <span ref={depth} className="text-[var(--fg)]">000</span> m
            </p>
          </div>
        </div>
      </div>

      {/* Pilules projetées sur les parois du tunnel (décor : la liste ci-dessus porte le texte) */}
      <div className="tunnel-pills" aria-hidden="true" hidden={staticWords}>
        {TUNNEL_WORDS.map((word, index) => (
          <div
            key={word.text}
            ref={(el) => {
              pills.current[index] = el;
            }}
            className="tunnel-pill glass"
            data-revealed="false"
          >
            <span className="tunnel-pill__mystery font-display">?</span>
            <span className="tunnel-pill__content">
              <span className="micro">{word.note}</span>
              <span className="tunnel-pill__word font-display">{word.text}</span>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
