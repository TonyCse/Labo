import { UNIVERSE_VH } from '@/config/experience';
import { BALLOON_STAGE_VH } from './balloon/balloon.config';
import { balloonColor } from './balloon/balloonColor';
import { CARDS_STAGE_VH } from './cards/cards.config';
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
  /** Une ligne pour le menu du choix de la fin (provisoire). */
  description: string;
  /** Hauteur de la scène épinglée (vh), sortie du tunnel comprise. */
  stageVh: number;
  /** Variante branchée (les autres restent grisées dans le sélecteur). */
  ready: boolean;
  /** Scène parcourue librement au défilement (chorégraphie scrubée) plutôt qu'un cran fixe. */
  free: boolean;
  /** Formulaire : colonne de droite, ou centré (dans la mise en scène). */
  panel: 'side' | 'center';
  /** Teinte de la lumière du bout du tunnel, du voile et du panneau (sinon : blanc, verre neutre). */
  tint?: () => string;
}

export const CONTACT_VARIANTS: readonly ContactVariantDef[] = [
  {
    id: 'eyes',
    number: 1,
    label: 'Yeux',
    menuLabel: 'Le nouvel univers',
    description: 'Des yeux qui vous suivent',
    stageVh: UNIVERSE_VH,
    ready: true,
    free: false,
    panel: 'side',
  },
  {
    id: 'balloon',
    number: 2,
    label: 'Ballon',
    menuLabel: 'Le ballon',
    description: 'Un ballon gonfle jusqu’à la punaise',
    stageVh: BALLOON_STAGE_VH,
    ready: true,
    free: true,
    panel: 'center',
    tint: () => balloonColor(),
  },
  {
    id: 'cards',
    number: 3,
    label: 'Cartes',
    menuLabel: 'Les cartes',
    description: 'Les cartes forment le mot',
    stageVh: CARDS_STAGE_VH,
    ready: true,
    free: true,
    panel: 'center',
  },
];

export const DEFAULT_VARIANT: ContactVariantId = 'eyes';

export const variantDef = (id: ContactVariantId) => CONTACT_VARIANTS.find((variant) => variant.id === id)!;

/** Identifiant de variante branchée, ou null. */
export function readyVariant(value: string | null | undefined): ContactVariantId | null {
  const found = CONTACT_VARIANTS.find((variant) => variant.id === value);
  return found?.ready ? found.id : null;
}
