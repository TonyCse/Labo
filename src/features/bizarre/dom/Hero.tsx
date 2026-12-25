import type { CSSProperties } from 'react';
import { MANIFESTO_WORDS } from '../config';

// Contenu DOM de l'accueil, posé sur le canvas : titre (le mot visible est dans la scène WebGL),
// repère EXPE. 001 et accroche (bouton : ExploreButton.tsx ; fiole : dans la scène WebGL).

/** Croix du repère : une par étape (BIZARRE puis les mots du manifeste). */
const STEPS = MANIFESTO_WORDS.length + 1;

/**
 * Repère de gauche : la timeline du manifeste. Une croix par étape ; sous la croix de l'étape en cours,
 * son nom (EXPE. 001 pour BIZARRE, puis Création, Engagement…) : en passant au mot suivant, le nom se
 * rétracte et la croix suivante déroule le sien ; les croix à venir sortent du filet. `--step` (étape,
 * écrite par `scroll.ts` ; au-delà du dernier mot, le repère s'efface) mène tout en CSS.
 */
export function ExpeMark() {
  return (
    <div className="bz-mark" data-bz-part="typo" style={{ '--step': 0, '--last': STEPS - 1 } as CSSProperties}>
      {Array.from({ length: STEPS }, (_, i) => (
        <span key={i} className="bz-cross bz-mark__cross" style={{ '--i': i } as CSSProperties} aria-hidden="true" />
      ))}
      <p className="bz-mark__label bz-mark__label--expe" style={{ '--i': 0 } as CSSProperties}>
        <span className="sr-only">Expérience 001</span>
        <span aria-hidden="true">Expe.</span>
        <span aria-hidden="true">001</span>
      </p>
      {MANIFESTO_WORDS.map((word, i) => (
        <p key={word.mark} className="bz-mark__label" style={{ '--i': i + 1 } as CSSProperties} aria-hidden="true">
          {word.mark}
        </p>
      ))}
      <span className="bz-mark__rule" aria-hidden="true" />
    </div>
  );
}

export function Tagline() {
  return (
    <p className="bz-tagline" data-bz-part="typo">
      Des idées en ébullition.
    </p>
  );
}
