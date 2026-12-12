import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { PALETTE } from '@/config/experience';
import { useTuning } from '@/store/useTuning';
import { FLASK_OUTER_PROFILE } from './flask.constants';
import { flaskRuntime } from './flaskRuntime';
import { flagGlassPass } from './glassPass';

// Micro-traces du verre (maquette v2) : traces de doigts, essuyages en arc, poussières rares.
// Pellicule à peine laiteuse posée sur la paroi extérieure, plus lisible en bord de ballon
// (incidence rasante) et sur le liquide ; invisible sur le fond clair. Masquée pendant le FBO du verre.

const VERTEX = /* glsl */ `
varying vec3 vLocal;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  vec3 p = position + normal * 0.0024;
  vLocal = p;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
uniform float uStrength;
uniform float uTheme;
uniform float uGlassPass;
uniform vec3 uCyan;
varying vec3 vLocal;
varying vec3 vNormalW;
varying vec3 vWorld;
${NOISE_GLSL}

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

void main() {
  if (uGlassPass > 0.5) discard;
  vec3 p = vLocal;
  // Traces de doigts : taches douces, bord un peu plus marque
  float n = snoise(p * 3.1 + 7.3) * 0.65 + snoise(p * 7.7 - 2.1) * 0.35;
  float smudge = smoothstep(0.3, 0.75, n);
  smudge *= 0.75 + 0.25 * (1.0 - smoothstep(0.55, 0.75, n));
  // Essuyages : stries fines en arc autour du ballon
  float phi = atan(p.x, p.z);
  float wipe = snoise(vec3(phi * 2.2, p.y * 46.0, 1.7));
  wipe = smoothstep(0.55, 0.95, wipe) * smoothstep(-0.2, 0.4, snoise(p * 2.3 + 11.0));
  // Poussieres : points rares
  vec3 cell = floor(p * 180.0);
  float speck = step(0.9965, hash13(cell));
  speck *= 1.0 - smoothstep(0.15, 0.5, length(fract(p * 180.0) - 0.5));

  vec3 V = normalize(cameraPosition - vWorld);
  float graze = 1.0 - abs(dot(normalize(vNormalW), V));
  float view = 0.35 + 0.65 * graze * graze;
  float a = (smudge * 0.07 + wipe * 0.05) * view + speck * 0.35;
  a *= uStrength;
  vec3 col = mix(vec3(1.0), uCyan * 0.8, uTheme);
  gl_FragColor = vec4(col, clamp(a * (1.0 - uTheme * 0.4), 0.0, 1.0));
  #include <colorspace_fragment>
}`;

export function GlassTraces() {
  const geometry = useMemo(
    () => new THREE.LatheGeometry(FLASK_OUTER_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), 96),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);

  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uStrength: { value: 0.5 },
      uTheme: { value: 0 },
      uGlassPass: { value: 0 },
      uCyan: { value: new THREE.Color(PALETTE.neonCyan) },
    },
  }));

  useFrame(() => {
    uniforms.uStrength.value = useTuning.getState().glass.traces;
    uniforms.uTheme.value = flaskRuntime.theme;
  }, -1);

  return <mesh geometry={geometry} renderOrder={5} onBeforeRender={flagGlassPass} material={material} />;
}
