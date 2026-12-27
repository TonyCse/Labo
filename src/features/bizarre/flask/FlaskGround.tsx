'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { burstRuntime, burstShape } from '../burst';
import { srgb } from '../canvas/srgb';
import { colorRuntime } from '../colors';
import { themeRuntime } from '../theme';
import { useBizarreTuning } from '../tuning';
import { flaskRuntime } from './flaskRuntime';

// Lumière au sol sous la fiole : lueur elliptique floue de la couleur du liquide (lumière passée au
// travers) et ombre de contact plus sombre au centre. Quad en px d'écran, dessiné après le mot et avant
// la fiole (qui le recouvre). Posées sous la fiole au repos, elles suivent sa dérive et respirent avec la
// flottaison : quand elle monte, l'ombre pâlit et s'étale, la lueur faiblit un peu. Fiole éclatée (fin de
// la page) : effacées sous la flaque du liquide répandu.

const GROUND_VS = /* glsl */ `
uniform vec2 uView;
uniform vec4 uQuad;
varying vec2 vPx;
void main() {
  vec2 f = position.xy + 0.5;
  vPx = uQuad.xy + vec2(f.x, 1.0 - f.y) * uQuad.zw;
  vec2 ndc = vec2(vPx.x / uView.x * 2.0 - 1.0, 1.0 - vPx.y / uView.y * 2.0);
  gl_Position = vec4(ndc, 0.0, 1.0);
}`;

const GROUND_FS = /* glsl */ `
uniform vec2 uGlowCenter;
uniform vec2 uGlowSize;
uniform float uGlow;
uniform vec3 uGlowColor;
uniform vec2 uShadowCenter;
uniform vec2 uShadowSize;
uniform float uShadow;
uniform vec3 uShadowColor;
varying vec2 vPx;
void main() {
  // Lueur : gaussienne large, plus serree au-dessus (le ballon la cache)
  vec2 d = (vPx - uGlowCenter) / uGlowSize;
  d.y *= d.y < 0.0 ? 1.6 : 1.0;
  float glow = uGlow * exp(-0.5 * dot(d, d));
  vec2 e = (vPx - uShadowCenter) / uShadowSize;
  float shade = uShadow * exp(-0.5 * dot(e, e));
  // Premultiplie (sRGB) : lueur puis ombre de contact par-dessus
  vec3 col = uGlowColor * glow * (1.0 - shade) + uShadowColor * shade;
  gl_FragColor = vec4(col, glow + shade * (1.0 - glow));
}`;

const toneA = new THREE.Vector3();
const toneB = new THREE.Vector3();

export function FlaskGround() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GROUND_VS,
        fragmentShader: GROUND_FS,
        uniforms: {
          uView: { value: new THREE.Vector2(1, 1) },
          uQuad: { value: new THREE.Vector4() },
          uGlowCenter: { value: new THREE.Vector2() },
          uGlowSize: { value: new THREE.Vector2(1, 1) },
          uGlow: { value: 0 },
          uGlowColor: { value: new THREE.Vector3() },
          uShadowCenter: { value: new THREE.Vector2() },
          uShadowSize: { value: new THREE.Vector2(1, 1) },
          uShadow: { value: 0 },
          uShadowColor: { value: new THREE.Vector3() },
        },
        transparent: true,
        premultipliedAlpha: true,
        blending: THREE.NormalBlending,
        depthTest: false,
        depthWrite: false,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ size }) => {
    const { ground, burst, dark: night } = useBizarreTuning.getState();
    // Mode sombre : l'ombre de contact s'efface (invisible sur le noir), la lueur grandit
    const k = themeRuntime.dark;
    const mix = (n: number) => THREE.MathUtils.lerp(1, n, k);
    const on = flaskRuntime.present ? burstShape(burstRuntime.t, burst.duration).ground : 0;
    const u = material.uniforms;
    const R = flaskRuntime.radius;
    const bottom = flaskRuntime.restY + R;
    const x = flaskRuntime.x;
    // Hauteur de la fiole au-dessus de sa pose de repos (rayons)
    const lift = R > 0 ? (flaskRuntime.restY - flaskRuntime.y) / R : 0;
    const spread = Math.max(0.5, 1 + ground.shadowLift * 0.5 * lift);
    (u.uView.value as THREE.Vector2).set(size.width, size.height);
    // Quad élargi en sombre : sur le noir, la queue de la lueur se verrait à son bord (sur le papier, non)
    const half = 3 * R * mix(1.5);
    (u.uQuad.value as THREE.Vector4).set(x - half, bottom - 0.6 * R, 2 * half, 1.4 * R);
    (u.uGlowCenter.value as THREE.Vector2).set(x + ground.glowX * R, bottom + ground.glowY * R);
    (u.uGlowSize.value as THREE.Vector2).set(ground.glowWidth * mix(night.glowWidth) * R, ground.glowHeight * mix(night.glowHeight) * R);
    u.uGlow.value = Math.min(1, on * ground.glow * mix(night.glow) * Math.max(0, 1 - ground.glowLift * lift));
    (u.uGlowColor.value as THREE.Vector3).copy(srgb(colorRuntime.mid, toneA)).lerp(srgb(colorRuntime.light, toneB), 0.52);
    (u.uShadowCenter.value as THREE.Vector2).set(x, bottom + 0.06 * R);
    (u.uShadowSize.value as THREE.Vector2).set(ground.shadowWidth * R * spread, ground.shadowHeight * R * spread);
    u.uShadow.value = on * ground.shadow * mix(night.shadow) * Math.max(0, Math.min(1.5, 1 - ground.shadowLift * lift));
    srgb(colorRuntime.dark, u.uShadowColor.value as THREE.Vector3);
  });

  return (
    <mesh material={material} renderOrder={0} frustumCulled={false}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
