'use client';

import { useEffect, useRef } from 'react';
import { flaskScreen } from '@/components/canvas/viewRuntime';
import { CURSOR_LABELS, requestGhost, useCursor, type CursorNote } from '@/store/useCursor';
import { useLab } from '@/store/useLab';
import { CursorIcons } from './CursorIcons';

/**
 * Toucher : pas de curseur. Une pastille fantôme (verbe, icône, appui qui pulse, note manuscrite)
 * apparaît une fois près de la zone interactive à son premier affichage, puis s'efface. Les scènes la
 * demandent (`requestGhost`) ; l'accueil la demande ici, une fois le chargement fini.
 */

const GHOST_NOTES: Record<CursorNote, [string, string]> = {
  recipe: ['Appui long sur un élément,', 'puis glissez-le dans la fiole !'],
  balloon: ['Gonflez-le en défilant', '… jusqu’à la punaise !'],
  cards: ['Touchez une carte', 'pour la retourner'],
};

/** Durée d'affichage (s). */
const HOLD = 2.8;

export function CursorGhost() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const el = root.current;
    if (!el) return;
    const label = el.querySelector<HTMLElement>('.lab-cursor__verb');
    const note = el.querySelector<HTMLElement>('.lab-ghost__note');
    const lines = note ? [...note.querySelectorAll<HTMLElement>('span')] : [];
    if (!label || !note) return;
    let hide = 0;

    const offGhost = useCursor.subscribe(
      (s) => s.ghost,
      (ghost) => {
        if (!ghost || useLab.getState().reducedMotion) return;
        window.clearTimeout(hide);
        el.dataset.shape = ghost.verb;
        el.dataset.above = String(ghost.above);
        label.textContent = CURSOR_LABELS[ghost.verb];
        const text = ghost.note ? GHOST_NOTES[ghost.note] : null;
        note.hidden = !text;
        if (text) {
          lines[0].textContent = text[0];
          lines[1].textContent = text[1];
        }
        // Bornée à l'écran avec sa note (taille mesurée une fois le texte posé) ; (x, y) = centre de la pastille
        const half = Math.max(el.offsetWidth, 140) / 2 + 12;
        const x = Math.min(Math.max(ghost.x, half), window.innerWidth - half);
        const lead = ghost.above ? el.offsetHeight - 22 : 22;
        const y = Math.min(Math.max(ghost.y, lead + 70), window.innerHeight - (el.offsetHeight - lead) - 12);
        el.style.translate = `calc(${x.toFixed(1)}px - 50%) ${(y - lead).toFixed(1)}px`;
        el.dataset.on = 'true';
        hide = window.setTimeout(() => (el.dataset.on = 'false'), HOLD * 1000);
      },
    );

    // Accueil : la fiole se secoue d'une touche, une fois l'entrée en scène finie
    let heroTimer = 0;
    const offIntro = useLab.subscribe(
      (s) => s.introDone,
      (done) => {
        if (!done) return;
        heroTimer = window.setTimeout(() => {
          if (useLab.getState().phase !== 'hero' || !flaskScreen.valid) return;
          requestGhost('hero', 'secouer', flaskScreen.x + flaskScreen.radius * 0.5, flaskScreen.y + flaskScreen.radius * 0.15);
        }, 900);
      },
      { fireImmediately: true },
    );

    return () => {
      window.clearTimeout(hide);
      window.clearTimeout(heroTimer);
      offGhost();
      offIntro();
    };
  }, []);

  return (
    <div ref={root} className="lab-ghost" data-on="false" data-shape="secouer" data-grip="open" aria-hidden="true">
      <span className="lab-ghost__pill">
        <CursorIcons />
        <span className="lab-cursor__verb micro" />
      </span>
      <span className="lab-ghost__tap" />
      <span className="lab-ghost__note" hidden>
        <span />
        <span />
      </span>
    </div>
  );
}
