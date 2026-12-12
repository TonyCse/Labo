'use client';

import { LIQUID_FORMULAS } from '@/config/experience';
import { useLab } from '@/store/useLab';
import { GlassButton } from './GlassButton';

/** Étiquette de la formule en cours (change à chaque secousse). */
export function FormulaLabel() {
  const index = useLab((s) => s.paletteIndex);
  const formula = LIQUID_FORMULAS[index] ?? LIQUID_FORMULAS[0];
  return (
    <p className="micro flex items-center gap-2.5" aria-live="polite">
      <span
        className="inline-block size-2.5 rounded-full shadow-[0_0_0_3px_var(--fg-faint)] transition-colors duration-700"
        style={{ backgroundColor: formula.color }}
        aria-hidden="true"
      />
      <span>
        Formule n° {String(index + 1).padStart(2, '0')} — <span className="text-[var(--fg)]">{formula.name}</span>
      </span>
    </p>
  );
}

/**
 * Alternative clavier / lecteur d'écran au clic sur la fiole : invisible, elle n'apparaît qu'au
 * focus clavier (pas de bouton « Secouer » à l'écran, v2).
 */
export function ShakeButton() {
  return (
    <GlassButton
      refract
      className="sr-only focus-visible:not-sr-only"
      onClick={() => useLab.getState().shakeFlask()}
      aria-label="Secouer la fiole et changer de formule"
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path
          d="M2 9.5c1.6-3 3.4-3 5 0s3.4 3 5 0M2 5c1.6-3 3.4-3 5 0s3.4 3 5 0"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
      Secouer
    </GlassButton>
  );
}
