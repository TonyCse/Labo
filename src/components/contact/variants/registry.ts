import { UNIVERSE_VH } from '@/config/experience';
import type { ContactVariantId } from './types';

// Variantes de la fin du parcours (après le tunnel) : chacune remplace la scène qui suit le tunnel
// et met en scène le formulaire partagé. Métadonnées seulement : la partie 3D est chargée à la
// demande par `ContactStage` (canvas), la partie DOM par `ContactSection`.

export interface ContactVariantDef {
  id: ContactVariantId;
  number: 1 | 2 | 3;
  /** Libellé du sélecteur. */
  label: string;
  /** Entrée du menu qui mène à la scène. */
  menuLabel: string;
  /** Hauteur de la scène épinglée (vh), sortie du tunnel comprise. */
  stageVh: number;
  /** Variante branchée (les autres restent grisées dans le sélecteur). */
  ready: boolean;
}

export const CONTACT_VARIANTS: readonly ContactVariantDef[] = [
  { id: 'eyes', number: 1, label: 'Yeux', menuLabel: 'Le nouvel univers', stageVh: UNIVERSE_VH, ready: true },
  { id: 'balloon', number: 2, label: 'Ballon', menuLabel: 'Le ballon', stageVh: 300, ready: false },
  { id: 'cards', number: 3, label: 'Cartes', menuLabel: 'Les cartes', stageVh: 300, ready: false },
];

export const DEFAULT_VARIANT: ContactVariantId = 'eyes';

export const variantDef = (id: ContactVariantId) => CONTACT_VARIANTS.find((variant) => variant.id === id)!;

/** Identifiant de variante branchée, ou null. */
export function readyVariant(value: string | null | undefined): ContactVariantId | null {
  const found = CONTACT_VARIANTS.find((variant) => variant.id === value);
  return found?.ready ? found.id : null;
}
