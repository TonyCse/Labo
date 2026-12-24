'use client';

import { useEffect, useState } from 'react';
import { ContextCursor, type CursorContext } from '@/components/ui/ContextCursor';
import { CURSOR_LABELS, useCursor } from '@/store/useCursor';
import { flaskEmpties } from '../flask/press';
import { scrollRuntime } from '../scroll';
import { useBizarre } from '../store';

// Curseur contextuel de l'accueil, branché sur /bizarre (verbes sans icône, pastille animée :
// bizarre.css) : sur la fiole, « Secouer » (clic : coloris suivant à l'accueil, secousse partout),
// « Retourner » quand elle contient des pastilles de la formule (clic : vidée ; ses lettres tombent au
// bas de la pastille qui bascule) ; « Défiler » après un temps sans geste, en haut de la page seulement
// (invitation au manifeste). Styles propres à /bizarre (`bizarre.css`, verbe en Megrim).

const BIZARRE_CURSOR: CursorContext = {
  sceneVerb: () => (useCursor.getState().target === 'flask' ? (flaskEmpties() ? 'retourner' : 'secouer') : null),
  idleAllowed: () => useBizarre.getState().ready && scrollRuntime.screens < 0.05,
  reducedMotion: () => useBizarre.getState().reducedMotion,
};

/** Inclinaison de chaque lettre tombée (°), par rang : un tas irrégulier. */
const FALLEN_TILT = [-16, 21, -9, 25, -21, 12, -17, 27, 9, -12, 18];

/**
 * « Retourner » : le verbe, écrit d'un bloc par ContextCursor (partagé avec l'accueil, inchangé), est
 * découpé en lettres juste après (avant le rendu). Chacune porte sa chute (`--dx`, `--dy`, `--r`, px de la
 * pastille) : elles glissent vers le bout bas de la pastille qui bascule et s'y tassent, puis reprennent
 * leur place (animation `bz-letter-fall`, en phase avec `bz-pill-pour`). Tout autre verbe réécrit le texte.
 */
function useFallingLetters() {
  useEffect(() => {
    const label = document.querySelector<HTMLElement>('.lab-cursor:not(.bz-cursor-warm) .lab-cursor__verb');
    if (!label) return;
    const word = CURSOR_LABELS.retourner;
    const split = () => {
      if (label.childElementCount > 0 || label.textContent !== word) return;
      const n = word.length;
      const letters = [...word].map((char, i) => {
        const span = document.createElement('span');
        span.className = 'bz-letter';
        span.textContent = char;
        // Tassées vers le bout droit (le bas quand la pastille bascule) : la première glisse le plus loin
        span.style.setProperty('--dx', (6 + (n - 1 - i) * 1.9).toFixed(1));
        span.style.setProperty('--dy', (8 + (((i * 7) % 3) - 1) * 1.1).toFixed(1));
        span.style.setProperty('--r', String(FALLEN_TILT[i % FALLEN_TILT.length]));
        span.style.setProperty('--d', String((n - 1 - i) * 9));
        return span;
      });
      label.replaceChildren(...letters);
    };
    const observer = new MutationObserver(split);
    observer.observe(label, { childList: true, characterData: true, subtree: true });
    split();
    return () => observer.disconnect();
  }, []);
}

/** Après l'arrivée de la scène, les copies de chauffe restent encore (ms). */
const WARM_AFTER_READY = 600;

/**
 * Chauffe : la première apparition de la lentille, puis de la pastille, coûtait une image de 50 à
 * 110 ms (le GPU compile les shaders de leurs `backdrop-filter`). Pendant le chargement (canvas encore
 * caché), deux copies inertes à 1 % d'opacité les font compiler ; retirées une fois la scène parue.
 */
function CursorWarmup() {
  const ready = useBizarre((s) => s.ready);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setGone(true), WARM_AFTER_READY);
    return () => window.clearTimeout(timer);
  }, [ready]);
  if (gone) return null;
  return (
    <>
      <div className="lab-cursor bz-cursor-warm" data-shape="idle" aria-hidden="true">
        <div className="lab-cursor__ring">
          <div className="lab-cursor__pill" />
        </div>
      </div>
      <div className="lab-cursor bz-cursor-warm" data-shape="secouer" data-grip="open" aria-hidden="true">
        <div className="lab-cursor__ring">
          <div className="lab-cursor__pill" style={{ width: 120, height: 44 }}>
            <span className="lab-cursor__content">
              <span className="lab-cursor__verb">Secouer</span>
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

export function BizarreCursor() {
  useFallingLetters();
  return (
    <>
      <ContextCursor context={BIZARRE_CURSOR} />
      <CursorWarmup />
    </>
  );
}
