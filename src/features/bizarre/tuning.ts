import { create } from 'zustand';
import { BZ_TUNING, type BizarreTuning } from './config';

// Réglages vivants de /bizarre : initialisés depuis la config, modifiés par Leva en ?debug.
// Lecture par image : useBizarreTuning.getState() dans useFrame (aucun re-render).

export const useBizarreTuning = create<BizarreTuning>(() => structuredClone(BZ_TUNING));

export function patchBizarreTuning<K extends keyof BizarreTuning>(section: K, values: Partial<BizarreTuning[K]>) {
  useBizarreTuning.setState((state) => ({ [section]: { ...state[section], ...values } }) as Pick<BizarreTuning, K>);
}
