'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useRef, type RefObject } from 'react';
import { activeWordIndex, WORD_ACTIVATE } from '@/components/words/wordTimeline';
import { MANIFESTO_TAIL_VH, MANIFESTO_VH_PER_WORD, MANIFESTO_WORDS } from '@/config/experience';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { syncPhase } from './phase';

// Manifeste : section haute (un écran et demi environ de défilement par mot, plus une pause finale)
// dont le contenu est épinglé par `position: sticky`. ScrollTrigger ne fournit que la
// progression ; les mots géants vivent dans le canvas (ManifestoWords), le DOM porte le texte.

const COUNT = MANIFESTO_WORDS.length;
const SECTION_VH = COUNT * MANIFESTO_VH_PER_WORD + MANIFESTO_TAIL_VH;
/** Progression atteinte quand le contenu épinglé se libère (bas de la section en bas d'écran). */
const PINNED_END = (SECTION_VH - 100) / MANIFESTO_VH_PER_WORD;
/** Légende affichée tant que le mot actif est entre le ballon et sa pause au-dessus de la fiole. */
const CAPTION_RANGE = [WORD_ACTIVATE, 0.8] as const;

const pad = (n: number) => String(n).padStart(2, '0');
const titleCase = (word: string) => word.charAt(0) + word.slice(1).toLowerCase();
const gaugeTick = (index: number) => (index + WORD_ACTIVATE) / PINNED_END;

export function Manifesto() {
  const section = useRef<HTMLElement>(null);
  const fill = useRef<HTMLSpanElement>(null);
  const captions = useRef<HTMLDivElement>(null);
  const active = useLab((s) => s.activeWordIndex);

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    registerScrollPlugins();

    const update = (self: ScrollTrigger) => {
      const viewport = window.innerHeight;
      // `start` : la section entre par le bas ; son haut atteint le haut de l'écran un écran plus loin
      const progress = (self.scroll() - (self.start + viewport)) / ((viewport * MANIFESTO_VH_PER_WORD) / 100);
      scrollRuntime.manifesto = progress;
      syncPhase();
      useLab.getState().setActiveWord(activeWordIndex(progress, COUNT));
      // Écritures DOM directes : aucun rendu React pendant le défilement
      if (fill.current) fill.current.style.transform = `scaleY(${Math.min(Math.max(progress / PINNED_END, 0), 1)})`;
      if (captions.current) {
        // Masquée pendant les transitions : le mot suivant entre par le bas, là où vit la légende
        const index = activeWordIndex(progress, COUNT);
        const local = progress - index;
        // …et dès que la recette arrive (la légende remonterait sous l'en-tête)
        const shown =
          index >= 0 && (index === COUNT - 1 || local <= CAPTION_RANGE[1]) && scrollRuntime.recipe < 0.15;
        captions.current.dataset.shown = String(shown);
      }
    };

    const trigger = ScrollTrigger.create({
      trigger: element,
      start: 'top bottom',
      end: 'bottom top',
      onUpdate: update,
      onRefresh: update,
    });

    // Couleur de la jauge : celle visée par le liquide (transition CSS)
    const paint = (color: string) => element.style.setProperty('--liquid', color);
    paint(useLab.getState().targetColor);
    const unsubscribe = useLab.subscribe((s) => s.targetColor, paint);

    return () => {
      trigger.kill();
      unsubscribe();
    };
  }, []);

  return (
    <section
      id="manifeste"
      ref={section}
      aria-labelledby="manifeste-title"
      className="relative"
      style={{ height: `${SECTION_VH}vh` }}
    >
      <div className="sticky top-0 h-svh overflow-hidden">
        {/* Version texte du manifeste (les mots géants du canvas sont décoratifs) */}
        <div className="sr-only">
          <h2 id="manifeste-title" tabIndex={-1}>
            Manifeste
          </h2>
          <ol>
            {MANIFESTO_WORDS.map((word) => (
              <li key={word.text}>
                <strong>{titleCase(word.text)}</strong> : {word.line}
              </li>
            ))}
          </ol>
        </div>

        <div
          ref={captions}
          data-shown="false"
          className="manifesto-captions pointer-events-none absolute inset-x-0 bottom-0 mx-auto max-w-[1440px] px-5 pb-7 sm:px-8 sm:pb-9"
          aria-hidden="true"
        >
          <div className="relative h-36 max-w-[28rem]">
            {MANIFESTO_WORDS.map((word, index) => (
              <Caption key={word.text} active={active === index} index={pad(index + 1)} title={titleCase(word.text)} color={word.color}>
                {word.line}
              </Caption>
            ))}
          </div>
        </div>

        <ScrollGauge fill={fill} active={active} />
      </div>
    </section>
  );
}

function Caption({
  active,
  index,
  title,
  color,
  children,
}: {
  active: boolean;
  index: string;
  title: string;
  color?: string;
  children: string;
}) {
  return (
    <div data-active={active} className="manifesto-caption absolute inset-x-0 bottom-0">
      <p className="micro mb-3 flex items-center gap-2.5">
        {color && <span className="inline-block size-2 rounded-full" style={{ backgroundColor: color }} />}
        Manifeste — {index} / {pad(COUNT)}
      </p>
      <p className="font-display text-[clamp(1.25rem,2vw,1.7rem)] font-semibold leading-tight tracking-[-0.035em]">
        {title}
      </p>
      <p className="mt-2 text-[0.98rem] leading-relaxed text-[var(--fg-muted)]">{children}</p>
    </div>
  );
}

/** Jauge graduée façon burette : se remplit de la couleur du liquide au fil du manifeste. */
function ScrollGauge({ fill, active }: { fill: RefObject<HTMLSpanElement | null>; active: number }) {
  return (
    <div
      className="pointer-events-none absolute right-2 top-1/2 flex h-[38svh] -translate-y-1/2 items-stretch gap-3 sm:right-6 lg:right-8"
      aria-hidden="true"
    >
      <ol className="relative hidden w-24 lg:block">
        {MANIFESTO_WORDS.map((word, index) => (
          <li
            key={word.text}
            data-active={active === index}
            className="manifesto-gauge-label micro absolute right-0 translate-y-1/2"
            style={{ bottom: `${gaugeTick(index) * 100}%` }}
          >
            {titleCase(word.text)}
          </li>
        ))}
      </ol>
      <span className="manifesto-gauge glass relative w-2 overflow-hidden rounded-full sm:w-2.5">
        <span
          ref={fill}
          className="absolute inset-0 origin-bottom bg-[var(--liquid)] transition-[background-color] duration-[1200ms]"
          style={{ transform: 'scaleY(0)' }}
        />
        {MANIFESTO_WORDS.map((word, index) => (
          <span
            key={word.text}
            className="absolute inset-x-0 h-px bg-[var(--fg-muted)]"
            style={{ bottom: `${gaugeTick(index) * 100}%` }}
          />
        ))}
      </span>
    </div>
  );
}
