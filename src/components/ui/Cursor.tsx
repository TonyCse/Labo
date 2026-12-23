'use client';

import type { CursorVerb } from '@/store/useCursor';
import { useCursor } from '@/store/useCursor';
import { isOverheating, useLab } from '@/store/useLab';
import { ContextCursor, type CursorContext } from './ContextCursor';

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

const LAB_CURSOR: CursorContext = {
  sceneVerb,
  idleAllowed,
  reducedMotion: () => useLab.getState().reducedMotion,
};

/** Curseur contextuel du Labo (cf. `ContextCursor`). */
export function Cursor() {
  return <ContextCursor context={LAB_CURSOR} />;
}
