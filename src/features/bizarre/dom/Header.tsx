'use client';

import type { MouseEvent } from 'react';
import { glideToSection, type NavTarget } from '../scroll';
import { ThemeToggle } from './ThemeToggle';

// En-tête : logo (provisoire, en attendant le fichier de la cliente) et navigation en Megrim.
// Le « A » de Megrim est déjà un Δ sans barre : AGENCE s'écrit tel quel (ΔGENCE à l'écran).
// Navigation (2026-12-26, demandé) : défilement doux jusqu'au haut du manifeste (WORK), au début du tunnel
// (AGENCE), aux cartes qui forment CONTACT (CONTACT) ; le focus passe à la partie atteinte. À droite de CONTACT :
// l'interrupteur clair / sombre (`ThemeToggle`).

const FOCUS: Record<NavTarget, string> = {
  work: '[data-bz-word="1"]',
  agence: '.bz-tunnel',
  contact: '.bz-contact',
};

function go(event: MouseEvent<HTMLAnchorElement>, target: NavTarget) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  glideToSection(target);
  document.querySelector<HTMLElement>(FOCUS[target])?.focus({ preventScroll: true });
}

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
        <a className="bz-nav__link" href="#work" onClick={(event) => go(event, 'work')}>
          <span className="bz-nav__dot" aria-hidden="true" />
          Work
        </a>
        <a className="bz-nav__link" href="#agence" aria-label="Agence" onClick={(event) => go(event, 'agence')}>
          Agence
        </a>
        <a className="bz-nav__link" href="#contact" onClick={(event) => go(event, 'contact')}>
          Contact
        </a>
      </nav>
      <ThemeToggle />
    </header>
  );
}
