'use client';

import { useEffect, useRef, type CSSProperties } from 'react';
import { useStageScroll } from '@/components/contact/stageScroll';
import { trackSheen } from '@/components/ui/GlassButton';
import { RECIPE_INGREDIENTS, UNIVERSE_EYES, UNIVERSE_VH } from '@/config/experience';
import { formulaName } from '@/lib/oklch';
import { useLab } from '@/store/useLab';
import type { ContactVariantProps } from '../types';
import { bindEyesToForm } from './eyesForm';
import { UNIVERSE_END, universeExitFactor, WAKE_AT } from './eyesTimeline';
import { UniverseFallback } from './UniverseFallback';

// Variante « yeux » (partie DOM) : au bout du tunnel, on traverse la lumière. Le canvas fait
// éclore des yeux qui nous regardent ; le DOM porte le message et l'appel au contact.

export default function UniverseSection({ events, replayKey }: ContactVariantProps) {
  const section = useRef<HTMLElement>(null);
  const texts = useRef<HTMLDivElement>(null);
  const shown = useRef<boolean | null>(null);
  const recipe = useLab((s) => s.recipe);
  const recipeColor = useLab((s) => s.recipeColor);
  const webgl = useLab((s) => s.webgl);
  const code = recipe.map((item) => RECIPE_INGREDIENTS.findIndex((i) => i.id === item.id) + 1).join('');

  useStageScroll(section, UNIVERSE_VH, (progress) => {
    const element = section.current;
    if (!element) return;
    // Le texte paraît quand les yeux s'ouvrent et s'efface quand le contact monte, sans passer
    // devant les yeux (écriture DOM directe, sans rendu React)
    const next = progress > WAKE_AT && progress < UNIVERSE_END + 0.3;
    if (next !== shown.current) {
      shown.current = next;
      element.dataset.shown = String(next);
    }
    // Le contact arrive : le message monte et s'efface au fil du défilement (sans transition CSS)
    if (texts.current) {
      const exit = universeExitFactor(progress - UNIVERSE_END);
      texts.current.style.opacity = (1 - exit).toFixed(3);
      texts.current.style.translate = `0 ${(-exit * 2.5).toFixed(3)}rem`;
    }
  });

  // Les yeux suivent le formulaire partagé
  useEffect(() => bindEyesToForm(events), [events]);

  // « Rejouer » : le message réapparaît avec les yeux (transition CSS de `data-shown`)
  useEffect(() => {
    const element = section.current;
    if (!element || replayKey === 0 || shown.current !== true) return;
    element.dataset.shown = 'false';
    const timer = window.setTimeout(() => (element.dataset.shown = 'true'), 450);
    return () => window.clearTimeout(timer);
  }, [replayKey]);

  return (
    <section
      id="univers"
      ref={section}
      aria-labelledby="univers-title"
      data-shown="false"
      className="universe relative"
      style={{ height: `${UNIVERSE_VH}vh`, '--formula': recipeColor ?? 'var(--color-neon-cyan)' } as CSSProperties}
    >
      <div className="sticky top-0 h-svh min-h-[560px] overflow-hidden">
        {webgl === false && <UniverseFallback color={recipeColor} />}

        <div
          ref={texts}
          className="stage-texts pointer-events-none absolute inset-x-0 bottom-0 mx-auto flex max-w-[1440px] flex-col gap-5 px-5 pb-7 sm:px-8 sm:pb-9 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="universe-intro max-w-[36rem]">
            <p className="micro mb-3 sm:mb-4">Exp. 004 — Le nouvel univers</p>
            <h2
              id="univers-title"
              tabIndex={-1}
              className="font-display text-[clamp(1.6rem,3.9vw,3.3rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-balance"
            >
              Tous les regards sont tournés vers vous.
            </h2>
            <p className="mt-4 hidden max-w-[28rem] text-[0.98rem] leading-relaxed text-[var(--fg-muted)] sm:block sm:text-[1.05rem]">
              Votre formule a ouvert un nouvel univers, où chaque idée se remarque. Il ne manque plus qu’un
              ingrédient : vous.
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
              Regards braqués <span className="text-[var(--fg)]">{String(UNIVERSE_EYES.length).padStart(2, '0')}</span>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
