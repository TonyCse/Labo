import * as THREE from 'three';
import type { BizarreTuning } from '../config';
import { backgroundUniforms } from './backgroundGlsl';
import { GLASS_MAP } from '../glass.constants';
import { BUTTON_FS } from './buttonShader';
import { GLASS_FS, GLASS_VS } from './glassShader';
import { srgb } from './srgb';

// Matériau du verre (bouton « Explorer le lab », pastilles de la formule) : uniforms et réglages communs.

/** Lumière par défaut (direction écran, y vers le bas) : en haut, un peu à gauche. */
export const GLASS_LIGHT = new THREE.Vector2(-0.3, -1).normalize();
const FOCUS_INK = '#0e0e12';

/**
 * `overlay` : calque prémultiplié mêlé à ce qui est dessous (pastilles : devant la fiole, les unes
 * devant les autres, ombre de couleur posée dessous) ; sinon opaque, le fond redessiné autour (bouton).
 */
export function createGlassMaterial(overlay = false) {
  return new THREE.ShaderMaterial({
    vertexShader: GLASS_VS,
    fragmentShader: GLASS_FS,
    defines: overlay ? { OVERLAY: '' } : {},
    uniforms: {
      ...backgroundUniforms,
      uQuad: { value: new THREE.Vector4() },
      uCenter: { value: new THREE.Vector2() },
      uHalf: { value: new THREE.Vector2(1, 1) },
      uBevel: { value: 16 },
      uRefract: { value: 0 },
      uDispersion: { value: 0 },
      uFrost: { value: 0 },
      uFrostBlur: { value: 0 },
      uGlass: { value: new THREE.Vector3(1, 1, 1) },
      uAccent: { value: new THREE.Vector3() },
      uBandColor: { value: new THREE.Vector3() },
      uTint: { value: 0 },
      uShade: { value: 0 },
      uEdgeTint: { value: 0 },
      uRim: { value: 0 },
      uRimWidth: { value: 2 },
      uBottomLight: { value: 0 },
      uSpecular: { value: 0 },
      uSpecularLow: { value: 0 },
      uGlint: { value: 0 },
      uBand: { value: 0 },
      uBandWidth: { value: 4 },
      uHalo: { value: 0 },
      uHaloSpread: { value: 16 },
      uShadow: { value: 0 },
      uShadowBlur: { value: 10 },
      uShadowOffset: { value: 0 },
      uHover: { value: 0 },
      uLight: { value: GLASS_LIGHT.clone() },
      uPointer: { value: new THREE.Vector2(-1e4, -1e4) },
      uHoverGlow: { value: 0 },
      uGlowWhite: { value: 0.45 },
      uHoverRim: { value: 0 },
      uFocus: { value: 0 },
      uFocusGap: { value: 5 },
      uFocusWidth: { value: 2 },
      uFocusColor: { value: new THREE.Vector3() },
      uFade: { value: 1 },
      ...(overlay
        ? {
            uGlowColor: { value: new THREE.Vector3() },
            uContactColor: { value: new THREE.Vector3() },
            uCausticColor: { value: new THREE.Vector3() },
            uGlow: { value: 0 },
            uContact: { value: 0 },
            uCaustic: { value: 0 },
            uGlowPos: { value: new THREE.Vector2() },
            uGlowSize: { value: new THREE.Vector2(1, 1) },
          }
        : {}),
    },
    depthTest: false,
    depthWrite: false,
    ...(overlay ? { transparent: true, premultipliedAlpha: true, blending: THREE.NormalBlending } : {}),
  });
}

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

/** Réglages communs du verre (`button` de BZ_TUNING), hors taille, teinte et états. */
export function applyGlassTuning(u: THREE.ShaderMaterial['uniforms'], t: BizarreTuning['button']) {
  u.uRefract.value = t.refraction;
  u.uDispersion.value = t.dispersion;
  u.uFrost.value = t.frost;
  u.uFrostBlur.value = t.frostBlur;
  srgb(t.glassColor, u.uGlass.value as THREE.Vector3);
  u.uRim.value = t.rim;
  u.uRimWidth.value = t.rimWidth;
  u.uBottomLight.value = t.bottomLight;
  u.uSpecular.value = t.specular;
  u.uSpecularLow.value = t.specularLow;
  u.uGlint.value = t.glint;
  u.uBand.value = t.band;
  u.uBandWidth.value = t.bandWidth;
  u.uHaloSpread.value = t.haloSpread;
  u.uHoverGlow.value = t.hoverGlow;
  u.uHoverRim.value = t.hoverRim;
  u.uFocusGap.value = t.focusGap;
  u.uFocusWidth.value = t.focusWidth;
  srgb(FOCUS_INK, u.uFocusColor.value as THREE.Vector3);
}

const mixA = new THREE.Vector3();
const mixB = new THREE.Vector3();
const WHITE = new THREE.Vector3(1, 1, 1);

/** Bande sous le bord bas : accent → ton clair (`bandMix`), puis vers le blanc (`bandLift`). */
export function bandColor(accent: string, light: string, bandMix: number, bandLift: number, target: THREE.Vector3) {
  return target.copy(srgb(accent, mixA)).lerp(srgb(light, mixB), bandMix).lerp(WHITE, bandLift);
}
