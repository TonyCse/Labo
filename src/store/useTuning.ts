import { create } from 'zustand';
import { TUNING_DEFAULTS, type Tuning } from '@/config/experience';

// Réglages visuels vivants : initialisés depuis la config, modifiés par Leva en ?debug.
// Lecture par frame : useTuning.getState() dans useFrame (aucun re-render).
// Réglages structurels (comptes, options) : sélecteurs React (re-render seulement au changement).
export const useTuning = create<Tuning>(() => structuredClone(TUNING_DEFAULTS));

/** Met à jour une section des réglages (utilisé par le panneau Leva). */
export function patchTuning<K extends keyof Tuning>(section: K, values: Partial<Tuning[K]>) {
  useTuning.setState((state) => ({ [section]: { ...state[section], ...values } }) as Pick<Tuning, K>);
}
