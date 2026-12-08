'use client';

import gsap from 'gsap';
import { Draggable } from 'gsap/Draggable';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { flaskScreen, isOverFlask } from '@/components/canvas/viewRuntime';
import { GlassButton, trackSheen } from '@/components/ui/GlassButton';
import { RECIPE_INGREDIENTS } from '@/config/experience';
import { formulaName, mixOklch, readableInk } from '@/lib/oklch';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { syncPhase } from './phase';

// Recette (scène 3) : ingrédients DOM en verre, déplaçables (GSAP Draggable) ou activables
// (clic, tap, Entrée). Déposé sur la fiole, l'ingrédient est aspiré par le col ; le canvas
// prend le relais (goutte, éclaboussure) puis le store mélange les couleurs en OKLCH.

type RecipeIngredient = (typeof RECIPE_INGREDIENTS)[number];

const TOTAL = RECIPE_INGREDIENTS.length;
const pad = (n: number) => String(n).padStart(2, '0');

let draggableRegistered = false;
function registerDraggable() {
  if (draggableRegistered) return;
  gsap.registerPlugin(Draggable);
  draggableRegistered = true;
}

/** Coordonnées écran d'un événement de pointeur (souris, stylet ou toucher). */
function clientPoint(event: Event): { x: number; y: number } {
  if (typeof TouchEvent !== 'undefined' && event instanceof TouchEvent) {
    const touch = event.changedTouches[0];
    return { x: touch.clientX, y: touch.clientY };
  }
  const pointer = event as PointerEvent;
  return { x: pointer.clientX, y: pointer.clientY };
}

/** Appui long (ms) qui saisit un ingrédient au toucher ; au-delà de ce glissé (px), c'est un défilement. */
const HOLD_DELAY = 250;
const HOLD_SLOP = 8;

const isTouch = (event: Event) =>
  (typeof TouchEvent !== 'undefined' && event instanceof TouchEvent) || (event as PointerEvent).pointerType === 'touch';

export function Recipe() {
  const section = useRef<HTMLElement>(null);
  const shelf = useRef<HTMLUListElement>(null);
  const finishButton = useRef<HTMLButtonElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const recipe = useLab((s) => s.recipe);
  const mixed = useLab((s) => s.mixed);
  const recipeColor = useLab((s) => s.recipeColor);
  const active = useLab((s) => s.phase === 'recipe');
  const [announcement, setAnnouncement] = useState('');

  const done = recipeColor !== null;
  const mix = useMemo(() => {
    if (recipeColor) return recipeColor;
    const colors = recipe.slice(0, mixed).map((item) => item.color);
    return colors.length > 0 ? mixOklch(colors) : null;
  }, [recipe, mixed, recipeColor]);
  const name = mix ? formulaName(mix) : 'Eau claire';
  const ingredientsLabel = recipe
    .slice(0, mixed)
    .map((item) => item.label)
    .join(' + ');
  const code = recipe.map((item) => RECIPE_INGREDIENTS.findIndex((i) => i.id === item.id) + 1).join('');

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    registerScrollPlugins();

    // Bas du ballon (px) : place des ingrédients sous la fiole sur petit écran
    const placeShelf = () => {
      if (flaskScreen.valid) element.style.setProperty('--flask-bottom', `${Math.round(flaskScreen.y + flaskScreen.radius)}px`);
    };
    // Ballon dans le repère de la section : la note du chimiste reste collée à la fiole
    const flask = { x: NaN, y: NaN, r: NaN };
    const placeNote = () => {
      if (!flaskScreen.valid) return;
      const x = Math.round(flaskScreen.x);
      const y = Math.round(flaskScreen.y - element.getBoundingClientRect().top);
      const r = Math.round(flaskScreen.radius);
      if (x === flask.x && y === flask.y && r === flask.r) return;
      Object.assign(flask, { x, y, r });
      element.style.setProperty('--fx', `${x}px`);
      element.style.setProperty('--fy', `${y}px`);
      element.style.setProperty('--fr', `${r}px`);
      // Échelle de la flèche sur petit écran (rayon de référence : 113px, un téléphone de 390×844)
      element.style.setProperty('--fk', Math.min(Math.max(r / 113, 0.7), 1.3).toFixed(3));
    };
    let frame = 0;
    const follow = () => {
      placeNote();
      frame = requestAnimationFrame(follow);
    };
    // Suivi à chaque image, seulement pendant la recette
    const offPhase = useLab.subscribe(
      (s) => s.phase === 'recipe',
      (on) => {
        cancelAnimationFrame(frame);
        if (on) follow();
      },
      { fireImmediately: true },
    );
    const update = (self: ScrollTrigger) => {
      scrollRuntime.recipe = (self.scroll() - self.start) / window.innerHeight;
      syncPhase();
      placeShelf();
    };
    const trigger = ScrollTrigger.create({
      trigger: element,
      start: 'top bottom',
      end: 'bottom bottom',
      onUpdate: update,
      onRefresh: update,
    });
    // Sortie vers le tunnel : les textes s'effacent avant que la trouée de l'explosion ne s'ouvre
    const leave = ScrollTrigger.create({
      trigger: element,
      start: 'top top',
      end: 'bottom top',
      onUpdate: (self) => {
        element.style.setProperty('--leave', self.progress.toFixed(3));
        const left = String(self.progress > 0.4);
        if (element.dataset.left !== left) element.dataset.left = left;
      },
    });
    const offIntro = useLab.subscribe((s) => s.introDone, placeShelf);
    return () => {
      trigger.kill();
      leave.kill();
      offIntro();
      offPhase();
      cancelAnimationFrame(frame);
      scrollRuntime.recipe = -1;
    };
  }, []);

  /** Après un versement au clavier, le focus passe à l'ingrédient suivant (ou au bouton final). */
  const onPoured = (ingredient: RecipeIngredient, hadFocus: boolean) => {
    setAnnouncement(`${ingredient.label} versé dans la fiole.`);
    if (!hadFocus) return;
    const from = RECIPE_INGREDIENTS.findIndex((item) => item.id === ingredient.id);
    requestAnimationFrame(() => {
      const remaining = Array.from(shelf.current?.querySelectorAll<HTMLLIElement>('li[data-poured="false"]') ?? []);
      const next = remaining.find((li) => Number(li.dataset.index) > from) ?? remaining[0];
      (next?.querySelector('button') ?? finishButton.current)?.focus();
    });
  };

  const finish = () => {
    const lab = useLab.getState();
    lab.finishRecipe();
    const color = useLab.getState().recipeColor;
    if (!color) return;
    setAnnouncement(`Formule validée : ${formulaName(color)}. Réaction en chaîne : le tunnel est ouvert.`);
    // Le bouton disparaît : le focus passe au titre du résultat. L'explosion joue sur place ;
    // le geste suivant (ou « Entrer dans le tunnel ») plonge dans le tunnel.
    requestAnimationFrame(() => title.current?.focus({ preventScroll: true }));
  };

  const reset = () => {
    useLab.getState().resetRecipe();
    setAnnouncement('Fiole vidée : retour à l’eau claire.');
  };

  return (
    <section
      id="recette"
      ref={section}
      aria-labelledby="recette-title"
      data-active={active}
      data-done={done}
      className="recipe relative h-svh min-h-[620px]"
      style={{ '--mix': mix ?? 'transparent', '--mix-ink': mix ? readableInk(mix) : 'var(--fg)' } as CSSProperties}
    >
      <p id="recette-aide" className="sr-only">
        Activez un ingrédient pour le verser dans la fiole, ou glissez-le jusqu’à elle (au toucher : appui long, puis
        glisser). Chaque ingrédient change la couleur du mélange.
      </p>
      <ul ref={shelf} className="recipe-shelf" aria-label="Ingrédients" aria-describedby="recette-aide">
        {RECIPE_INGREDIENTS.map((ingredient, index) => {
          const poured = recipe.some((item) => item.id === ingredient.id);
          return (
            <li
              key={ingredient.id}
              className="recipe-slot"
              data-side={ingredient.side}
              data-index={index}
              data-poured={poured}
              style={{ '--x': `${ingredient.x}%`, '--y': `${ingredient.y}%`, '--i': index } as CSSProperties}
            >
              <IngredientPill
                ingredient={ingredient}
                index={index}
                poured={poured}
                disabled={done || poured}
                onPoured={onPoured}
              />
            </li>
          );
        })}
      </ul>

      <ChemistNote />

      <div className="recipe-copy pointer-events-none absolute inset-x-0 bottom-0 mx-auto flex max-w-[1440px] flex-col gap-5 px-5 pb-7 sm:px-8 sm:pb-9 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-[34rem]">
          <h2
            id="recette-title"
            ref={title}
            tabIndex={-1}
            className="font-display text-[clamp(1.55rem,3.6vw,3rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-balance"
          >
            {done ? 'Formule validée.' : 'Composez votre formule.'}
          </h2>
          <p className="mt-4 hidden max-w-[27rem] text-[0.98rem] leading-relaxed text-[var(--fg-muted)] sm:block sm:text-[1.05rem]">
            {done
              ? 'Sa couleur teinte désormais toute l’expérience. Attention : ça réagit.'
              : 'Glissez les ingrédients dans la fiole : chaque dose change la réaction.'}
          </p>
        </div>

        <div className="pointer-events-auto flex flex-col items-start gap-3 lg:items-end" data-ui>
          <p className="micro flex items-center gap-2.5">
            <span className="recipe-swatch" aria-hidden="true" />
            <span>
              {done ? `Formule n° ${code}` : `Mélange ${pad(mixed)} / ${pad(TOTAL)}`} —{' '}
              <span className="text-[var(--fg)]">{name}</span>
            </span>
          </p>
          <p className="micro hidden sm:block">
            {ingredientsLabel ? `${ingredientsLabel} · ${mix?.toUpperCase()}` : 'Aucun ingrédient · pH 7,0'}
          </p>
          <div className="flex flex-wrap gap-2">
            {done ? (
              <>
                <GlassButton refract onClick={reset}>
                  Recommencer
                </GlassButton>
                <a href="#tunnel" className="glass glass--pill glass-button" onPointerMove={trackSheen}>
                  Entrer dans le tunnel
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
              </>
            ) : (
              <>
                <GlassButton refract onClick={reset} disabled={recipe.length === 0}>
                  Vider
                </GlassButton>
                <button
                  ref={finishButton}
                  type="button"
                  className="recipe-finish glass glass--pill glass-button"
                  data-ready={mixed > 0}
                  disabled={mixed === 0}
                  onClick={finish}
                >
                  J’ai fini mon expérience
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </section>
  );
}

/**
 * Note manuscrite du chimiste, penchée, avec sa flèche de carnet vers la fiole. Décorative : la
 * consigne est lue par `#recette-aide`. Elle s'écrit (texte puis flèche) à l'arrivée sur la recette.
 */
function ChemistNote() {
  const stroke = {
    fill: 'none',
    stroke: 'currentColor',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  return (
    <div className="recipe-note" aria-hidden="true">
      <div className="recipe-note__body">
        {/* Grand écran : la note à droite du ballon, la flèche part vers la gauche */}
        <svg className="recipe-note__arrow recipe-note__arrow--side" viewBox="0 0 120 72" {...stroke}>
          <path className="recipe-note__stroke" pathLength={1} d="M114 58C96 67 71 66 65 51C60 37 81 31 81 45C81 59 47 59 11 17" />
          <path className="recipe-note__head" pathLength={1} d="M23 18.5 11 16.5 13.5 28.5" />
        </svg>
        {/* Petit écran : la note au-dessus, à gauche du col, la flèche descend vers l'épaule */}
        <svg className="recipe-note__arrow recipe-note__arrow--down" viewBox="0 0 70 100" {...stroke}>
          <path className="recipe-note__stroke" pathLength={1} d="M12 5C5 30 16 50 34 56C50 61 50 44 38 46C24 49 34 78 60 92" />
          <path className="recipe-note__head" pathLength={1} d="M48.5 93 60 92 54 82.5" />
        </svg>
        <p className="recipe-note__text">
          <span className="recipe-note__line">Glissez les éléments</span>
          <span className="recipe-note__line">
            dans{' '}
            <span className="recipe-note__mark">
              la fiole !
              <svg viewBox="0 0 100 12" preserveAspectRatio="none" {...stroke}>
                <path className="recipe-note__stroke" pathLength={1} d="M3 8C20 3 36 11 53 6S83 3 97 7" />
              </svg>
            </span>
          </span>
          <span className="recipe-note__line recipe-note__touch">(appui long)</span>
        </p>
      </div>
    </div>
  );
}

function IngredientPill({
  ingredient,
  index,
  poured,
  disabled,
  onPoured,
}: {
  ingredient: RecipeIngredient;
  index: number;
  poured: boolean;
  disabled: boolean;
  onPoured: (ingredient: RecipeIngredient, hadFocus: boolean) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const draggable = useRef<Draggable | null>(null);
  const dragged = useRef(false);
  const pouring = useRef(false);
  const callback = useRef(onPoured);
  useEffect(() => {
    callback.current = onPoured;
  });

  /** Aspiration par le col, puis relais au store (goutte dans le canvas). */
  const pour = () => {
    const el = button.current;
    const lab = useLab.getState();
    if (!el || pouring.current || lab.recipeColor || lab.recipe.some((item) => item.id === ingredient.id)) return;
    pouring.current = true;
    draggable.current?.disable();
    const hadFocus = document.activeElement === el;
    const instant = lab.reducedMotion || !flaskScreen.valid;
    const complete = () => {
      useLab.getState().pourIngredient({ id: ingredient.id, label: ingredient.label, color: ingredient.color }, instant);
      callback.current(ingredient, hadFocus);
    };
    if (lab.reducedMotion) {
      gsap.to(el, { opacity: 0, duration: 0.2, onComplete: complete });
      return;
    }
    const rect = el.getBoundingClientRect();
    const dx = (flaskScreen.valid ? flaskScreen.mouthX : window.innerWidth / 2) - (rect.left + rect.width / 2);
    const dy = (flaskScreen.valid ? flaskScreen.mouthY : window.innerHeight / 2) - (rect.top + rect.height / 2);
    gsap
      .timeline({ onComplete: complete })
      .to(el, { scale: 1.06, duration: 0.12, ease: 'power2.out' }, 0)
      .to(el, { x: `+=${dx}`, duration: 0.5, ease: 'power2.in' }, 0.08)
      .to(el, { y: `+=${dy}`, duration: 0.5, ease: 'power3.in' }, 0.08)
      .to(el, { scale: 0.14, rotation: dx > 0 ? 14 : -14, duration: 0.5, ease: 'power1.in' }, 0.08)
      .to(el, { opacity: 0, duration: 0.12, ease: 'none' }, 0.46);
  };
  const pourRef = useRef(pour);
  useEffect(() => {
    pourRef.current = pour;
  });

  useEffect(() => {
    const el = button.current;
    if (!el) return;
    registerDraggable();
    const html = document.documentElement;
    let touch = false;
    const [instance] = Draggable.create(el, {
      type: 'x,y',
      dragClickables: true,
      minimumMovement: 6,
      onPress: (event: Event) => {
        touch = isTouch(event);
        dragged.current = false;
      },
      onDragStart: () => {
        dragged.current = true;
        el.dataset.dragging = 'true';
        html.dataset.pouring = 'true';
      },
      onDrag: (event: Event) => {
        const { x, y } = clientPoint(event);
        const over = isOverFlask(x, y);
        el.dataset.over = String(over);
        // Au toucher, pas de survol R3F : l'ébullition signale la zone de dépôt
        if (touch) useLab.getState().setHovered(over);
      },
      onRelease: (event: Event) => {
        if (!dragged.current) return;
        el.dataset.dragging = 'false';
        el.dataset.over = 'false';
        delete html.dataset.pouring;
        if (touch) useLab.getState().setHovered(false);
        const { x, y } = clientPoint(event);
        if (isOverFlask(x, y)) pourRef.current();
        else gsap.to(el, { x: 0, y: 0, rotation: 0, duration: 0.8, ease: 'elastic.out(1, 0.55)' });
        // Le clic natif qui suit un glisser est ignoré
        window.setTimeout(() => (dragged.current = false), 0);
      },
    });
    draggable.current = instance;

    // Au toucher, un glissé change de scène (défilement cranté) : l'ingrédient ne se saisit
    // qu'après un appui long, puis se glisse. Souris et stylet : glisser-déposer direct.
    let hold = 0;
    let press: PointerEvent | null = null;
    const cancelHold = () => {
      window.clearTimeout(hold);
      press = null;
    };
    const onPointerDown = (event: PointerEvent) => {
      cancelHold();
      if (event.pointerType !== 'touch') {
        if (!pouring.current && !instance.enabled()) instance.enable();
        return;
      }
      // Avant Draggable (phase de capture) : il ne voit pas l'appui
      if (instance.enabled()) instance.disable();
      if (pouring.current || el.disabled) return;
      press = event;
      hold = window.setTimeout(() => {
        const start = press;
        press = null;
        if (!start) return;
        html.dataset.pouring = 'true';
        navigator.vibrate?.(12);
        instance.enable();
        instance.startDrag(start);
      }, HOLD_DELAY);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (press && Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) > HOLD_SLOP) cancelHold();
    };
    const preventMenu = (event: Event) => event.preventDefault();
    el.addEventListener('pointerdown', onPointerDown, true);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', cancelHold);
    el.addEventListener('pointercancel', cancelHold);
    el.addEventListener('contextmenu', preventMenu);
    return () => {
      cancelHold();
      el.removeEventListener('pointerdown', onPointerDown, true);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', cancelHold);
      el.removeEventListener('pointercancel', cancelHold);
      el.removeEventListener('contextmenu', preventMenu);
      instance.kill();
      draggable.current = null;
      delete html.dataset.pouring;
    };
  }, []);

  // Fiole vidée : l'ingrédient revient sur l'étagère
  useEffect(() => {
    const el = button.current;
    if (poured || !el || !pouring.current) return;
    pouring.current = false;
    gsap.killTweensOf(el);
    gsap.set(el, { x: 0, y: 0, rotation: 0, scale: 0.6, opacity: 0 });
    gsap.to(el, { scale: 1, opacity: 1, duration: 0.7, delay: 0.15 + index * 0.06, ease: 'back.out(1.8)' });
    draggable.current?.enable().update();
  }, [poured, index]);

  return (
    <button
      ref={button}
      type="button"
      className="recipe-ingredient glass"
      style={{ '--dose': ingredient.color } as CSSProperties}
      disabled={disabled}
      aria-label={`Verser ${ingredient.label} (${ingredient.role}) dans la fiole`}
      onPointerMove={trackSheen}
      onClick={() => {
        if (!dragged.current) pour();
      }}
    >
      <span className="recipe-ingredient__dose" aria-hidden="true" />
      <span className="flex flex-col items-start" aria-hidden="true">
        <span className="micro">
          {pad(index + 1)} — {ingredient.role}
        </span>
        <span className="recipe-ingredient__label font-display">{ingredient.label}</span>
      </span>
    </button>
  );
}
