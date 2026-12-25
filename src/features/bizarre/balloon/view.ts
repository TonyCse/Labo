import * as THREE from 'three';
import { CAMERA } from '../config';

// Caméra du ballon, partagée avec les cartes du contact (`canvas/Cards.tsx`) : écrite à chaque image par
// `canvas/Balloon.tsx` (priorité -1) dès que le ballon est dessiné, et encore après l'éclatement (les cartes
// restent : la caméra suit le redimensionnement). Matrices en uniforms partagés (même profondeur ramenée dans
// [0, 0.5] : les lambeaux et les cartes se cachent l'un l'autre).

export const balloonView = {
  camera: new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.02, 80),
  uniforms: {
    uViewM: { value: new THREE.Matrix4() },
    uProjM: { value: new THREE.Matrix4() },
    uCamPos: { value: new THREE.Vector3() },
  },
  /** Caméra à jour cette image (ballon dessiné ou éclaté). */
  live: false,
  /** Distance de la caméra au centre visé, une fois la marche finie (ballon gonflé, de face). */
  distance: 6,
  /** Centre visé (monde). */
  target: new THREE.Vector3(),
  /** Ballon gonflé : centre (y) et rayon. */
  center: 0,
  radius: 1,
  /** Teinte profonde du latex (sRGB) : encre du dos des cartes. */
  ink: '#b8407a',
};
