import type { CSSProperties } from 'react';
import { FINAL_WORD } from '../config';

// Fin de la page : alerte de la montée en pression (à la place des légendes), puis le mot formé par le
// liquide de la fiole éclatée (dans la scène WebGL ; titre pour les lecteurs d'écran et le repli sans
// WebGL) et sa légende. Fondus au défilement et à l'éclatement (`scroll.ts`).

export function Burst() {
  return (
    <section className="bz-burst" aria-label="Réaction">
      <p className="bz-word__line bz-burst__pressure" data-bz-part="typo">
        <span className="bz-word__dot" aria-hidden="true" />
        {FINAL_WORD.pressure}
      </p>
      <article className="bz-word bz-final">
        <h2 className="bz-word__title bz-final__title" style={{ '--len': [...FINAL_WORD.text].length } as CSSProperties}>
          {FINAL_WORD.text}
        </h2>
        <p className="bz-word__line bz-final__line" data-bz-part="typo">
          <span className="bz-word__dot" aria-hidden="true" />
          {FINAL_WORD.line}
        </p>
      </article>
    </section>
  );
}
