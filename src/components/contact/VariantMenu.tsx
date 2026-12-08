'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useId, useRef } from 'react';
import { goToSection } from '@/components/sections/steps';
import { GlassButton } from '@/components/ui/GlassButton';
import { GlassPanel } from '@/components/ui/GlassPanel';
import { useLab } from '@/store/useLab';
import { replayVariant, selectVariant, useContactVariant } from './contactVariant';
import { initSound, setSoundEnabled, useSound } from './sound';
import { CONTACT_VARIANTS, readyVariant } from './variants/registry';
import type { ContactVariantId } from './variants/types';

// Choix de la fin du parcours (démo, previews) : bouton burger à côté du logo, ouvert dès l'accueil.
// Trois variantes (radios natives), « Voir la scène » (« Rejouer » une fois sur place), son des
// variantes (coupé par défaut). Raccourcis Alt+1/2/3 hors champs de saisie, menu ouvert ou non.

const TEXT_FIELD = 'input:not([type=radio]):not([type=checkbox]), textarea, select, [contenteditable=""], [contenteditable="true"]';

/** Choisit une variante ; si l'on est déjà à la fin du parcours, on revoit son intro. */
function choose(id: ContactVariantId) {
  if (!readyVariant(id)) return;
  const changed = id !== useContactVariant.getState().variant;
  selectVariant(id);
  if (!changed || useLab.getState().phase !== 'universe') return;
  // La nouvelle scène est en place (hauteur comprise) deux images plus tard
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      ScrollTrigger.refresh();
      goToSection('univers', { immediate: true });
    }),
  );
}

/** Mène à la scène de la variante (ou la rejoue si l'on y est) et relance son intro. */
function showStage() {
  replayVariant();
  goToSection('univers');
}

interface VariantMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function VariantMenu({ open, onOpenChange }: VariantMenuProps) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const variant = useContactVariant((s) => s.variant);
  const atStage = useLab((s) => s.phase === 'universe');
  const sound = useSound((s) => s.enabled);
  const current = CONTACT_VARIANTS.find((item) => item.id === variant);

  // Raccourcis Alt+1/2/3 (partout, hors champs de saisie) ; préférence du son
  useEffect(() => {
    initSound();
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      const match = /^(?:Digit|Numpad)([1-3])$/.exec(event.code);
      if (!match) return;
      if (event.target instanceof Element && event.target.closest(TEXT_FIELD)) return;
      const found = CONTACT_VARIANTS.find((item) => item.number === Number(match[1]));
      if (!found?.ready) return;
      event.preventDefault();
      choose(found.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Ouvert : le choix courant prend le focus ; Échap ou un clic ailleurs referme
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLInputElement>('input:checked')?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      onOpenChange(false);
      button.current?.focus();
    };
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={root}>
      <GlassButton
        ref={button}
        icon
        refract
        aria-expanded={open}
        aria-controls={id}
        aria-label={open ? 'Fermer le choix de la fin' : 'Choisir la fin du parcours'}
        title={current ? `Fin du parcours : ${current.label}` : undefined}
        onClick={() => onOpenChange(!open)}
      >
        <span className="variant-burger" data-open={open} aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </GlassButton>

      <div id={id} hidden={!open} className="variant-menu" data-ui>
        <GlassPanel refract className="p-2.5" style={{ background: 'var(--glass-bg-strong)' }}>
          <fieldset className="variant-menu__group">
            <legend className="micro variant-menu__legend">Fin du parcours</legend>
            {CONTACT_VARIANTS.map((item) => (
              <label
                key={item.id}
                className="variant-menu__option"
                title={item.ready ? `Alt + ${item.number}` : 'Bientôt'}
              >
                <input
                  type="radio"
                  name="contact-variant"
                  value={item.id}
                  checked={variant === item.id}
                  disabled={!item.ready}
                  onChange={() => choose(item.id)}
                />
                <span className="micro" aria-hidden="true">
                  0{item.number}
                </span>
                <span className="variant-menu__text">
                  <span className="font-display text-lg leading-tight tracking-[-0.02em]">{item.label}</span>
                  <span className="variant-menu__hint">{item.description}</span>
                </span>
                <span className="variant-menu__check" aria-hidden="true" />
              </label>
            ))}
          </fieldset>

          <div className="variant-menu__actions">
            <button
              type="button"
              className="variant-menu__action"
              onClick={() => {
                onOpenChange(false);
                showStage();
              }}
            >
              <span aria-hidden="true">{atStage ? '↺' : '↓'}</span>
              {atStage ? 'Rejouer la scène' : 'Voir la scène'}
            </button>
            <button
              type="button"
              className="variant-menu__action"
              aria-pressed={sound}
              onClick={() => setSoundEnabled(!sound)}
            >
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M2.5 6h2.2L8 3.2v9.6L4.7 10H2.5z" fill="currentColor" />
                {sound ? (
                  <path
                    d="M10.6 5.4a3.6 3.6 0 0 1 0 5.2M12.4 3.6a6.1 6.1 0 0 1 0 8.8"
                    stroke="currentColor"
                    strokeWidth="1.3"
                    strokeLinecap="round"
                  />
                ) : (
                  <path d="m10.5 6 3.5 4m0-4-3.5 4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                )}
              </svg>
              Son
            </button>
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}
