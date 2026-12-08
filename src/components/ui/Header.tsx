'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { SWITCHER_ENABLED, useContactVariant } from '@/components/contact/contactVariant';
import { VariantMenu } from '@/components/contact/VariantMenu';
import { variantDef } from '@/components/contact/variants/registry';
import { GlassButton, trackSheen } from './GlassButton';
import { GlassPanel } from './GlassPanel';
import { ThemeToggle } from './ThemeToggle';

const LINKS = [
  { href: '#manifeste', label: 'Manifeste', index: '01' },
  { href: '#recette', label: 'La recette', index: '02' },
  { href: '#tunnel', label: 'La réaction', index: '03' },
  // Libellé de la scène : celui de la variante de contact active
  { href: '#univers', label: 'Le nouvel univers', index: '04' },
  { href: '#contact', label: 'Contact', index: '05' },
] as const;

function FlaskGlyph() {
  return (
    <svg width="18" height="22" viewBox="0 0 18 22" fill="none" aria-hidden="true">
      <path
        d="M6.6 1.5h4.8M7.3 1.5v5.2a7 7 0 1 0 3.4 0V1.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M3.4 13.6a5.6 5.6 0 0 0 11.2 0Z" fill="#FFD21F" />
    </svg>
  );
}

/**
 * En-tête flottant (Spatial × Liquid Glass) : logo, choix de la fin du parcours (démo, previews),
 * thème, menu. Un seul des deux menus ouvert à la fois.
 */
export function Header() {
  const [menu, setMenu] = useState<'main' | 'variant' | null>(null);
  const open = menu === 'main';
  const onVariantMenu = useCallback(
    (value: boolean) => setMenu((current) => (value ? 'variant' : current === 'variant' ? null : current)),
    [],
  );
  const menuId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const stageLabel = useContactVariant((s) => variantDef(s.variant).menuLabel);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenu(null);
      button.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-4 pt-4 sm:px-6 sm:pt-5" data-ui>
      <div className="mx-auto flex max-w-[1440px] items-start justify-between">
        {/* Groupe de gauche (mesuré par la variante « cartes » pour ranger son mot dans l'en-tête) */}
        <div className="relative flex items-center gap-2">
          <a
            href="#top"
            className="glass glass--pill glass--refract flex h-11 items-center gap-2 pl-3.5 pr-4"
            onPointerMove={trackSheen}
            aria-label="Labo, retour en haut de page"
          >
            <FlaskGlyph />
            <span className="font-display text-[1.02rem] font-bold tracking-[-0.03em]">Labo</span>
          </a>
          {SWITCHER_ENABLED && <VariantMenu open={menu === 'variant'} onOpenChange={onVariantMenu} />}
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <GlassButton
            ref={button}
            icon
            refract
            aria-expanded={open}
            aria-controls={menuId}
            aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'}
            onClick={() => setMenu((current) => (current === 'main' ? null : 'main'))}
          >
            <span className="relative block h-3 w-[18px]" aria-hidden="true">
              <span
                className={`absolute left-0 h-[1.6px] w-full rounded-full bg-current transition-transform duration-500 ease-[var(--ease-glass)] ${
                  open ? 'top-[5px] rotate-45' : 'top-0.5'
                }`}
              />
              <span
                className={`absolute left-0 h-[1.6px] w-full rounded-full bg-current transition-transform duration-500 ease-[var(--ease-glass)] ${
                  open ? 'top-[5px] -rotate-45' : 'top-[9px]'
                }`}
              />
            </span>
          </GlassButton>
        </div>
      </div>

      <nav id={menuId} aria-label="Menu principal" hidden={!open} className="mx-auto mt-3 flex max-w-[1440px] justify-end">
        <GlassPanel refract className="w-full max-w-xs p-3" style={{ background: 'var(--glass-bg-strong)' }}>
          <ul className="flex flex-col">
            {LINKS.map((link) => (
              <li key={link.label}>
                <a
                  href={link.href}
                  onClick={() => setMenu(null)}
                  className="group flex items-baseline gap-4 rounded-2xl px-3 py-3 transition-colors hover:bg-[var(--fg-faint)]"
                >
                  <span className="micro">{link.index}</span>
                  <span className="font-display text-lg tracking-[-0.02em]">
                    {link.href === '#univers' ? stageLabel : link.label}
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </GlassPanel>
      </nav>
    </header>
  );
}
