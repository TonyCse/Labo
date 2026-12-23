import { FLASK_PLACEHOLDER } from '../config';

// Contenu DOM de l'accueil, posé sur le canvas : titre (le mot visible est dans la scène WebGL),
// repère EXPE. 001, accroche et repère provisoire de la fiole (bouton : ExploreButton.tsx).

export function ExpeMark() {
  return (
    <div className="bz-mark" data-bz-part="typo">
      <span className="bz-cross bz-mark__cross1" aria-hidden="true" />
      <p className="bz-mark__label">
        <span className="sr-only">Expérience 001</span>
        <span aria-hidden="true">Expe.</span>
        <span aria-hidden="true">001</span>
      </p>
      <span className="bz-cross bz-mark__cross2" aria-hidden="true" />
      <span className="bz-cross bz-mark__cross3" aria-hidden="true" />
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

/** Repère provisoire de la fiole (remplacé à l'étape 5). */
export function FlaskPlaceholder() {
  const { radius, tilt } = FLASK_PLACEHOLDER;
  return (
    <div className="bz-flask-ph" data-bz-part="fiole" aria-hidden="true">
      <svg viewBox="-520 -520 1040 1040">
        <g transform={`rotate(${tilt})`}>
          <circle r={radius} />
          <path d="M-52 -205V-440h104V-205" />
          <rect x={-64} y={-462} width={128} height={24} rx={12} />
        </g>
      </svg>
      <span className="bz-flask-ph__label">Fiole · étape 5</span>
    </div>
  );
}
