'use client';

import { useEffect, useRef } from 'react';
import { CURSOR_LABELS, cursorRuntime, useCursor, type CursorNote, type CursorVerb } from '@/store/useCursor';
import { isOverheating, useLab } from '@/store/useLab';
import { CursorIcons } from './CursorIcons';

/**
 * Curseur contextuel (pointeurs fins). Au repos : un point net dans une lentille de verre. Sur ce qui se
 * manipule : une pastille de verre avec un verbe et une icône animée (machine à états `useCursor`).
 * Liens et boutons : la lentille s'agrandit et l'élément est attiré (effet magnétique). Actions longues :
 * anneau de progression autour de la pastille. Notes manuscrites portées par le curseur (recette,
 * ballon, cartes). Aucun état React : attributs et styles écrits directement, une boucle rAF.
 */

type Shape = CursorVerb | 'idle' | 'link' | 'text';

/** Sans geste (défilement, clic, clavier) depuis ce délai : invitation à défiler. */
const IDLE_MS = 2600;
const MAGNET = 'a[href], button, [role="button"], summary, label[for]';
const PILL_HEIGHT = 44;
const PILL_PAD = 34;

const NOTES: Record<CursorNote, [string, string]> = {
  recipe: ['Glissez les éléments', 'dans la fiole !'],
  balloon: ['Gonflez-le en défilant', '… jusqu’à la punaise !'],
  cards: ['Double-cliquez', 'pour battre les cartes'],
};

interface Hover {
  verb: CursorVerb | null;
  magnet: HTMLElement | null;
  text: boolean;
  ui: boolean;
}

function readHover(element: Element | null): Hover {
  const declared = element?.closest<HTMLElement>('[data-cursor]');
  const verb = (declared?.dataset.cursor as CursorVerb | undefined) ?? null;
  const text = Boolean(element?.closest('input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"]'));
  let magnet = declared ? null : (element?.closest<HTMLElement>(MAGNET) ?? null);
  if (magnet && (magnet.matches(':disabled') || magnet.offsetWidth > 360 || magnet.offsetHeight > 160)) magnet = null;
  return { verb: verb && verb in CURSOR_LABELS ? verb : null, magnet, text, ui: Boolean(element?.closest('[data-ui]')) };
}

/** Scènes où défiler fait avancer l'histoire : l'immobilité y appelle « Défiler ». */
function idleAllowed() {
  const { phase, recipeColor } = useLab.getState();
  if (phase === 'recipe') return recipeColor !== null || isOverheating();
  if (phase === 'universe') return !document.documentElement.hasAttribute('data-contact-form');
  return true;
}

function sceneVerb(): CursorVerb | null {
  const { target } = useCursor.getState();
  switch (target) {
    case 'flask': {
      const { phase, reducedMotion } = useLab.getState();
      if (phase !== 'hero' && phase !== 'manifesto' && phase !== 'recipe') return null;
      // Elle se saisit (étape E) ; en mouvement réduit, un clic la secoue seulement
      return isOverheating() ? 'activer' : reducedMotion ? 'secouer' : 'attraper';
    }
    case 'balloon':
      return 'gonfler';
    case 'string':
      return 'attraper';
    case 'card':
      return 'retourner';
    default:
      return null;
  }
}

export function Cursor() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!window.matchMedia('(pointer: fine)').matches) return;
    const el = root.current;
    if (!el) return;
    const ring = el.querySelector<HTMLElement>('.lab-cursor__ring');
    const pill = el.querySelector<HTMLElement>('.lab-cursor__pill');
    const content = el.querySelector<HTMLElement>('.lab-cursor__content');
    const label = el.querySelector<HTMLElement>('.lab-cursor__verb');
    const progress = el.querySelector<SVGRectElement>('.lab-cursor__done');
    const ringRects = [...el.querySelectorAll<SVGRectElement>('.lab-cursor__progress rect')];
    const note = el.querySelector<HTMLElement>('.lab-cursor__note');
    const noteLines = note ? [...note.querySelectorAll<HTMLElement>('.lab-cursor__note-line')] : [];
    const dot = el.querySelector<HTMLElement>('.lab-cursor__dot');
    if (!ring || !pill || !content || !label || !progress || !note || !dot) return;
    const html = document.documentElement;
    html.dataset.cursor = 'on';

    const pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const current = { ...pointer };
    let visible = false;
    let hover: Hover = { verb: null, magnet: null, text: false, ui: false };
    let lastActivity = performance.now();
    let shape: Shape | null = null;
    let grip: string | null = null;
    let pillWidth = 36;
    let pillHeight = 36;
    let noteKey: CursorNote | null = null;
    let noteWidth = 0;
    let side = 'right';
    let ringProgress = -2;
    // Départ de l'anneau en haut au centre (fraction du périmètre depuis le début du tracé du rect)
    let ringStart = 0;
    // Élément attiré (magnétisme) et son décalage amorti ; le précédent revient en place
    let magnet: HTMLElement | null = null;
    const pull = { x: 0, y: 0 };
    let released: { el: HTMLElement; x: number; y: number } | null = null;
    let frame = 0;

    const show = () => {
      if (visible) return;
      visible = true;
      current.x = pointer.x;
      current.y = pointer.y;
      el.classList.remove('is-hidden');
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      show();
      hover = readHover(event.target instanceof Element ? event.target : null);
    };
    const onLeave = () => {
      visible = false;
      el.classList.add('is-hidden');
    };
    const touch = () => {
      lastActivity = performance.now();
    };
    const onDown = (event: PointerEvent) => {
      touch();
      if (event.pointerType !== 'touch') el.classList.add('is-down');
    };
    const onUp = () => el.classList.remove('is-down');
    // Clavier : le curseur s'efface, le focus natif guide
    const onKey = (event: KeyboardEvent) => {
      touch();
      if (event.key === 'Tab') onLeave();
    };

    const resolve = (now: number): Shape => {
      if (hover.text) return 'text';
      const state = useCursor.getState();
      if (state.grip === 'ingredient') return state.dropOver ? 'verser' : 'glisser';
      if (state.grip === 'flask') return cursorRuntime.shaking ? 'secouer' : 'attraper';
      if (state.grip === 'gauge') return 'glisser';
      if (state.grip) return 'attraper';
      if (hover.verb) return hover.verb;
      if (hover.magnet) return 'link';
      if (hover.ui) return 'idle';
      const verb = sceneVerb();
      if (verb) return verb;
      if (now - lastActivity > IDLE_MS && idleAllowed()) return 'defiler';
      return 'idle';
    };

    const setShape = (next: Shape) => {
      shape = next;
      el.dataset.shape = next;
      if (next in CURSOR_LABELS) {
        label.textContent = CURSOR_LABELS[next as CursorVerb];
        pillWidth = Math.ceil(content.scrollWidth) + PILL_PAD;
        pillHeight = PILL_HEIGHT;
      } else if (next === 'link') {
        pillWidth = pillHeight = 56;
      } else {
        pillWidth = pillHeight = 36;
      }
      pill.style.width = `${pillWidth}px`;
      pill.style.height = `${pillHeight}px`;
      // Le tracé d'un rect arrondi part de la fin du coin haut gauche : décale au milieu du haut
      const w = pillWidth + 7;
      const r = (pillHeight + 7) / 2;
      ringStart = Math.max(0, w / 2 - r) / (2 * Math.max(0, w - 2 * r) + 2 * Math.PI * r);
      // Coins en demi-cercles (un `rx` démesuré donnerait une ellipse : `ry` le suit avant d'être borné)
      for (const rect of ringRects) {
        rect.setAttribute('rx', r.toFixed(2));
        rect.setAttribute('ry', r.toFixed(2));
      }
      ringProgress = -2;
    };

    // Un trait de longueur `value` par période (le périmètre), décalé au milieu du haut, sens horaire
    const drawRing = (value: number) => {
      progress.style.strokeDasharray = `${value.toFixed(4)} ${(1 - value).toFixed(4)}`;
      progress.style.strokeDashoffset = (-ringStart).toFixed(4);
    };

    const setNote = (next: CursorNote | null) => {
      noteKey = next;
      if (!next) {
        note.dataset.on = 'false';
        return;
      }
      const [first, second] = NOTES[next];
      noteLines[0].textContent = first;
      noteLines[1].textContent = second;
      note.dataset.note = next;
      // Rejoue l'écriture
      note.dataset.on = 'false';
      void note.offsetWidth;
      note.dataset.on = 'true';
      noteWidth = note.offsetWidth;
    };

    const tick = () => {
      frame = requestAnimationFrame(tick);
      const now = performance.now();
      const reduced = useLab.getState().reducedMotion;

      const nextShape = resolve(now);
      if (nextShape !== shape) setShape(nextShape);
      const nextGrip = useCursor.getState().grip ? 'closed' : 'open';
      if (nextGrip !== grip) {
        grip = nextGrip;
        el.dataset.grip = nextGrip;
      }

      // Note manuscrite : jamais sur l'interface, pendant une saisie ni quand on tient déjà quelque chose
      const notes = cursorRuntime.notes;
      const quiet = hover.ui || hover.text || shape === 'link' || useCursor.getState().grip !== null;
      const nextNote: CursorNote | null = quiet
        ? null
        : notes.balloon
          ? 'balloon'
          : notes.cards && shape === 'retourner'
            ? 'cards'
            : notes.recipe
              ? 'recipe'
              : null;
      if (nextNote !== noteKey) setNote(nextNote);

      // Anneau de progression (actions longues)
      const value = cursorRuntime.progress;
      const shown = value >= 0 && shape !== 'text' && shape !== 'link' ? Math.min(value, 1) : -1;
      if (Math.abs(shown - ringProgress) > 0.002) {
        ringProgress = shown;
        el.dataset.progress = String(shown >= 0);
        if (shown >= 0) drawRing(shown);
      }

      // Magnétisme : la lentille se rapproche du centre, l'élément suit un peu le pointeur
      const target = { x: pointer.x, y: pointer.y };
      const nextMagnet = shape === 'link' ? hover.magnet : null;
      if (nextMagnet !== magnet) {
        if (magnet) released = { el: magnet, x: pull.x, y: pull.y };
        magnet = nextMagnet;
        pull.x = 0;
        pull.y = 0;
      }
      if (magnet) {
        const rect = magnet.getBoundingClientRect();
        const cx = rect.left + rect.width / 2 - pull.x;
        const cy = rect.top + rect.height / 2 - pull.y;
        const k = reduced ? 0 : 1;
        const px = Math.max(-10, Math.min(10, (pointer.x - cx) * 0.22)) * k;
        const py = Math.max(-8, Math.min(8, (pointer.y - cy) * 0.22)) * k;
        pull.x += (px - pull.x) * 0.25;
        pull.y += (py - pull.y) * 0.25;
        magnet.style.translate = `${pull.x.toFixed(2)}px ${pull.y.toFixed(2)}px`;
        target.x += (cx + pull.x - pointer.x) * 0.35;
        target.y += (cy + pull.y - pointer.y) * 0.35;
      }
      if (released) {
        released.x *= 0.78;
        released.y *= 0.78;
        if (Math.abs(released.x) + Math.abs(released.y) < 0.05) {
          released.el.style.removeProperty('translate');
          released = null;
        } else {
          released.el.style.translate = `${released.x.toFixed(2)}px ${released.y.toFixed(2)}px`;
        }
      }

      // Pastille gardée dans l'écran (jauge collée au bord droit) : trop près du bord, elle passe à gauche
      // du pointeur (le point tenu reste visible)
      const edge = pillWidth / 2 + 6;
      if (pillWidth > 56 && target.x > window.innerWidth - edge) target.x = pointer.x - pillWidth / 2 - 14;
      target.x = Math.min(Math.max(target.x, edge), window.innerWidth - edge);
      const k = reduced ? 1 : 0.22;
      current.x += (target.x - current.x) * k;
      current.y += (target.y - current.y) * k;
      ring.style.transform = `translate3d(${current.x.toFixed(2)}px, ${current.y.toFixed(2)}px, 0)`;
      dot.style.transform = `translate3d(${pointer.x.toFixed(2)}px, ${pointer.y.toFixed(2)}px, 0)`;

      // La note passe à gauche près du bord droit
      if (noteKey) {
        const nextSide = current.x + pillWidth / 2 + 18 + noteWidth > window.innerWidth - 12 ? 'left' : 'right';
        if (nextSide !== side) {
          side = nextSide;
          note.dataset.side = nextSide;
        }
        note.style.setProperty('--pill-w', `${pillWidth}px`);
        note.style.setProperty('--pill-h', `${pillHeight}px`);
      }
    };
    frame = requestAnimationFrame(tick);

    window.addEventListener('pointermove', onMove, { passive: true });
    html.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('wheel', touch, { passive: true });
    window.addEventListener('scroll', touch, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      magnet?.style.removeProperty('translate');
      released?.el.style.removeProperty('translate');
      window.removeEventListener('pointermove', onMove);
      html.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('wheel', touch);
      window.removeEventListener('scroll', touch);
      window.removeEventListener('keydown', onKey);
      delete html.dataset.cursor;
    };
  }, []);

  return (
    <div ref={root} className="lab-cursor is-hidden" data-shape="idle" data-grip="open" aria-hidden="true">
      <div className="lab-cursor__ring">
        <div className="lab-cursor__pill">
          <svg className="lab-cursor__progress">
            <rect className="lab-cursor__track" />
            <rect className="lab-cursor__done" pathLength={1} />
          </svg>
          <span className="lab-cursor__content">
            <CursorIcons />
            <span className="lab-cursor__verb micro" />
          </span>
        </div>
        <div className="lab-cursor__note" data-on="false" data-side="right">
          <span className="lab-cursor__note-line" />
          <span className="lab-cursor__note-line" />
        </div>
      </div>
      <div className="lab-cursor__dot" />
    </div>
  );
}
