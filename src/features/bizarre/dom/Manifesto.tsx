import type { CSSProperties } from 'react';
import { MANIFESTO_WORDS } from '../config';

// Manifeste : un article par mot (titre pour les lecteurs d'écran et le repli sans WebGL, le mot
// visible étant dans la scène ; légende sous la fiole). Posés et fondus au défilement (`scroll.ts`).
// Focalisables par script seulement (le bouton « Explorer le lab » y mène le focus).

export function Manifesto() {
  return (
    <section className="bz-manifesto" aria-label="Manifeste" data-bz-part="typo">
      {MANIFESTO_WORDS.map((word, i) => (
        <article key={word.text} className="bz-word" data-bz-word={i + 1} tabIndex={-1}>
          <h2 className="bz-word__title" style={{ '--len': [...word.text].length } as CSSProperties}>
            {word.text}
          </h2>
          <p className="bz-word__line">
            <span className="bz-word__dot" aria-hidden="true" />
            {word.line}
          </p>
        </article>
      ))}
    </section>
  );
}
