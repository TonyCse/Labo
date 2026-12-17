'use client';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Fragment, useEffect, useRef, type CSSProperties } from 'react';
import { tunnelRuntime } from '@/components/tunnel/tunnelRuntime';
import { SHATTER_AT, T1_PAUSE, TUNNEL_END } from '@/components/tunnel/tunnelTimeline';
import { RECIPE_INGREDIENTS, TUNNEL_VH, TUNNEL_WORDS } from '@/config/experience';
import { seededRandom } from '@/lib/math';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { syncPhase } from './phase';

// Tunnel (galaxie) : section haute dont le contenu est épinglé (sticky). Son début porte la
// transition T1 (la fiole éclate, la fumée noircit puis s'ouvre : canvas) ; ensuite la caméra du
// canvas traverse les anneaux et place les grands mots au centre ; le DOM porte les textes. Chaque mot
// naît en vapeur (graisse fine, flou) puis se condense lettre par lettre jusqu'à la graisse maximale :
// chronologie GSAP en pause, scrubée par le canvas selon la distance du mot.
// Mouvement réduit ou sans WebGL : décor immobile et liste statique des mots.

/** Graisses extrêmes d'Unbounded (police variable) : vapeur → condensé. */
const WEIGHT_VAPOR = 200;
const WEIGHT_SOLID = 900;

/**
 * Condensation d'un mot : lettres dans un ordre tiré au sort, chacune passe de la vapeur (fine, floue,
 * transparente) à la graisse maximale ; l'espacement se resserre comme une nébuleuse ; la légende suit.
 */
function condenseTimeline(word: HTMLElement, seed: number) {
  const text = word.querySelector<HTMLElement>('.tunnel-word__text');
  const note = word.querySelector<HTMLElement>('.tunnel-word__note');
  const chars = Array.from(word.querySelectorAll<HTMLElement>('.tunnel-word__char'));
  const random = seededRandom(seed);
  const order = chars.map((char) => ({ char, key: random() })).sort((a, b) => a.key - b.key);
  const timeline = gsap.timeline({ paused: true, defaults: { ease: 'none' } });
  const span = 0.62;
  const step = order.length > 1 ? span / (order.length - 1) : 0;
  if (text) timeline.fromTo(text, { letterSpacing: '0.34em' }, { letterSpacing: '-0.035em', duration: 1, ease: 'power2.out' }, 0);
  order.forEach(({ char }, i) => {
    timeline.fromTo(
      char,
      { fontVariationSettings: `'wght' ${WEIGHT_VAPOR}`, opacity: 0.5, filter: 'blur(7px)', yPercent: 8 },
      {
        fontVariationSettings: `'wght' ${WEIGHT_SOLID}`,
        opacity: 1,
        filter: 'blur(0px)',
        yPercent: 0,
        duration: 1 - span,
        ease: 'power1.inOut',
      },
      i * step,
    );
  });
  if (note) timeline.fromTo(note, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.25, ease: 'power2.out' }, 0.75);
  return timeline;
}

/** Fin de la fumée de T1 (écrans), pause comprise : les textes du tunnel paraissent. */
const SMOKE_STAGE_END = 1.75 + T1_PAUSE;

type Stage = 'smoke' | 'intro' | 'travel' | 'end';

export function TunnelSection() {
  const section = useRef<HTMLElement>(null);
  const words = useRef<(HTMLDivElement | null)[]>([]);
  const recipeColor = useLab((s) => s.recipeColor);
  const burst = useLab((s) => s.recipeBurst);
  const reducedMotion = useLab((s) => s.reducedMotion);
  const webgl = useLab((s) => s.webgl);
  const staticWords = reducedMotion || webgl === false;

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
      // T1 : la fiole éclate, sa formule se fige (composée d'elle-même si la recette est incomplète)
      if (progress >= SHATTER_AT && !lab.recipeColor) lab.finishRecipe(lab.recipe.length < RECIPE_INGREDIENTS.length);
      // Écritures DOM directes : aucun rendu React pendant le défilement
      const next: Stage =
        progress >= TUNNEL_END - 0.75
          ? 'end'
          : progress > SMOKE_STAGE_END + 1
            ? 'travel'
            : progress > SMOKE_STAGE_END
              ? 'intro'
              : 'smoke';
      if (next !== stage) {
        stage = next;
        element.dataset.stage = next;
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

  // Mots : enregistrés pour le canvas avec leur chronologie de condensation (en pause)
  useEffect(() => {
    const elements = words.current;
    const timelines = elements.map((el, i) => (el ? condenseTimeline(el, 17 + i * 31) : null));
    tunnelRuntime.words = elements;
    tunnelRuntime.timelines = timelines;
    return () => {
      timelines.forEach((timeline) => timeline?.kill());
      tunnelRuntime.words = [];
      tunnelRuntime.timelines = [];
    };
  }, []);

  return (
    <section
      id="tunnel"
      ref={section}
      aria-labelledby="tunnel-title"
      data-stage="smoke"
      data-static={staticWords}
      className="tunnel relative"
      style={{ height: `${TUNNEL_VH}vh`, '--formula': recipeColor ?? 'var(--color-neon-cyan)' } as CSSProperties}
    >
      <div className="sticky top-0 h-svh min-h-[560px] overflow-hidden">
        {/* Les mots en texte : liste statique (mouvement réduit, sans WebGL) ou réservée aux lecteurs d'écran */}
        <ul className="tunnel-list" aria-label="Nos métiers">
          {TUNNEL_WORDS.map((word) => (
            <li key={word.text} className="tunnel-pill glass">
              <span className="tunnel-pill__content">
                <span className="micro">{word.note}</span>
                <span className="tunnel-pill__word font-display">{word.text}</span>
              </span>
            </li>
          ))}
        </ul>

        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto flex max-w-[1440px] flex-col gap-5 px-5 pb-7 sm:px-8 sm:pb-9 lg:flex-row lg:items-end lg:justify-between"
        >
          <div className="grid max-w-[34rem]">
            <div className="tunnel-intro [grid-area:1/1]">
              <h2
                id="tunnel-title"
                tabIndex={-1}
                className="font-display text-[clamp(1.55rem,3.6vw,3rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-balance"
              >
                Entrez dans la réaction.
              </h2>
              <p className="mt-4 hidden max-w-[27rem] text-base lg:text-lg leading-relaxed text-[var(--fg-muted)] sm:block">
                {burst ? 'Votre formule a tout fait exploser.' : 'La fiole n’a pas tenu.'} Nos métiers apparaissent en
                chemin, jusqu’à la lumière.
              </p>
            </div>
            <div className="tunnel-end [grid-area:1/1]">
              <h3 className="font-display text-[clamp(1.45rem,3.2vw,2.6rem)] font-semibold leading-[1.06] tracking-[-0.045em] text-balance">
                La lumière s’ouvre.
              </h3>
              <p className="mt-3 hidden max-w-[27rem] text-base lg:text-lg leading-relaxed text-[var(--fg-muted)] sm:block">
                Un nouvel univers vous attend de l’autre côté.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Grands mots au centre (décor : la liste ci-dessus porte le texte) ; une lettre par span pour la
          condensation, un groupe insécable par mot pour les retours à la ligne */}
      <div className="tunnel-words" aria-hidden="true" hidden={staticWords}>
        {TUNNEL_WORDS.map((word, index) => (
          <div
            key={word.text}
            ref={(el) => {
              words.current[index] = el;
            }}
            className="tunnel-word"
          >
            <span className="tunnel-word__text font-display">
              {word.text.split(' ').map((part, p) => (
                <Fragment key={p}>
                  {p > 0 && ' '}
                  <span className="tunnel-word__part">
                    {Array.from(part).map((char, c) => (
                      <span key={c} className="tunnel-word__char">
                        {char}
                      </span>
                    ))}
                  </span>
                </Fragment>
              ))}
            </span>
            <span className="tunnel-word__note micro">{word.note}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
