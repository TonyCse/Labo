'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import dynamic from 'next/dynamic';
import { useEffect, useRef, type CSSProperties } from 'react';
import { syncPhase } from '@/components/sections/phase';
import { trackSheen } from '@/components/ui/GlassButton';
import { contactArriveFactor, contactContentFactor } from '@/components/universe/universeTimeline';
import { readableInk } from '@/lib/oklch';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { revealForm, useContactForm } from './formReveal';
import { ContactForm } from './ContactForm';
import { BALLOON_STAGE_VH } from './variants/balloon/balloon.config';
import { CARDS_STAGE_VH } from './variants/cards/cards.config';

// Fin du parcours, après le tunnel : le ballon (`#univers`) puis les cartes (`#cartes`), scènes
// épinglées qui s'enchaînent, puis le contact (`#contact`), dont le panneau se matérialise presque sur
// place pendant la scène des cartes (le mot CONTACT formé). Partie 3D : `ContactStage` dans le canvas.

/** Scène en cours de chargement : même hauteur et même plage libre, pour que crans et ScrollTrigger restent justes. */
function StagePlaceholder({ id, vh }: { id: string; vh: number }) {
  return <section id={id} aria-hidden="true" data-free="true" style={{ height: `${vh}vh` }} />;
}

// Rendu client seulement : les scènes sont loin sous la ligne de flottaison ; le serveur ne pose que
// les emplacements
const BalloonSection = dynamic(() => import('./variants/balloon/BalloonSection'), {
  ssr: false,
  loading: () => <StagePlaceholder id="univers" vh={BALLOON_STAGE_VH} />,
});
const CardsSection = dynamic(() => import('./variants/cards/CardsSection'), {
  ssr: false,
  loading: () => <StagePlaceholder id="cartes" vh={CARDS_STAGE_VH} />,
});

export function ContactSection() {
  const section = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const reducedMotion = useLab((s) => s.reducedMotion);
  const recipeColor = useLab((s) => s.recipeColor);
  const stageVh = CARDS_STAGE_VH;

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    registerScrollPlugins();
    const html = document.documentElement;
    // Le déclencheur part avec la scène des cartes (`stageVh` plus haut) : le panneau peut apparaître
    // sur place pendant la scène (les cartes le révèlent). 0 reste « haut de la section en bas de
    // l'écran », négatif pendant la scène.
    const lead = stageVh / 100;
    const update = (self: ScrollTrigger) => {
      const progress = (self.scroll() - self.start) / window.innerHeight - lead;
      scrollRuntime.contact = progress;
      syncPhase();
      // Formulaire révélé (focus clavier, décision des cartes) : affiché d'office, dès que la scène
      // est épinglée
      const revealed = useContactForm.getState().formRevealed && progress > 0.99 - lead;
      html.toggleAttribute('data-contact-form', progress > 0.05 || revealed);
      // Le panneau ne monte pas avec la page : on compense le défilement (il reste à sa place à
      // l'écran) et il se matérialise (fondu, échelle, léger envol), puis son contenu en cascade (CSS,
      // --content). Pas de `filter: blur()` : sur ce verre (backdrop-filter SVG), chaque image du
      // flou coûtait jusqu'à 180 ms au GPU.
      const el = panel.current;
      if (el) {
        const arrive = revealed ? 1 : contactArriveFactor(progress);
        const hold = (1 - Math.min(progress, 1)) * window.innerHeight;
        el.style.opacity = arrive.toFixed(3);
        el.style.translate = `0 ${((1 - arrive) * 56 - hold).toFixed(1)}px`;
        el.style.scale = (0.96 + 0.04 * arrive).toFixed(4);
        // Invisible : ne capte pas le pointeur (la scène reste manipulable), mais reste atteignable
        // au clavier (un focus le révèle)
        el.style.pointerEvents = arrive < 0.05 ? 'none' : '';
        el.style.setProperty('--content', (revealed ? 1 : contactContentFactor(progress)).toFixed(3));
      }
    };
    const trigger = ScrollTrigger.create({
      trigger: element,
      start: `top ${100 + stageVh}%`,
      end: 'top top',
      onUpdate: update,
      onRefresh: update,
    });
    // Révélé ou caché par les cartes : fondu bref plutôt qu'un saut
    const panelEl = panel.current;
    let fadeTimer = 0;
    const unsubscribe = useContactForm.subscribe(
      (s) => s.formRevealed,
      () => {
        if (panelEl) {
          panelEl.classList.add('contact-panel--reveal');
          window.clearTimeout(fadeTimer);
          fadeTimer = window.setTimeout(() => panelEl.classList.remove('contact-panel--reveal'), 700);
        }
        update(trigger);
      },
    );
    return () => {
      window.clearTimeout(fadeTimer);
      panelEl?.classList.remove('contact-panel--reveal');
      unsubscribe();
      trigger.kill();
      scrollRuntime.contact = -1;
      html.removeAttribute('data-contact-form');
    };
  }, [stageVh]);

  return (
    <>
      <BalloonSection reducedMotion={reducedMotion} />
      <CardsSection revealForm={revealForm} reducedMotion={reducedMotion} />

      <section
        id="contact"
        ref={section}
        aria-labelledby="contact-title"
        className="contact relative flex min-h-svh items-center"
        style={
          {
            '--formula': recipeColor ?? 'var(--color-neon-cyan)',
            '--formula-ink': recipeColor ? readableInk(recipeColor) : '#0E0E12',
          } as CSSProperties
        }
      >
        <div className="mx-auto grid w-full max-w-[38rem]">
          <div
            ref={panel}
            className="contact-panel glass glass--panel glass--refract"
            data-ui
            onPointerMove={trackSheen}
            onFocus={revealForm}
          >
            <ContactForm />
          </div>
        </div>
      </section>
    </>
  );
}
