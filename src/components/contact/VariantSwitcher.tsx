'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect } from 'react';
import { goToSection } from '@/components/sections/steps';
import { trackSheen } from '@/components/ui/GlassButton';
import { useLab } from '@/store/useLab';
import { replayVariant, selectVariant, useContactVariant } from './contactVariant';
import { CONTACT_VARIANTS, readyVariant } from './variants/registry';
import type { ContactVariantId } from './variants/types';

// Sélecteur des variantes du contact (démo, previews) : pilule de verre en bas à gauche, visible
// quand la fin du parcours est à l'écran. Raccourcis Alt+1/2/3 (hors champs de saisie).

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

function replay() {
  replayVariant();
  goToSection('univers');
}

export function VariantSwitcher() {
  const variant = useContactVariant((s) => s.variant);
  const visible = useLab((s) => s.phase === 'universe');

  useEffect(() => {
    const html = document.documentElement;
    html.toggleAttribute('data-switcher', true);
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
    return () => {
      window.removeEventListener('keydown', onKey);
      html.removeAttribute('data-switcher');
    };
  }, []);

  return (
    <div className="variant-switcher glass glass--pill" data-ui data-visible={visible} onPointerMove={trackSheen}>
      <fieldset className="variant-switcher__group">
        <legend className="sr-only">Variante du contact</legend>
        {CONTACT_VARIANTS.map((item) => (
          <label
            key={item.id}
            className="variant-switcher__option"
            title={item.ready ? `${item.label} (Alt + ${item.number})` : `${item.label} : bientôt`}
          >
            <input
              type="radio"
              name="contact-variant"
              value={item.id}
              checked={variant === item.id}
              disabled={!item.ready}
              onChange={() => choose(item.id)}
            />
            <span>
              {item.number}
              <span className="variant-switcher__label">
                <span aria-hidden="true">· </span>
                {item.label}
              </span>
            </span>
          </label>
        ))}
      </fieldset>
      <button type="button" className="variant-switcher__replay" onClick={replay}>
        <span aria-hidden="true">↺</span>
        <span className="variant-switcher__label">Rejouer</span>
      </button>
    </div>
  );
}
