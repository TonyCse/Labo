import * as THREE from 'three';
import { CAMERA } from '../config';
import { BALLOON_WALK } from '../portal';

// Caméra du ballon, partagée avec les cartes du contact (`canvas/Cards.tsx`) : écrite à chaque image par
// `canvas/Balloon.tsx` (priorité -1) dès que le ballon est dessiné, et encore après l'éclatement (les cartes
// restent : la caméra suit le redimensionnement). Matrices en uniforms partagés (même profondeur ramenée dans
// [0, 0.5] : les lambeaux et les cartes se cachent l'un l'autre). Galaxie dedans : de la sortie du tunnel à la
// fermeture du nœud, c'est la vraie (le tunnel, ses objets de l'espace), rendue par `canvas/Portal.tsx` avec une
// caméra calée sur celle du ballon (`galaxy`) ; ensuite les étoiles dessinées par le shader du ballon.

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
  /** Ballon courant (gonflement de cette image) : centre (y) et rayon. */
  body: { center: 0, radius: 1 },
  /** Teinte profonde du latex (sRGB) : encre du dos des cartes. */
  ink: '#b8407a',
  /**
   * Vraie galaxie dans le ballon : image étalonnée du tunnel (sRGB, à l'échelle de l'écran) et sa part
   * (0 → 1 ; 0 : étoiles du shader du ballon). Texture posée par le portail, part écrite par le ballon.
   */
  galaxy: { texture: null as THREE.Texture | null, share: 0 },
};

const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const look = new THREE.Matrix4();
const aim = new THREE.Vector3();

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Pose de la caméra du ballon pendant la marche (`walk` 0 → 1) : dans le ballon, sur l'axe, `start` sous le centre
 * visé, le regard vers le haut de la paroi ; recul le long de l'axe en distance logarithmique jusqu'à `distance`,
 * puis tour (élévation, azimut) jusqu'à la face. Centre visé à (0, `centerY`, 0).
 */
export function walkPose(walk: number, centerY: number, distance: number, position: THREE.Vector3, quaternion: THREE.Quaternion) {
  const start = BALLOON_WALK.start;
  const reach = Math.min(walk / BALLOON_WALK.reach, 1);
  const back = 1 - Math.pow(1 - reach, BALLOON_WALK.ease);
  const elevation = THREE.MathUtils.lerp(-89.3, 3, smoothstep(0.4, 0.95, walk)) * DEG;
  const azimuth = THREE.MathUtils.lerp(-38, 0, smoothstep(0.4, 1, walk)) * DEG;
  const dist = Math.exp(THREE.MathUtils.lerp(Math.log(start), Math.log(Math.max(distance, start)), back));
  aim.set(0, centerY, 0);
  position.set(Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth)).multiplyScalar(dist).add(aim);
  look.lookAt(position, aim, UP);
  quaternion.setFromRotationMatrix(look);
  return dist;
}

/**
 * Part de la vraie galaxie dans le ballon (2026-12-26, demandé : « voir le contenu de la galaxie jusqu'à la
 * fermeture complète du ballon ») : pleine du relais jusqu'à la fermeture du nœud (`closeTo` de la marche), puis
 * relayée par les étoiles du shader pendant le tour. Mouvement réduit : les étoiles du shader seules.
 */
export function galaxyShare(walk: number, closeTo: number, reduced: boolean) {
  return reduced ? 0 : 1 - smoothstep(closeTo, closeTo + 0.14, walk);
}
