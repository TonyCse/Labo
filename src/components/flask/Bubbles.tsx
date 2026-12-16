import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { QUALITY_PRESETS } from '@/config/experience';
import { seededRandom } from '@/lib/math';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { FLASK } from './flask.constants';
import { flaskRuntime } from './flaskRuntime';
import { SURFACE_GLSL, SURFACE_UNIFORMS_GLSL } from './shaders/surface';

// Bulles et mousse : une seule géométrie instanciée, animée entièrement sur GPU.
// Les horloges sont accumulées côté CPU : accélérer l'ébullition ne fait pas sauter les bulles.

const VERTEX = /* glsl */ `
${SURFACE_UNIFORMS_GLSL}
uniform float uClock;
uniform float uFoamClock;
uniform float uActive;
uniform float uFoamActive;
uniform float uSize;
uniform float uFoamSize;
uniform float uRadius;
attribute vec4 aSeed;
attribute float aKind;
varying vec2 vUv;
varying float vAlpha;
varying float vKind;
${SURFACE_GLSL}

void main() {
  vUv = uv;
  vKind = aKind;
  vec3 p;
  float size;
  float alpha;
  if (aKind < 0.5) {
    // Bulle : nat au fond du ballon, monte en zigzag et grossit jusqu' la surface
    float speed = 0.55 + 0.9 * aSeed.y;
    float life = fract(uClock * speed + aSeed.x);
    float ang = aSeed.z * 6.2831853;
    float rad = sqrt(fract(aSeed.w * 7.31)) * uRadius * 0.6;
    vec3 startLocal = vec3(cos(ang) * rad, -sqrt(max(uRadius * uRadius - rad * rad, 0.0)) + 0.05, sin(ang) * rad);
    vec3 start = (modelMatrix * vec4(startLocal, 1.0)).xyz;
    size = uSize * (0.45 + 0.9 * fract(aSeed.y * 3.7)) * (0.55 + 0.45 * life);
    float top = surfaceHeight(start.xz) - size * 0.8;
    p = start;
    p.y = mix(start.y, top, life * (0.8 + 0.2 * life));
    float wob = life * 11.0 + aSeed.x * 40.0;
    p.x += sin(wob) * 0.011 * (0.4 + life);
    p.z += cos(wob * 0.8) * 0.011 * (0.4 + life);
    float on = clamp((uActive - aSeed.w) * 14.0, 0.0, 1.0);
    alpha = on * smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.9, 1.0, life));
    alpha *= step(start.y + 0.03, top);
  } else {
    // Mousse : collerette de petites bulles le long de la paroi, pose sur la surface
    float dir = aSeed.z > 0.5 ? 1.0 : -1.0;
    float ang = aSeed.x * 6.2831853 + uFoamClock * (0.04 + 0.08 * aSeed.y) * dir;
    float level = uSurfaceY - uCenter.y;
    float ringR = sqrt(max(uRadius * uRadius - level * level, 0.0));
    size = uFoamSize * (0.55 + 0.9 * aSeed.y) * (0.9 + 0.1 * sin(uTime * 2.7 + aSeed.x * 50.0));
    float rr = max(ringR * (1.0 - 0.38 * aSeed.w * aSeed.w) - size * 1.2, 0.0);
    p = uCenter + vec3(cos(ang) * rr, 0.0, sin(ang) * rr);
    p.y = surfaceHeight(p.xz) + size * 0.25;
    float on = clamp((uFoamActive - aSeed.w) * 10.0, 0.0, 1.0);
    alpha = on * smoothstep(0.02, 0.08, ringR);
  }
  vAlpha = alpha;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  mv.xy += position.xy * 2.0 * size * step(0.001, alpha);
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uLight;
uniform float uTheme;
varying vec2 vUv;
varying float vAlpha;
varying float vKind;

void main() {
  if (vAlpha < 0.003) discard;
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float aa = fwidth(r) * 1.5;
  // Anneau rfractif, corps  peine teint, reflet spculaire en haut  gauche
  float ring = smoothstep(0.55, 0.9, r) * (1.0 - smoothstep(1.0 - aa, 1.0, r));
  float body = (1.0 - r) * 0.16;
  float spec = 1.0 - smoothstep(0.0, 0.34, length(p - vec2(-0.34, 0.36)));
  vec3 tint = mix(vec3(1.0), uLight, 0.28 + 0.2 * vKind);
  vec3 col = tint * (0.82 + 0.35 * ring) + spec * 0.5;
  float a = clamp(ring * 0.8 + body + spec * 0.9, 0.0, 1.0) * vAlpha;
  col *= 1.0 + uTheme * 1.4;
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

function createBubbleGeometry(bubbles: number, foam: number): THREE.InstancedBufferGeometry {
  const base = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  const count = bubbles + foam;
  const seeds = new Float32Array(count * 4);
  const kinds = new Float32Array(count);
  const random = seededRandom(20261204);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 4; k++) seeds[i * 4 + k] = random();
    kinds[i] = i < bubbles ? 0 : 1;
  }
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute('aKind', new THREE.InstancedBufferAttribute(kinds, 1));
  geometry.instanceCount = count;
  return geometry;
}

export function Bubbles() {
  const quality = useLab((s) => s.quality);
  const { bubbles, foam } = QUALITY_PRESETS[quality];
  const geometry = useMemo(() => createBubbleGeometry(bubbles, foam), [bubbles, foam]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSurfaceY: { value: 0 },
      uCenter: { value: new THREE.Vector3() },
      uTilt: { value: new THREE.Vector2() },
      uRipple: { value: 0 },
      uSwell: { value: 0 },
      uProfile: { value: 0 },
      uClock: { value: 0 },
      uFoamClock: { value: 0 },
      uActive: { value: 1 / 3 },
      uFoamActive: { value: 0.3 },
      uSize: { value: 0.02 },
      uFoamSize: { value: 0.013 },
      uRadius: { value: FLASK.ball.innerRadius as number },
      uLight: { value: new THREE.Color() },
      uTheme: { value: 0 },
    },
  }));

  useFrame((state, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const tuning = useTuning.getState();
    const b = tuning.bubbles;
    const reduced = useLab.getState().reducedMotion;
    const boil = flaskRuntime.boil;
    const burst = flaskRuntime.burst;
    // Au repos, quelques bulles ; l'ébullition les met toutes en route et accélère leur montée
    const speed = b.speed * (1 + boil * (b.boilSpeed - 1)) * (1 + burst * 1.5) * (reduced ? 0.35 : 1);
    flaskRuntime.bubbleClock += dt * speed;
    flaskRuntime.foamClock += dt * (1 + boil * 2);
    const u = uniforms;
    u.uTime.value = state.clock.elapsedTime;
    u.uSurfaceY.value = flaskRuntime.surfaceY;
    u.uCenter.value.copy(flaskRuntime.ballCenter);
    u.uTilt.value.copy(flaskRuntime.surfaceTilt);
    u.uRipple.value = flaskRuntime.ripple;
    u.uSwell.value = flaskRuntime.swell;
    u.uProfile.value = flaskRuntime.profile;
    u.uClock.value = flaskRuntime.bubbleClock;
    u.uFoamClock.value = flaskRuntime.foamClock;
    u.uActive.value = THREE.MathUtils.lerp(b.rest, 1, boil) + burst * 0.6;
    u.uFoamActive.value = b.restFoam + boil * 0.7 + burst * 0.5;
    u.uSize.value = b.size;
    u.uFoamSize.value = b.foamSize;
    u.uRadius.value = FLASK.ball.innerRadius * tuning.liquid.radiusRatio - 0.01;
    u.uLight.value.copy(flaskRuntime.colorLight);
    u.uTheme.value = flaskRuntime.theme;
  }, -1);

  return (
    <mesh geometry={geometry} frustumCulled={false} renderOrder={4} material={material} />
  );
}
