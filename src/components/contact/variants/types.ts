import type { ContactEvents } from '../contactEvents';

export type ContactVariantId = 'eyes' | 'balloon' | 'cards';

/**
 * Contrat commun des variantes du contact. La partie DOM (scène épinglée) et la partie 3D (montée
 * dans le canvas unique) reçoivent les mêmes props ; elles se parlent par des modules sans React.
 */
export interface ContactVariantProps {
  /** Progression de la scène épinglée de la variante, 0 → 1 (lecture transiente, ex. dans useFrame). */
  progress: { readonly current: number };
  /** Événements du formulaire partagé : focus(champ), input, submitSuccess, submitError. */
  events: ContactEvents;
  /** Affiche le formulaire tout de suite (la variante décide quand il apparaît). */
  revealForm: () => void;
  reducedMotion: boolean;
  /** Incrémenté par « Rejouer » : la variante relance son intro. */
  replayKey: number;
}
