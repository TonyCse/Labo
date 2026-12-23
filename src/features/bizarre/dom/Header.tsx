// En-tête : logo (provisoire, en attendant le fichier de la cliente) et navigation en Megrim.
// Le « A » de Megrim est déjà un Δ sans barre : AGENCE s'écrit tel quel (ΔGENCE à l'écran).

export function Header() {
  return (
    <header className="bz-header" data-bz-part="typo">
      <a className="bz-logo" href="/bizarre" aria-label="Bizarre Labs">
        <span className="bz-logo__bold" aria-hidden="true">
          Bizarre
        </span>
        <span className="bz-logo__script" aria-hidden="true">
          Labs
        </span>
      </a>
      <nav className="bz-nav" aria-label="Navigation principale">
        <a className="bz-nav__link" href="#work">
          <span className="bz-nav__dot" aria-hidden="true" />
          Work
        </a>
        <a className="bz-nav__link" href="#agence" aria-label="Agence">
          Agence
        </a>
        <a className="bz-nav__link" href="#contact">
          Contact
        </a>
      </nav>
    </header>
  );
}
