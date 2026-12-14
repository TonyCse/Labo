'use client';

import { LIQUID_FORMULAS } from '@/config/experience';
import { useLab } from '@/store/useLab';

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
