'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, type ComponentType, type CSSProperties } from 'react';
import { goToSection } from '@/components/sections/steps';
import { syncPhase } from '@/components/sections/phase';
import { trackSheen } from '@/components/ui/GlassButton';
import { contactArriveFactor, contactContentFactor } from '@/components/universe/universeTimeline';
import { readableInk } from '@/lib/oklch';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { contactEvents } from './contactEvents';
import { ContactForm } from './ContactForm';
import { initContactVariant, SWITCHER_ENABLED, useContactVariant } from './contactVariant';
import { stageProgress } from './stageScroll';
import { variantDef } from './variants/registry';
import type { ContactVariantId, ContactVariantProps } from './variants/types';
import { VariantSwitcher } from './VariantSwitcher';

// Fin du parcours, après le tunnel : la scène de la variante active (section `#univers`, épinglée)
// puis le contact (`#contact`), dont le panneau se matérialise presque sur place au fil du
// défilement. Une seule variante montée à la fois (code séparé par variante) ; le formulaire est
// commun. Partie 3D : `ContactStage` dans le canvas.

/** Scène en cours de chargement : même hauteur, pour que crans et ScrollTrigger restent justes. */
function StagePlaceholder({ id }: { id: ContactVariantId }) {
  return <section id="univers" aria-hidden="true" style={{ height: `${variantDef(id).stageVh}vh` }} />;
}

const STAGES: Partial<Record<ContactVariantId, ComponentType<ContactVariantProps>>> = {
  eyes: dynamic(() => import('./variants/eyes/UniverseSection'), { loading: () => <StagePlaceholder id="eyes" /> }),
};

const revealForm = () => useContactVariant.getState().revealForm();

export function ContactSection() {
  const section = useRef<HTMLElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const variant = useContactVariant((s) => s.variant);
  const replayKey = useContactVariant((s) => s.replayKey);
  const reducedMotion = useLab((s) => s.reducedMotion);
  const recipeColor = useLab((s) => s.recipeColor);
  const Stage = STAGES[variant] ?? STAGES.eyes!;

  const props = useMemo<ContactVariantProps>(
    () => ({ progress: stageProgress, events: contactEvents, revealForm, reducedMotion, replayKey }),
    [reducedMotion, replayKey],
  );

  // Variante de départ (URL > localStorage > yeux). Lien de démo `?contact=…#contact` : on se pose
  // au début de la scène de la variante pour jouer son intro (le lien `#contact` du menu, lui, mène
  // au formulaire).
  useEffect(() => {
    const fromUrl = initContactVariant();
    if (!fromUrl || window.location.hash !== '#contact') return;
    let raf = 0;
    let frames = 3;
    const tick = () => {
      if (--frames > 0) {
        raf = requestAnimationFrame(tick);
        return;
      }
      ScrollTrigger.refresh();
      goToSection('univers', { immediate: true });
    };
    // Après le placement initial du défilement cranté (chargement + deux images)
    const land = () => (raf = requestAnimationFrame(tick));
    if (document.readyState === 'complete') land();
    else window.addEventListener('load', land, { once: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('load', land);
    };
  }, []);

  // Changement de variante : la scène n'a plus la même hauteur, les déclencheurs se recalculent
  const previous = useRef(variant);
  useEffect(() => {
    if (previous.current === variant) return;
    previous.current = variant;
    const raf = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(raf);
  }, [variant]);

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    registerScrollPlugins();
    const html = document.documentElement;
    const update = (self: ScrollTrigger) => {
      // Départ une demi-hauteur d'écran plus tôt (`top 150%`) : 0 reste « haut de la section en bas de l'écran »
      const progress = (self.scroll() - self.start) / window.innerHeight - 0.5;
      scrollRuntime.contact = progress;
      syncPhase();
      html.toggleAttribute('data-contact-form', progress > 0.05);
      // Le panneau ne monte pas avec la page : on compense le défilement et il se matérialise
      // presque sur place (fondu, net, léger envol), puis son contenu en cascade (CSS, --content).
      // Formulaire révélé (focus clavier, choix de la variante) : affiché d'office dès son arrivée.
      const el = panel.current;
      if (el) {
        const revealed = useContactVariant.getState().formRevealed && progress >= 0;
        const arrive = revealed ? 1 : contactArriveFactor(progress);
        const hold = (1 - Math.min(Math.max(progress, 0), 1)) * window.innerHeight;
        el.style.opacity = arrive.toFixed(3);
        el.style.translate = `0 ${((1 - arrive) * 56 - hold).toFixed(1)}px`;
        el.style.scale = (0.96 + 0.04 * arrive).toFixed(4);
        el.style.filter = arrive < 0.999 ? `blur(${((1 - arrive) * 12).toFixed(2)}px)` : '';
        el.style.setProperty('--content', (revealed ? 1 : contactContentFactor(progress)).toFixed(3));
      }
    };
    const trigger = ScrollTrigger.create({
      trigger: element,
      start: 'top 150%',
      end: 'top top',
      onUpdate: update,
      onRefresh: update,
    });
    const unsubscribe = useContactVariant.subscribe(
      (s) => s.formRevealed,
      () => update(trigger),
    );
    return () => {
      unsubscribe();
      trigger.kill();
      scrollRuntime.contact = -1;
      html.removeAttribute('data-contact-form');
    };
  }, []);

  return (
    <>
      <Stage {...props} />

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
        <div className="mx-auto grid w-full max-w-[1440px] lg:grid-cols-[minmax(0,1fr)_minmax(0,38rem)]">
          <div
            ref={panel}
            className="contact-panel glass glass--panel glass--refract lg:col-start-2"
            data-ui
            onPointerMove={trackSheen}
            onFocus={revealForm}
          >
            <ContactForm />
          </div>
        </div>
      </section>

      {SWITCHER_ENABLED && <VariantSwitcher />}
    </>
  );
}
