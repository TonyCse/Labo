'use client';

import { ContextCursor, type CursorContext } from '@/components/ui/ContextCursor';
import { useCursor } from '@/store/useCursor';
import { useBizarre } from '../store';

// Curseur contextuel de l'accueil, branché sur /bizarre : sur la fiole, « Secouer » (clic : coloris
// suivant, avec une secousse) ; pas d'invitation à défiler (rien à faire défiler pour l'instant).
// Styles propres à /bizarre (`bizarre.css`, verbe en Megrim).

const BIZARRE_CURSOR: CursorContext = {
  sceneVerb: () => (useCursor.getState().target === 'flask' ? 'secouer' : null),
  idleAllowed: () => false,
  reducedMotion: () => useBizarre.getState().reducedMotion,
};

export function BizarreCursor() {
  return <ContextCursor context={BIZARRE_CURSOR} />;
}
