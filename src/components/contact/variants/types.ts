import type { ContactEvents } from '../contactEvents';

/**
 * Props communes des scènes de la fin du parcours (ballon, puis cartes). La partie DOM (scène
 * épinglée) et la partie 3D (montée dans le canvas unique) se parlent par des modules sans React ;
 * leur progression se lit dans `stageProgress` (stageScroll.ts).
 */
export interface StageProps {
  /** Événements du formulaire : focus(champ), input, submitSuccess, submitError. */
  events: ContactEvents;
  /** Affiche le formulaire tout de suite (la scène des cartes décide quand il apparaît). */
  revealForm: () => void;
  reducedMotion: boolean;
}
