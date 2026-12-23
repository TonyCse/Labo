// Contenu DOM de l'accueil, posé sur le canvas : titre (le mot visible est dans la scène WebGL),
// repère EXPE. 001 et accroche (bouton : ExploreButton.tsx ; fiole : dans la scène WebGL).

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
