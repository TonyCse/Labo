'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, type ComponentType, type CSSProperties } from 'react';
import { goToSection } from '@/components/sections/steps';
import { syncPhase } from '@/components/sections/phase';
import { trackSheen } from '@/components/ui/GlassButton';
import { contactArriveFactor, contactContentFactor } from '@/components/universe/universeTimeline';
import { mixOklch, readableInk } from '@/lib/oklch';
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
  const def = variantDef(id);
  // Plage libre déclarée dès l'emplacement : les crans calculés pendant le chargement restent justes
  return (
    <section id="univers" aria-hidden="true" data-free={def.free || undefined} style={{ height: `${def.stageVh}vh` }} />
  );
}

// Rendu client seulement : la scène est loin sous la ligne de flottaison et la variante n'est connue
// qu'au client (URL, localStorage) ; le serveur ne pose que l'emplacement (pas de préchargement inutile)
const STAGES: Partial<Record<ContactVariantId, ComponentType<ContactVariantProps>>> = {
  eyes: dynamic(() => import('./variants/eyes/UniverseSection'), {
    ssr: false,
    loading: () => <StagePlaceholder id="eyes" />,
  }),
  balloon: dynamic(() => import('./variants/balloon/BalloonSection'), {
    ssr: false,
    loading: () => <StagePlaceholder id="balloon" />,
  }),
  cards: dynamic(() => import('./variants/cards/CardsSection'), {
    ssr: false,
    loading: () => <StagePlaceholder id="cards" />,
  }),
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
  const def = variantDef(variant);
  const stageVh = def.stageVh;
  const centered = def.panel === 'center';
  // Verre du panneau teinté par la variante (ballon : rose), mélangé au verre clair ou sombre
  const tint = def.tint?.();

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
    // Le déclencheur part avec la scène de la variante (`stageVh` plus haut) : le panneau peut
    // apparaître sur place pendant la scène (la variante le révèle). 0 reste « haut de la section en
    // bas de l'écran », négatif pendant la scène.
    const lead = stageVh / 100;
    const update = (self: ScrollTrigger) => {
      const progress = (self.scroll() - self.start) / window.innerHeight - lead;
      scrollRuntime.contact = progress;
      syncPhase();
      // Formulaire révélé (focus clavier, décision de la variante) : affiché d'office, dès que la
      // scène est épinglée
      const revealed = useContactVariant.getState().formRevealed && progress > 0.99 - lead;
      html.toggleAttribute('data-contact-form', progress > 0.05 || revealed);
      // Le panneau ne monte pas avec la page : on compense le défilement (il reste à sa place à
      // l'écran) et il se matérialise (fondu, net, léger envol), puis son contenu en cascade (CSS,
      // --content).
      const el = panel.current;
      if (el) {
        const arrive = revealed ? 1 : contactArriveFactor(progress);
        const hold = (1 - Math.min(progress, 1)) * window.innerHeight;
        el.style.opacity = arrive.toFixed(3);
        el.style.translate = `0 ${((1 - arrive) * 56 - hold).toFixed(1)}px`;
        el.style.scale = (0.96 + 0.04 * arrive).toFixed(4);
        el.style.filter = arrive < 0.999 ? `blur(${((1 - arrive) * 12).toFixed(2)}px)` : '';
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
    // Révélé ou caché par la variante : fondu bref plutôt qu'un saut
    const panelEl = panel.current;
    let fadeTimer = 0;
    const unsubscribe = useContactVariant.subscribe(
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
      <Stage {...props} />

      <section
        id="contact"
        ref={section}
        aria-labelledby="contact-title"
        data-variant={variant}
        className="contact relative flex min-h-svh items-center"
        style={
          {
            '--formula': recipeColor ?? 'var(--color-neon-cyan)',
            '--formula-ink': recipeColor ? readableInk(recipeColor) : '#0E0E12',
            ...(tint ? { '--panel-tint': tint, '--panel-tint-soft': mixOklch([tint, '#ffffff'], [0.32, 0.68]) } : {}),
          } as CSSProperties
        }
      >
        <div
          className={
            centered
              ? 'mx-auto grid w-full max-w-[38rem]'
              : 'mx-auto grid w-full max-w-[1440px] lg:grid-cols-[minmax(0,1fr)_minmax(0,38rem)]'
          }
        >
          <div
            ref={panel}
            className={`contact-panel glass glass--panel glass--refract ${centered ? '' : 'lg:col-start-2'} ${tint ? 'contact-panel--tinted' : ''}`}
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
