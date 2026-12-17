import gsap from 'gsap';
import type Lenis from 'lenis';
import { T1_LAND } from '@/components/tunnel/tunnelTimeline';
import { WORD_HOLD_END, WORD_POP } from '@/components/words/wordTimeline';
import { MANIFESTO_VH_PER_WORD, MANIFESTO_WORDS } from '@/config/experience';
import { easeInOutCubic } from '@/lib/math';
import { easeInOutSine, getLenis, setVirtualScrollFilter, type VirtualScrollData } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';

// Défilement cranté. Un geste (molette, pavé tactile, glissé, clavier) = un cran : la page glisse
// jusqu'à la scène suivante et s'y pose. L'introduction (de l'accueil au dernier mot posé du
// manifeste) et le voyage (de la fumée noire de T1, en passant par le tunnel et le ballon, jusqu'à la
// fin des cartes) se parcourent librement ; dépasser leurs bornes mène au cran voisin. Le geste qui
// quitte la recette joue T1 (la fiole éclate) pendant la transition, jusqu'à la fumée noire.
// Pendant une transition les gestes sont ignorés, et la traîne d'inertie d'un pavé tactile ne
// compte pas comme un nouveau geste. Menu et liens : saut
// direct (fondu au-delà d'un cran). Champ de saisie actif : défilement natif (clavier virtuel).
// Jauge de droite saisie (`beginScrub` / `scrubTo` / `endScrub`) : la page suit le point sans cran,
// puis se pose sur le cran le plus proche au relâchement (sur place dans une plage libre).
// Lenis verrouillé (`lock`) bloque molette et toucher sans gêner le défilement programmé.

type StopKind = 'intro' | 'recipe' | 'journey' | 'contact' | 'footer';
type Cause = 'gesture' | 'key' | 'link' | 'focus' | 'align';

interface Stop {
  kind: StopKind;
  /** Plage de défilement (px) : cran fixe si start = end, défilement libre à l'intérieur sinon. */
  start: number;
  end: number;
  /** Titre qui reçoit le focus à l'arrivée (clavier, liens). */
  title: string | null;
  /** Transition depuis le cran précédent : durée (s) et courbe. */
  duration: number;
  easing: (t: number) => number;
  /** Repères d'une plage libre (sections qu'elle contient) : position et titre visés par un lien. */
  marks?: Record<string, Mark>;
  /** Lissage de la molette (lerp de Lenis) dans la plage libre ; celui par défaut sinon. */
  lerp?: number;
}

interface Mark {
  y: number;
  title: string;
}

/** Mot posé au-dessus de la fiole : milieu de sa pause (progression locale du mot). */
const WORD_REST = (WORD_POP + WORD_HOLD_END) / 2;
/** Dépassement toléré (écrans) hors d'une plage libre avant de passer au cran voisin (toucher). */
const FREE_MARGIN = 0.12;
/** Au-delà de ce trajet (écrans), un saut passe par le fondu plutôt que par le défilement. */
const FAR_SCREENS = 3.2;
/** Recalage sur un cran (défilement natif : barre, recherche, sortie d'un champ). */
const ALIGN_DURATION = 0.6;
/** Jauge saisie : lissage du suivi (lerp de Lenis), la page rejoint le point en douceur. */
const SCRUB_LERP = 0.14;

/** Champs qui ouvrent un clavier : pendant la saisie, le défilement redevient natif. */
const TEXT_FIELD =
  'input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=reset]), textarea, select, [contenteditable=""], [contenteditable="true"]';
/** Cibles où Espace a déjà un rôle (activer, cocher, écrire). */
const SPACE_OWNER =
  'input, textarea, select, button, summary, [contenteditable=""], [contenteditable="true"], [role=button], [role=checkbox], [role=radio], [role=switch], [role=option], [role=menuitem], [role=tab]';
/** Cibles où les flèches ont déjà un rôle (curseur, groupe de boutons radio, liste). */
const ARROW_OWNER =
  'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role=slider], [role=spinbutton], [role=radio], [role=listbox], [role=option], [role=menu], [role=menuitem], [role=tablist], [role=tab]';

/** Section → cran (accueil et manifeste partagent l'introduction ; repères : `marks`). */
const SECTION_STOP: Record<string, StopKind> = {
  top: 'intro',
  manifeste: 'intro',
  recette: 'recipe',
  tunnel: 'journey',
  univers: 'journey',
  cartes: 'journey',
  contact: 'contact',
};

const clamp = (x: number, min: number, max: number) => Math.min(Math.max(x, min), max);
const isFree = (stop: Stop) => stop.end - stop.start > 2;
const matches = (target: EventTarget | null, selector: string) =>
  target instanceof Element && target.closest(selector) !== null;

/** Crans de la page, mesurés dans le DOM (mêmes conventions que les ScrollTrigger des sections). */
function buildStops(): Stop[] {
  const vh = window.innerHeight;
  const max = Math.max(document.documentElement.scrollHeight - vh, 0);
  const tuning = useTuning.getState().steps;
  const list: Stop[] = [];
  const add = (
    kind: StopKind,
    start: number,
    end: number,
    title: string | null,
    duration: number,
    extra: Partial<Pick<Stop, 'easing' | 'marks' | 'lerp'>> = {},
  ) => {
    const from = clamp(start, 0, max);
    list.push({ kind, start: from, end: clamp(end, from, max), title, duration, easing: easeInOutCubic, ...extra });
  };
  const section = (id: string) => {
    const element = document.getElementById(id);
    return element ? { top: element.getBoundingClientRect().top + window.scrollY, height: element.offsetHeight } : null;
  };

  // Introduction libre : de l'accueil au dernier mot posé du manifeste (aucun cran sur les mots)
  const manifesto = section('manifeste');
  const wordY = (index: number) =>
    manifesto ? manifesto.top + ((index + WORD_REST) * vh * MANIFESTO_VH_PER_WORD) / 100 : 0;
  add('intro', 0, wordY(MANIFESTO_WORDS.length - 1), 'hero-title', tuning.intro, {
    marks: {
      top: { y: 0, title: 'hero-title' },
      // Lien vers le manifeste : son premier mot posé
      ...(manifesto ? { manifeste: { y: wordY(0), title: 'manifeste-title' } } : {}),
    },
    lerp: tuning.introLerp,
  });
  // Recette et contact plus hauts que l'écran (petits écrans) : défilement libre dans la section
  const recipe = section('recette');
  if (recipe) add('recipe', recipe.top, recipe.top + recipe.height - vh, 'recette-title', tuning.recipe);
  // Voyage libre : de la fumée noire de T1 (le cran y arrive depuis la recette, le bris joué pendant la
  // transition) jusqu'à la fin des cartes ; repères `tunnel`, `univers` (ballon) et `cartes`
  const tunnel = section('tunnel');
  const universe = section('univers');
  const cards = section('cartes');
  if (tunnel) {
    const start = tunnel.top - vh + T1_LAND * vh;
    const last = cards ?? universe ?? tunnel;
    add('journey', start, last.top + last.height - vh, 'tunnel-title', tuning.journey, {
      easing: easeInOutSine,
      marks: {
        tunnel: { y: start, title: 'tunnel-title' },
        ...(universe ? { univers: { y: universe.top, title: 'univers-title' } } : {}),
        ...(cards ? { cartes: { y: cards.top, title: 'cartes-title' } } : {}),
      },
    });
  }
  const contact = section('contact');
  // Le panneau du contact se matérialise pendant la transition (courbe douce, cf. contact/ContactSection)
  if (contact) {
    add('contact', contact.top, contact.top + contact.height - vh, 'contact-title', tuning.contact, {
      easing: easeInOutSine,
    });
  }
  add('footer', max, max, null, tuning.footer);
  // Crans confondus (pied de page déjà visible depuis le contact…) : on garde le premier
  return list.filter((stop, index) => index === 0 || stop.start > list[index - 1].end + 2);
}

/** Commandes du défilement cranté en cours (posées par `initSteps`). */
let api: {
  goTo: (id: string, immediate: boolean) => boolean;
  beginScrub: () => void;
  scrubTo: (y: number) => void;
  endScrub: () => void;
} | null = null;

/**
 * Va à une section (lien profond, « Rejouer ») par le cran qui la contient ; sans cran (`?free`),
 * simple défilement. `immediate` : saut sans transition.
 */
export function goToSection(id: string, { immediate = false }: { immediate?: boolean } = {}) {
  if (api?.goTo(id, immediate)) return;
  const element = document.getElementById(id);
  if (!element) return;
  const y = element.getBoundingClientRect().top + window.scrollY;
  const lenis = getLenis();
  if (lenis) lenis.scrollTo(y, { immediate, force: true });
  else window.scrollTo({ top: y, behavior: immediate ? 'instant' : 'smooth' });
}

/** Jauge saisie : crans suspendus, transition en cours abandonnée (sans cran : rien à faire). */
export function beginScrub() {
  api?.beginScrub();
}

/** Jauge saisie : la page rejoint la position `y` (px), lissée. */
export function scrubTo(y: number) {
  if (api) return api.scrubTo(y);
  const lenis = getLenis();
  if (lenis) lenis.scrollTo(y, { lerp: SCRUB_LERP, force: true });
  else window.scrollTo({ top: y, behavior: 'instant' });
}

/** Jauge relâchée : une fois la position atteinte, la page se pose sur le cran le plus proche. */
export function endScrub() {
  api?.endScrub();
}

/** Cran le plus proche d'une position (distance à sa plage). */
function nearestStop(stops: Stop[], y: number): number {
  let best = 0;
  let distance = Infinity;
  stops.forEach((stop, index) => {
    const d = y < stop.start ? stop.start - y : y > stop.end ? y - stop.end : 0;
    if (d < distance) {
      distance = d;
      best = index;
    }
  });
  return best;
}

/** Démarre le défilement cranté (Lenis doit être lancé) ; renvoie la fonction de nettoyage. */
export function initSteps(): () => void {
  const instance = getLenis();
  if (!instance) return () => {};
  const lenis: Lenis = instance;
  const html = document.documentElement;
  const coarse = window.matchMedia('(pointer: coarse)');
  const fade = document.createElement('div');
  fade.className = 'step-fade';
  fade.setAttribute('aria-hidden', 'true');
  document.body.append(fade);

  let stops = buildStops();
  let index = nearestStop(stops, window.scrollY);
  let moving = false;
  let paused = false;
  /** Jauge saisie (`beginScrub` → `endScrub`) : la page suit le point, aucun cran. */
  let scrubbing = false;
  let scrubTarget = 0;
  let pendingAlign = false;
  let ticket = 0;
  let watchdog = 0;
  let settleTimer = 0;
  let resizeTimer = 0;
  let resumeTimer = 0;
  let raf = 0;
  /** Molette : dernier événement, intensité, cumul, geste déjà consommé (traîne d'inertie). */
  const wheel = { last: 0, magnitude: 0, sum: 0, spent: false };
  /** Toucher : point de départ ; `armed` tant que le geste n'a pas servi. */
  const touch = { x: 0, y: 0, armed: false };

  const tuning = () => useTuning.getState().steps;
  const baseLerp = lenis.options.lerp;

  /** Gestes bloqués sauf dans une plage libre (ou pendant la saisie d'un champ). */
  const applyLock = () => {
    if (scrubbing) lenis.lock();
    else if (paused || (!moving && isFree(stops[index]))) lenis.unlock();
    else lenis.lock();
    // Lissage propre à la plage (introduction plus souple) : lu par Lenis à chaque cran de molette
    lenis.options.lerp = (!moving && !paused && stops[index]?.lerp) || baseLerp;
  };

  const jump = (y: number) => lenis.scrollTo(y, { immediate: true, force: true });

  /**
   * Focus du titre d'arrivée. La scène vient de s'afficher (visibilité CSS, parfois après une
   * transition) : on réessaie quelques images tant que le titre ne peut pas le prendre.
   */
  const focusTitle = (id: string, attempts = 40) => {
    const element = document.getElementById(id);
    if (!element || !element.hasAttribute('tabindex') || element === document.activeElement) return;
    element.focus({ preventScroll: true });
    if (element !== document.activeElement && attempts > 0) {
      raf = requestAnimationFrame(() => focusTitle(id, attempts - 1));
    }
  };

  /**
   * Va au cran `target`. Depuis le bas, on arrive à la fin d'une plage libre ; un repère (`mark` :
   * lien, touche Début) fixe la position et le titre visés dans la plage.
   */
  function go(target: number, cause: Cause, mark?: string) {
    stops = buildStops();
    target = clamp(target, 0, stops.length - 1);
    const from = clamp(index, 0, stops.length - 1);
    const destination = stops[target];
    const spot = mark ? destination.marks?.[mark] : undefined;
    const here = window.scrollY;
    const y = spot
      ? clamp(spot.y, destination.start, destination.end)
      : cause === 'align'
        ? clamp(here, destination.start, destination.end)
        : target < from
          ? destination.end
          : destination.start;
    // Titre de la section où l'on se pose (dernier repère atteint, ex. le manifeste depuis la recette)
    const reached = Object.values(destination.marks ?? {}).filter((m) => m.y <= y + 1);
    const title = (spot ?? reached.sort((a, b) => b.y - a.y)[0])?.title ?? destination.title;
    const id = ++ticket;
    moving = true;
    index = target;
    applyLock();
    window.clearTimeout(settleTimer);
    window.clearTimeout(watchdog);
    // Au toucher, l'élan natif (tunnel) continuerait pendant la transition : on le coupe
    if (coarse.matches) html.dataset.stepping = 'true';

    const land = () => {
      if (id !== ticket) return;
      ticket++;
      window.clearTimeout(watchdog);
      moving = false;
      delete html.dataset.stepping;
      applyLock();
      // Le reste du geste (inertie, molette qui tourne encore) est consommé
      wheel.spent = true;
      wheel.sum = 0;
      touch.armed = false;
      if ((cause === 'key' || cause === 'link') && title) focusTitle(title);
      if (pendingAlign) {
        pendingAlign = false;
        realign();
      } else if (Math.abs(window.scrollY - y) > 2) {
        // Animation interrompue (barre de défilement…) : on se repose sur le cran le plus proche
        settleTimer = window.setTimeout(settle, 60);
      }
    };

    const reduced = useLab.getState().reducedMotion;
    if (reduced || cause === 'focus' || Math.abs(y - here) < 1) {
      jump(y);
      land();
      return;
    }
    // Plusieurs crans, ou un long trajet (milieu du manifeste → accueil…) : on ne fait pas défiler
    const far = Math.abs(target - from) > 1 || Math.abs(y - here) > FAR_SCREENS * window.innerHeight;
    if (cause !== 'align' && far) {
      // Saut lointain : fondu sur la couleur du fond, saut, puis les scènes se posent sous le voile
      const duration = tuning().fade;
      fade.style.backgroundColor = getComputedStyle(html).backgroundColor;
      gsap.killTweensOf(fade);
      gsap.to(fade, {
        opacity: 1,
        duration,
        ease: 'power1.in',
        onComplete: () => {
          jump(y);
          raf = requestAnimationFrame(() => {
            raf = requestAnimationFrame(() =>
              gsap.to(fade, { opacity: 0, duration: duration * 1.4, ease: 'power1.out', onComplete: land }),
            );
          });
        },
      });
      watchdog = window.setTimeout(land, (duration * 2.4 + 1) * 1000);
      return;
    }
    const down = target > from;
    // Dans une même plage : recalage bref, ou trajet vers un repère (lien) à la durée de la plage
    const inside = target === from;
    const duration =
      cause === 'align' || (inside && !spot)
        ? ALIGN_DURATION
        : inside || down
          ? destination.duration
          : stops[from].duration * tuning().upFactor;
    const easing = cause === 'align' || inside ? easeInOutCubic : down ? destination.easing : stops[from].easing;
    lenis.scrollTo(y, { duration, easing, force: true, onComplete: land });
    watchdog = window.setTimeout(land, (duration + 1) * 1000);
  }

  /** Cran suivant ou précédent. Hors d'un cran (défilement natif), on prend le premier dans ce sens. */
  function step(direction: number, cause: Cause) {
    if (moving || paused || scrubbing || direction === 0) return;
    stops = buildStops();
    const here = window.scrollY;
    const current = stops[clamp(index, 0, stops.length - 1)];
    let target = index + direction;
    if (here < current.start - 4 || here > current.end + 4) {
      target =
        direction > 0
          ? stops.findIndex((stop) => stop.start > here + 4)
          : stops.findLastIndex((stop) => stop.end < here - 4);
    }
    if (target < 0 || target >= stops.length) return;
    go(target, cause);
  }

  /** Après un défilement natif : se pose sur le cran le plus proche (sauf dans une plage libre). */
  function settle() {
    if (moving || paused || scrubbing) return;
    stops = buildStops();
    const here = window.scrollY;
    const nearest = nearestStop(stops, here);
    const stop = stops[nearest];
    if (here >= stop.start - 1 && here <= stop.end + 1) {
      index = nearest;
      applyLock();
      return;
    }
    go(nearest, 'align');
  }

  /** Taille d'écran changée : les crans bougent, on reste sur le même (sans animation). */
  function realign() {
    if (paused || scrubbing) return;
    if (moving) {
      pendingAlign = true;
      return;
    }
    stops = buildStops();
    index = clamp(index, 0, stops.length - 1);
    const stop = stops[index];
    const y = clamp(window.scrollY, stop.start, stop.end);
    if (Math.abs(y - window.scrollY) > 1) jump(y);
    applyLock();
  }

  function onWheel(deltaY: number, event: WheelEvent): boolean {
    const now = performance.now();
    const gap = now - wheel.last;
    const previous = wheel.magnitude;
    wheel.last = now;
    wheel.magnitude = Math.abs(deltaY);
    if (moving) {
      wheel.spent = true;
      return true;
    }
    const { quietGap, wheelThreshold } = tuning();
    const stop = stops[index];
    const free = isFree(stop);
    const direction = Math.sign(deltaY);
    if (free) {
      const base = lenis.targetScroll;
      const next = base + deltaY;
      if (next >= stop.start - 0.5 && next <= stop.end + 0.5) {
        // Défilement libre : ce geste ne fera pas changer de cran
        wheel.spent = true;
        wheel.sum = 0;
        return true;
      }
      event.preventDefault();
      const bound = direction < 0 ? stop.start : stop.end;
      if (Math.abs(base - bound) > 0.5) {
        // Butée : on s'arrête au bord, un nouveau geste fera sortir
        lenis.scrollTo(bound, { programmatic: false, lerp: 0.1 });
        wheel.spent = true;
        wheel.sum = 0;
        return false;
      }
    }
    if (wheel.spent) {
      // Nouveau geste : un silence, ou une poussée nette au milieu de la traîne d'inertie
      const fresh = gap > quietGap || wheel.magnitude > previous * 1.6 + 6;
      if (!fresh) return !free;
      wheel.spent = false;
      wheel.sum = 0;
    }
    if (gap > quietGap || Math.sign(wheel.sum) !== direction) wheel.sum = 0;
    wheel.sum += deltaY;
    if (Math.abs(wheel.sum) >= wheelThreshold) {
      wheel.sum = 0;
      wheel.spent = true;
      step(direction, 'gesture');
    }
    return !free;
  }

  function onTouch(event: TouchEvent): boolean {
    // Pincement : natif (zoom)
    if (event.touches.length > 1) {
      touch.armed = false;
      return false;
    }
    // Pendant une transition, Lenis ne doit pas voir le doigt : un glissé natif encore en cours
    // (élan du tunnel) arrêterait son animation. On bloque nous-mêmes ce qui peut l'être.
    if (moving) {
      touch.armed = false;
      if (event.cancelable) event.preventDefault();
      return false;
    }
    const free = isFree(stops[index]);
    if (event.type === 'touchstart') {
      const point = event.touches[0];
      touch.x = point.clientX;
      touch.y = point.clientY;
      touch.armed = true;
      return true;
    }
    // Fin du geste : rien à empêcher (un léger glissé ne doit pas annuler le tap)
    if (event.type === 'touchend') return free;
    if (free || !touch.armed) return true;
    // Ingrédient saisi (appui long) : le doigt le déplace, la page ne change pas de scène
    if (html.dataset.pouring) {
      touch.armed = false;
      return true;
    }
    const point = event.touches[0];
    const dy = touch.y - point.clientY;
    const dx = touch.x - point.clientX;
    if (Math.abs(dy) < tuning().swipe || Math.abs(dy) < Math.abs(dx)) return true;
    touch.armed = false;
    step(Math.sign(dy), 'gesture');
    return true;
  }

  const filter = ({ deltaY, event }: VirtualScrollData): boolean => {
    // Jauge saisie : molette et toucher ignorés jusqu'au relâchement
    if (scrubbing) return false;
    if (event.ctrlKey || paused) return true;
    // Zones à défilement propre (zone de texte) : Lenis les laisse au natif
    if (event.composedPath().some((node) => node instanceof HTMLElement && node.hasAttribute('data-lenis-prevent'))) {
      return true;
    }
    if (event.type === 'wheel') return onWheel(deltaY, event as WheelEvent);
    if (event.type.startsWith('touch')) return onTouch(event as TouchEvent);
    return true;
  };

  const onScroll = () => {
    if (moving || paused || scrubbing) return;
    const stop = stops[index];
    const here = window.scrollY;
    if (isFree(stop)) {
      // Élan natif (toucher, clavier) au-delà des bornes : cran voisin
      const margin = FREE_MARGIN * window.innerHeight;
      if (here < stop.start - margin && index > 0) return go(index - 1, 'gesture');
      if (here > stop.end + margin && index < stops.length - 1) return go(index + 1, 'gesture');
      if (here >= stop.start - 1 && here <= stop.end + 1) return;
    } else if (Math.abs(here - stop.start) <= 2) {
      return;
    }
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(settle, 220);
  };

  const onKey = (event: KeyboardEvent) => {
    if (paused || scrubbing || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    let direction = 0;
    let edge: 'first' | 'last' | null = null;
    switch (event.key) {
      case 'ArrowDown':
      case 'PageDown':
        direction = 1;
        break;
      case 'ArrowUp':
      case 'PageUp':
        direction = -1;
        break;
      case ' ':
        if (matches(event.target, SPACE_OWNER)) return;
        direction = event.shiftKey ? -1 : 1;
        break;
      case 'Home':
        edge = 'first';
        break;
      case 'End':
        edge = 'last';
        break;
      default:
        return;
    }
    if (matches(event.target, ARROW_OWNER)) return;
    const stop = stops[index];
    if (direction !== 0 && !moving && isFree(stop)) {
      // Dans le tunnel, le clavier défile nativement jusqu'aux bornes
      const here = window.scrollY;
      if ((direction < 0 && here > stop.start + 2) || (direction > 0 && here < stop.end - 2)) return;
    }
    event.preventDefault();
    if (event.repeat || moving) return;
    if (edge === 'first') go(0, 'key', 'top');
    else if (edge) go(buildStops().length - 1, 'key');
    else step(direction, 'key');
  };

  /** Cran d'un élément de la page (section ou pied de page), et sa section (repère éventuel). */
  const stopOf = (element: Element | null): { target: number; mark: string } | null => {
    const section = element?.closest('section[id], footer');
    if (!section) return null;
    const kind = section.tagName === 'FOOTER' ? 'footer' : SECTION_STOP[section.id];
    if (!kind) return null;
    const found = stops.findIndex((stop) => stop.kind === kind);
    const target = found >= 0 ? found : kind === 'footer' ? stops.length - 1 : -1;
    return target >= 0 ? { target, mark: section.id } : null;
  };

  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    const id = link ? decodeURIComponent(link.getAttribute('href')!.slice(1)) : '';
    // Lien d'évitement : comportement natif (le focus passe au contenu)
    if (!id || id === 'contenu') return;
    stops = buildStops();
    const found = stopOf(document.getElementById(id));
    if (!found) return;
    event.preventDefault();
    if (paused) {
      paused = false;
      window.clearTimeout(resumeTimer);
    }
    if (moving || scrubbing) return;
    go(found.target, 'link', found.mark);
  };

  const pause = () => {
    window.clearTimeout(resumeTimer);
    if (paused) return;
    paused = true;
    window.clearTimeout(settleTimer);
    applyLock();
  };

  const onFocusIn = (event: FocusEvent) => {
    const field = matches(event.target, TEXT_FIELD);
    if (paused && !field) {
      paused = false;
      window.clearTimeout(resumeTimer);
      settle();
    }
    // Tabulation vers une autre scène : le navigateur a déjà sauté, on se pose sur son cran
    const found = moving || scrubbing ? null : stopOf(event.target as Element);
    if (found && stops[found.target].kind !== stops[index]?.kind) go(found.target, 'focus');
    // Saisie : défilement natif (clavier virtuel) jusqu'à la sortie du champ
    if (field) pause();
  };

  const onFocusOut = (event: FocusEvent) => {
    if (!paused || matches(event.relatedTarget, TEXT_FIELD)) return;
    window.clearTimeout(resumeTimer);
    resumeTimer = window.setTimeout(() => {
      if (matches(document.activeElement, TEXT_FIELD)) return;
      paused = false;
      settle();
    }, 150);
  };

  const onResize = () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(realign, 160);
  };

  /** Arrivée sur la page (rechargement, lien direct) : posée sur le cran le plus proche. */
  const alignNow = () => {
    if (moving || paused || scrubbing) return;
    stops = buildStops();
    index = nearestStop(stops, window.scrollY);
    realign();
  };

  api = {
    goTo(id, immediate) {
      stops = buildStops();
      const found = stopOf(document.getElementById(id));
      if (!found) return false;
      if (paused) {
        paused = false;
        window.clearTimeout(resumeTimer);
      }
      // `focus` : saut sec ; `gesture` : transition, sans déplacer le focus
      go(found.target, immediate ? 'focus' : 'gesture', found.mark);
      return true;
    },
    beginScrub() {
      if (scrubbing) return;
      scrubbing = true;
      scrubTarget = window.scrollY;
      // Transition en cours (cran, fondu) : abandonnée, la jauge prend la main
      ticket++;
      moving = false;
      [watchdog, settleTimer].forEach((timer) => window.clearTimeout(timer));
      delete html.dataset.stepping;
      gsap.killTweensOf(fade);
      fade.style.opacity = '0';
      applyLock();
    },
    scrubTo(y) {
      if (!scrubbing) return;
      scrubTarget = y;
      lenis.scrollTo(y, { lerp: SCRUB_LERP, force: true });
    },
    endScrub() {
      if (!scrubbing) return;
      const id = ++ticket;
      // Position atteinte (le lissage finit sa course) : cran le plus proche, ou sur place dans une plage
      const finish = () => {
        if (id !== ticket || !scrubbing) return;
        window.clearTimeout(watchdog);
        scrubbing = false;
        stops = buildStops();
        index = nearestStop(stops, window.scrollY);
        wheel.spent = true;
        wheel.sum = 0;
        applyLock();
        settle();
      };
      lenis.scrollTo(scrubTarget, { lerp: SCRUB_LERP, force: true, onComplete: finish });
      // Garde-fou : la page ne doit jamais rester verrouillée
      window.clearTimeout(watchdog);
      watchdog = window.setTimeout(finish, 2500);
    },
  };
  setVirtualScrollFilter(filter);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('keydown', onKey);
  window.addEventListener('click', onClick);
  window.addEventListener('resize', onResize);
  window.addEventListener('load', alignNow);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);
  if (matches(document.activeElement, TEXT_FIELD)) pause();
  applyLock();
  raf = requestAnimationFrame(() => (raf = requestAnimationFrame(alignNow)));

  return () => {
    api = null;
    setVirtualScrollFilter(null);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('click', onClick);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('load', alignNow);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    [watchdog, settleTimer, resizeTimer, resumeTimer].forEach((timer) => window.clearTimeout(timer));
    cancelAnimationFrame(raf);
    ticket++;
    gsap.killTweensOf(fade);
    fade.remove();
    delete html.dataset.stepping;
    lenis.options.lerp = baseLerp;
    lenis.unlock();
  };
}
