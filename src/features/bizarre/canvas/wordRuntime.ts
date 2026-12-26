import type * as THREE from 'three';

// Mots géants tels qu'ils sont dessinés (écrits par BizarreWords à chaque image) : la fiole relit au
// travers de son verre les deux mots à l'écran (au plus deux à la fois : l'un part, l'autre arrive).

export interface WordSlot {
  on: boolean;
  /** Rectangle de l'image du mot à l'écran (px CSS). */
  rect: { left: number; top: number; width: number; height: number };
  /** Sa case dans l'atlas (UV, origine en bas à gauche). */
  uv: { x: number; y: number; w: number; h: number };
}

const slot = (): WordSlot => ({ on: false, rect: { left: 0, top: 0, width: 1, height: 1 }, uv: { x: 0, y: 0, w: 1, h: 1 } });

export const wordRuntime = {
  /** Atlas des mots (BIZARRE puis le manifeste). */
  texture: null as THREE.Texture | null,
  slots: [slot(), slot()] as [WordSlot, WordSlot],
};
