import type * as THREE from 'three';

// Mot BIZARRE tel qu'il est dessiné (écrit par BizarreWord) : la fiole le relit à travers son verre.

export const wordRuntime = {
  texture: null as THREE.Texture | null,
  /** Rectangle de la texture à l'écran (px CSS). */
  rect: { left: 0, top: 0, width: 1, height: 1 },
  /** Dessiné et affiché (police chargée, focus). */
  visible: false,
};
