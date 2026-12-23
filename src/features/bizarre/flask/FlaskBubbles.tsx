'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { srgb } from '../canvas/srgb';
import { colorRuntime } from '../colors';
import type { QualityTier } from '../config';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { layoutBubbles } from './bubbles';
import { flaskRuntime } from './flaskRuntime';
import { MODEL } from './geometry';

// Bulles de la fiole : billboards instanciés dans le repère du liquide (centre du ballon, verticale du
// monde), dessinés entre le corps de la fiole et sa surface. Mousse (et gouttes) : masse bleue saturée,
// liseré blanc franc côté lumière, bleu sombre dessous. Sous la surface (amas, colonne, éparses) :
// intérieur plus clair que le liquide, contour presque noir côté ombre, blanc côté lumière. Points
// spéculaires. La colonne monte en s'évasant, tout bouge doucement (figé en `?freeze` et en mouvement
// réduit).

const QUALITY_SHARE: Record<QualityTier, number> = { high: 1, medium: 0.75, low: 0.5 };

const BUBBLE_VS = /* glsl */ `
attribute vec4 aBubble;
attribute vec4 aMotion;
uniform float uTime;
uniform float uLevel;
uniform float uBottom;
uniform float uScale;
uniform float uJiggle;
uniform float uCone;
varying vec2 vUv;
varying float vKind;
varying float vFade;
void main() {
  vec3 c = aBubble.xyz;
  float r = aBubble.w;
  float kind = aMotion.x;
  float fade = 1.0;
  if (kind < 0.5 || kind > 3.5) {
    // Mousse et amas : fremissent sur place (nul a t = 0)
    float ph = aMotion.z * 6.2832;
    c.x += uJiggle * 0.004 * (sin(uTime * 0.9 + ph) - sin(ph));
    c.y += uJiggle * 0.003 * (sin(uTime * 1.3 + ph * 1.7) - sin(ph * 1.7));
  } else if (kind < 2.5) {
    // Colonne et eparses : montent du fond a la surface, en boucle ; la colonne s'evase en montant
    float bottom = kind < 1.5 ? uBottom : uBottom * 0.75;
    float span = max(uLevel - bottom, 1e-3);
    float y = mod(aMotion.z * span + aMotion.y * uTime, span);
    float k = y / span;
    c.y = bottom + y;
    if (kind < 1.5) {
      c.xz *= mix(uCone, 1.0, k);
      r *= 0.65 + 0.5 * k;
    }
    c.x += aMotion.w * (sin(uTime * 2.1 + aMotion.z * 20.0) - sin(aMotion.z * 20.0));
    fade = smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.93, 1.0, (y + r) / span));
  }
  vec4 mv = modelViewMatrix * vec4(c, 1.0);
  mv.xy += position.xy * 2.0 * r * uScale;
  vUv = position.xy * 2.0;
  vKind = kind;
  vFade = fade;
  gl_Position = projectionMatrix * mv;
}`;

const BUBBLE_FS = /* glsl */ `
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uLight;
uniform float uOutline;
uniform float uRimLight;
uniform float uInner;
uniform float uFoamInner;
uniform float uFoamWhite;
varying vec2 vUv;
varying float vKind;
varying float vFade;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float aa = max(fwidth(r) * 1.2, 1e-3);
  float outer = 1.0 - smoothstep(1.0 - aa, 1.0, r);
  bool foam = vKind < 0.5 || (vKind > 2.5 && vKind < 3.5);
  // Lumiere en haut a gauche : croissant blanc de ce cote, contour sombre de l'autre
  float facing = dot(vUv / max(r, 1e-3), normalize(vec2(-0.55, 0.85)));
  float inner0 = foam ? 0.55 : 0.7;
  float crescent = smoothstep(inner0, inner0 + 0.12, r) * (1.0 - smoothstep(0.88, 0.96, r)) * smoothstep(0.15, 0.65, facing);
  float shadowSide = smoothstep(0.7, 0.86, r) * smoothstep(0.1, -0.5, facing);
  vec3 c;
  float a;
  if (foam) {
    // Masse claire et brillante : interieur bleu eclairci vers le haut a gauche
    float lift = clamp(0.5 + 0.5 * dot(vUv, normalize(vec2(-0.55, 0.85))), 0.0, 1.0);
    c = mix(mix(uMid, uLight, 0.25 + 0.45 * lift), vec3(1.0), uFoamWhite);
    a = uFoamInner * mix(0.55, 1.0, smoothstep(0.3, 0.85, r)) * outer;
    c = mix(c, mix(uDark, uMid, 0.3), shadowSide * uOutline);
    a = max(a, shadowSide * uOutline);
  } else {
    // Sous la surface : interieur plus clair que le liquide, contour bleu nuit cote ombre
    c = mix(uMid, uLight, 0.5);
    a = uInner * (1.0 - smoothstep(0.5, 0.85, r)) * outer;
    float ring = (smoothstep(0.72, 0.88, r) * 0.35 + shadowSide) * outer * uOutline;
    c = mix(c, uDark * 0.25, min(ring, 1.0));
    a = max(a, min(ring, 1.0));
  }
  c = mix(c, vec3(1.0), crescent * uRimLight);
  a = max(a, crescent * uRimLight);
  // Points speculaires
  float spec = 1.0 - smoothstep(0.12, 0.2, length(vUv - vec2(-0.36, 0.45)));
  spec = max(spec, 0.6 * (1.0 - smoothstep(0.06, 0.12, length(vUv - vec2(0.34, -0.42)))));
  c = mix(c, vec3(1.0), spec);
  a = max(a, spec);
  gl_FragColor = vec4(c * a, a) * vFade;
}`;

export function FlaskBubbles() {
  const quality = useBizarre((s) => s.quality);
  const visible = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const tuning = useBizarreTuning((s) => s.bubbles);
  const level = useBizarreTuning((s) => s.flask.level);
  const wall = useBizarreTuning((s) => s.flaskGlass.wall);
  const share = QUALITY_SHARE[quality];

  const geometry = useMemo(() => {
    const layout = layoutBubbles(
      MODEL.outerRadius * wall,
      level,
      {
        foam: Math.round(tuning.foam * share),
        cluster: Math.round(tuning.cluster * share),
        column: Math.round(tuning.column * share),
        scatter: Math.round(tuning.scatter * share),
        spray: Math.round(tuning.spray * share),
      },
      { foam: tuning.foamSize, column: tuning.columnSize, foamHeight: tuning.foamHeight, columnSpread: tuning.columnSpread },
    );
    const plane = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('aBubble', new THREE.InstancedBufferAttribute(layout.bubbles, 4));
    geometry.setAttribute('aMotion', new THREE.InstancedBufferAttribute(layout.motion, 4));
    geometry.instanceCount = layout.count;
    return geometry;
  }, [
    tuning.foam,
    tuning.cluster,
    tuning.column,
    tuning.scatter,
    tuning.spray,
    tuning.foamSize,
    tuning.columnSize,
    tuning.foamHeight,
    tuning.columnSpread,
    share,
    level,
    wall,
  ]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: BUBBLE_VS,
        fragmentShader: BUBBLE_FS,
        uniforms: {
          uTime: { value: 0 },
          uLevel: { value: 0 },
          uBottom: { value: -0.5 },
          uScale: { value: 1 },
          uJiggle: { value: 1 },
          uCone: { value: 0.4 },
          uDark: { value: new THREE.Vector3() },
          uMid: { value: new THREE.Vector3() },
          uLight: { value: new THREE.Vector3() },
          uOutline: { value: 1 },
          uRimLight: { value: 1 },
          uInner: { value: 0.3 },
          uFoamInner: { value: 0.6 },
          uFoamWhite: { value: 0 },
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

  const mesh = useRef<THREE.Mesh>(null);
  const clock = useRef(0);

  useFrame((_, delta) => {
    const m = mesh.current;
    if (!m) return;
    const state = useBizarre.getState();
    const { bubbles, flask, flaskGlass } = useBizarreTuning.getState();
    const animate = !state.freeze && !state.reducedMotion;
    clock.current = animate ? clock.current + Math.min(delta, 0.1) * bubbles.speed : 0;
    m.position.set(flaskRuntime.worldX, flaskRuntime.worldY, 0);
    m.scale.setScalar(flaskRuntime.scale);
    const u = material.uniforms;
    u.uTime.value = clock.current;
    u.uLevel.value = flask.level;
    u.uBottom.value = -MODEL.outerRadius * flaskGlass.wall * 0.86;
    u.uScale.value = flaskRuntime.scale;
    u.uJiggle.value = bubbles.jiggle;
    u.uCone.value = bubbles.cone;
    srgb(colorRuntime.dark, u.uDark.value as THREE.Vector3);
    srgb(colorRuntime.mid, u.uMid.value as THREE.Vector3);
    srgb(colorRuntime.light, u.uLight.value as THREE.Vector3);
    u.uOutline.value = bubbles.outline;
    u.uRimLight.value = bubbles.rimLight;
    u.uInner.value = bubbles.inner;
    u.uFoamInner.value = bubbles.foamInner;
    u.uFoamWhite.value = flaskRuntime.tone.foam;
  }, -1);

  return <mesh ref={mesh} geometry={geometry} material={material} visible={visible} renderOrder={2} frustumCulled={false} />;
}
