import * as THREE from 'three';
import { backgroundUniforms } from './backgroundGlsl';
import { GLASS_MAP } from '../glass.constants';
import { BUTTON_FS } from './buttonShader';
import { GLASS_VS } from './glassShader';
import { srgb } from './srgb';

// Matériau du verre du bouton « Explorer le lab » (les pastilles de la formule : canvas/glassLayer).

/** Lumière par défaut (direction écran, y vers le bas) : en haut, un peu à gauche. */
export const GLASS_LIGHT = new THREE.Vector2(-0.3, -1).normalize();
const FOCUS_INK = '#0e0e12';

/**
 * Bouton « Explorer le lab » : verre de la maquette rejoué d'après sa carte (`GLASS_MAP`, chargée à part :
 * `uGlassMap`, `uMapReady`), opaque, le fond redessiné autour.
 */
export function createButtonMaterial() {
  const [g, a, l] = GLASS_MAP.ranges;
  return new THREE.ShaderMaterial({
    vertexShader: GLASS_VS,
    fragmentShader: BUTTON_FS,
    uniforms: {
      ...backgroundUniforms,
      uQuad: { value: new THREE.Vector4() },
      uCenter: { value: new THREE.Vector2() },
      uHalf: { value: new THREE.Vector2(1, 1) },
      uGlassMap: { value: null as THREE.Texture | null },
      uMapBox: { value: new THREE.Vector4(GLASS_MAP.x, GLASS_MAP.y, GLASS_MAP.width, GLASS_MAP.height) },
      uMapPill: { value: new THREE.Vector4(GLASS_MAP.cx, GLASS_MAP.cy, GLASS_MAP.radius, GLASS_MAP.segment) },
      uRangeLo: { value: new THREE.Vector3(g[0], a[0], l[0]) },
      uRangeHi: { value: new THREE.Vector3(g[1], a[1], l[1]) },
      uMapReady: { value: 0 },
      uAccent: { value: new THREE.Vector3() },
      uClear: { value: new THREE.Vector3() },
      uInner: { value: 1 },
      uOuter: { value: 1 },
      uAbove: { value: 1 },
      uBelow: { value: 1 },
      uSee: { value: 1 },
      uBevel: { value: 16 },
      uRefract: { value: 0 },
      uDispersion: { value: 0 },
      uFrostBlur: { value: 0 },
      uHover: { value: 0 },
      uLight: { value: GLASS_LIGHT.clone() },
      uPointer: { value: new THREE.Vector2(-1e4, -1e4) },
      uSpecular: { value: 0 },
      uHoverGlow: { value: 0 },
      uGlowWhite: { value: 0.45 },
      uHoverRim: { value: 0 },
      uFocus: { value: 0 },
      uFocusGap: { value: 5 },
      uFocusWidth: { value: 2 },
      uFocusColor: { value: srgb(FOCUS_INK, new THREE.Vector3()) },
      uFade: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
  });
}

/** Carte du verre du bouton : données (ni sRGB ni retournement), mipmaps (petits écrans). */
export function loadButtonMap(onLoad: (texture: THREE.Texture) => void) {
  const texture = new THREE.TextureLoader().load(GLASS_MAP.url, onLoad);
  texture.flipY = false;
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}
