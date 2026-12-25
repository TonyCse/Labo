import * as THREE from 'three';

// Cible où la scène est rendue quand le verre doit la réfracter. Elle doit recevoir exactement l'image de
// l'écran : mêmes programmes (sortie encodée en sRGB, mélanges des calques transparents sur des valeurs
// sRGB, couleur de fond), même antialiasing. three ne garde la sortie sRGB que pour l'écran ou une cible
// marquée XR (`isXRRenderTarget` : espace de sortie = `texture.colorSpace`, format multi-échantillons forcé
// linéaire) ; la texture, elle, est créée en RGBA8 (espace « aucun » le temps de l'allocation : sinon
// SRGB8_ALPHA8 et l'encodage serait fait deux fois), puis marquée sRGB pour le choix des programmes.

type SceneTarget = THREE.WebGLRenderTarget & { isXRRenderTarget?: boolean };

export function createSceneTarget(samples: number): SceneTarget {
  const target: SceneTarget = new THREE.WebGLRenderTarget(1, 1, {
    samples,
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
  });
  target.isXRRenderTarget = true;
  return target;
}

/** Taille de la cible (px du tampon de dessin) ; allouée tout de suite (pas au premier rendu). */
export function sizeSceneTarget(gl: THREE.WebGLRenderer, target: SceneTarget, width: number, height: number) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (target.width === w && target.height === h && target.texture.colorSpace === THREE.SRGBColorSpace) return;
  target.texture.colorSpace = THREE.NoColorSpace;
  target.setSize(w, h);
  gl.initRenderTarget(target);
  target.texture.colorSpace = THREE.SRGBColorSpace;
}
