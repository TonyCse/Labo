import type * as THREE from 'three';

/** Texture de l'aurora du frame courant, relue par les panneaux cannelés (publiée à chaque frame). */
export const auroraShared: { texture: THREE.Texture | null } = { texture: null };
