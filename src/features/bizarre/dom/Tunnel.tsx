import { Fragment } from 'react';
import { TUNNEL_WORDS } from '../config';
import { STARSHIP_MODEL } from '../tunnel/starship.constants';

// Tunnel de la fin (après le zoom dans le trou du R) : les grands mots, placés et condensés lettre par
// lettre par le canvas (`tunnel/words.ts`), et leur liste pour les lecteurs d'écran, montrée telle quelle
// en mouvement réduit et sans WebGL (fondue au défilement par `scroll.ts`) ; crédit du croiseur du demi-tour
// (CC BY-NC-SA 4.0 : l'auteur est crédité là où il paraît ; opacité écrite par `scroll.ts`).

const credit = STARSHIP_MODEL.credit;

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
      <p className="bz-tunnel__credit">
        Vaisseau :{' '}
        <a href={credit.source} target="_blank" rel="noreferrer">
          « {credit.title} »
        </a>{' '}
        par{' '}
        <a href={credit.authorUrl} target="_blank" rel="noreferrer">
          {credit.author}
        </a>
        ,{' '}
        <a href={credit.licenseUrl} target="_blank" rel="noreferrer license">
          {credit.license}
        </a>
      </p>
    </section>
  );
}
