'use client';

import type { MouseEvent } from 'react';
import { glideToSection, type NavTarget } from '../scroll';
import { Menu, type NavLink } from './Menu';
import { ThemeToggle } from './ThemeToggle';

// En-tête : logo (provisoire, en attendant le fichier de la cliente) et navigation en Megrim.
// Le « A » de Megrim est déjà un Δ sans barre : AGENCE s'écrit tel quel (ΔGENCE à l'écran).
// Navigation (2026-12-26, demandé) : défilement doux jusqu'au haut du manifeste (WORK), au début du tunnel
// (AGENCE), aux cartes qui forment CONTACT (CONTACT) ; le focus passe à la partie atteinte. À droite de CONTACT :
// l'interrupteur clair / sombre (`ThemeToggle`). Téléphone (40rem au plus) : la nav laisse la place à un menu
// burger (`Menu`), à gauche de l'interrupteur, en haut à droite.

const LINKS: NavLink[] = [
  { target: 'work', href: '#work', label: 'Work', dot: true },
  { target: 'agence', href: '#agence', label: 'Agence' },
  { target: 'contact', href: '#contact', label: 'Contact' },
];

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
        {LINKS.map((link) => (
          <a key={link.target} className="bz-nav__link" href={link.href} aria-label={link.target === 'agence' ? link.label : undefined} onClick={(event) => go(event, link.target)}>
            {link.dot && <span className="bz-nav__dot" aria-hidden="true" />}
            {link.label}
          </a>
        ))}
      </nav>
      <Menu links={LINKS} onGo={go} />
      <ThemeToggle />
    </header>
  );
}
