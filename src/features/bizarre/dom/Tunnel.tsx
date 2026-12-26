import { Fragment } from 'react';
import { TUNNEL_WORDS } from '../config';

// Tunnel de la fin (après le zoom dans le trou du R) : les grands mots, placés et condensés lettre par
// lettre par le canvas (`tunnel/words.ts`), et leur liste pour les lecteurs d'écran, montrée telle quelle
// en mouvement réduit et sans WebGL (fondue au défilement par `scroll.ts`).

export function Tunnel() {
  return (
    <section className="bz-tunnel" aria-label="Nos métiers" tabIndex={-1}>
      <ul className="bz-tunnel__list" data-bz-part="typo">
        {TUNNEL_WORDS.map((word) => (
          <li key={word.text} className="bz-tunnel__item">
            <span className="bz-tunnel__name">{word.text}</span>
            <span className="bz-tunnel__note">{word.note}</span>
          </li>
        ))}
      </ul>
      {/* Décor (la liste porte le texte) : une lettre par span pour la condensation, un groupe insécable
          par mot pour les retours à la ligne */}
      <div className="bz-tunnel__words" aria-hidden="true">
        {TUNNEL_WORDS.map((word) => (
          <div key={word.text} className="bz-tunnel__word" data-bz-tunnel-word="">
            <span className="bz-tunnel__text">
              {word.text.split(' ').map((part, p) => (
                <Fragment key={p}>
                  {p > 0 && ' '}
                  <span className="bz-tunnel__part">
                    {Array.from(part).map((char, c) => (
                      <span key={c} className="bz-tunnel__char">
                        {char}
                      </span>
                    ))}
                  </span>
                </Fragment>
              ))}
            </span>
            <span className="bz-tunnel__note">{word.note}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
