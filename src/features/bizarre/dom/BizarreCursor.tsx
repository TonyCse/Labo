'use client';

import { useEffect, useState } from 'react';
import { ContextCursor, type CursorContext } from '@/components/ui/ContextCursor';
import { CursorIcons } from '@/components/ui/CursorIcons';
import { useCursor } from '@/store/useCursor';
import { flaskEmpties } from '../flask/press';
import { scrollRuntime } from '../scroll';
import { useBizarre } from '../store';

// Curseur contextuel de l'accueil, branché sur /bizarre : sur la fiole, « Secouer » (clic : coloris
// suivant à l'accueil, secousse partout), « Retourner » quand elle contient des pastilles de la formule
// (clic : vidée) ; « Défiler » après un temps sans geste, en haut de la page seulement (invitation au
// manifeste). Styles propres à /bizarre (`bizarre.css`, verbe en Megrim).

const BIZARRE_CURSOR: CursorContext = {
  sceneVerb: () => (useCursor.getState().target === 'flask' ? (flaskEmpties() ? 'retourner' : 'secouer') : null),
  idleAllowed: () => useBizarre.getState().ready && scrollRuntime.screens < 0.05,
  reducedMotion: () => useBizarre.getState().reducedMotion,
};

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
          <div className="lab-cursor__pill" style={{ width: 130, height: 44 }}>
            <span className="lab-cursor__content">
              <CursorIcons />
              <span className="lab-cursor__verb">Secouer</span>
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

export function BizarreCursor() {
  return (
    <>
      <ContextCursor context={BIZARRE_CURSOR} />
      <CursorWarmup />
    </>
  );
}
