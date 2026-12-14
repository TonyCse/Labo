import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { PALETTE } from '@/config/experience';
import { useTuning } from '@/store/useTuning';
import { FLASK_OUTER_PROFILE } from './flask.constants';
import { flaskRuntime } from './flaskRuntime';
import { flagGlassPass } from './glassPass';

// Graduations émaillées (maquette v2) : traits blancs alignés à gauche sur l'avant gauche du
// ballon, longs et courts en alternance, sans montant. Léger relief : liseré clair en haut du
// trait, ombre portée fine dessous (lisible sur le liquide comme sur le fond clair).

const Y_MIN = -0.4;
const PITCH = 0.074;
const MARKS = 10;
/** Échelle gravée (repère de la fiole, origine au centre du ballon) : la jauge B y fait monter le liquide. */
export const GRADUATION_SCALE = { min: Y_MIN, pitch: PITCH, marks: MARKS } as const;
const PHI_START = -1.0;
const PHI_LENGTH = 0.62;
/** Abscisse angulaire où commencent les traits (bord gauche). */
const PHI_LEFT = PHI_START + 0.1;
const Y_TOP = Y_MIN + PITCH * MARKS;

const f = (n: number) => n.toFixed(4);

const VERTEX = /* glsl */ `
varying vec3 vLocal;
void main() {
  vec3 p = position + normal * 0.0018;
  vLocal = p;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float uOpacity;
uniform float uTheme;
uniform float uGlassPass;
uniform vec3 uInk;
uniform vec3 uCyan;
varying vec3 vLocal;

// Trait horizontal d'epaisseur w centre en y = c, antialiase
float hline(float y, float c, float w) {
  float aa = fwidth(y) * 1.2;
  return 1.0 - smoothstep(w - aa, w + aa, abs(y - c));
}

void main() {
  if (uGlassPass > 0.5) discard;
  float phi = atan(vLocal.x, vLocal.z);
  float y = vLocal.y;
  float k = clamp(floor((y - ${f(Y_MIN)}) / ${f(PITCH)} + 0.5), 0.0, ${f(MARKS)});
  float c = ${f(Y_MIN)} + k * ${f(PITCH)};
  bool major = mod(k, 2.0) < 0.5;
  // Traits alignes a gauche, plus longs pour les graduations principales
  float len = major ? 0.3 : 0.17;
  float aa = fwidth(phi) * 1.2;
  float span = smoothstep(${f(PHI_LEFT)} - aa, ${f(PHI_LEFT)} + aa, phi)
    * (1.0 - smoothstep(${f(PHI_LEFT)} + len - aa, ${f(PHI_LEFT)} + len + aa, phi));
  float w = major ? 0.0034 : 0.0027;
  float mark = hline(y, c, w) * span;
  // Relief de l'email : lisere clair au-dessus, ombre fine dessous
  float rim = hline(y, c + w * 0.7, w * 0.35) * span;
  float shadow = hline(y, c - w - 0.0026, w * 0.6) * span;
  vec3 enamel = mix(vec3(0.94), uCyan * 1.6, uTheme);
  vec3 col = mix(enamel, vec3(1.0), rim * (1.0 - uTheme));
  float a = mark * uOpacity;
  float sa = shadow * uOpacity * 0.28 * (1.0 - uTheme);
  col = mix(uInk, col, a / max(a + sa, 1e-4));
  gl_FragColor = vec4(col, clamp(a + sa, 0.0, 1.0));
  #include <colorspace_fragment>
}`;

export function Graduations() {
  const enabled = useTuning((s) => s.graduations.enabled);
  const geometry = useMemo(() => {
    const profile = FLASK_OUTER_PROFILE.filter(([, y]) => y >= Y_MIN - 0.03 && y <= Y_TOP + 0.03).map(
      ([r, y]) => new THREE.Vector2(r, y),
    );
    return new THREE.LatheGeometry(profile, 48, PHI_START, PHI_LENGTH);
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uOpacity: { value: 0.8 },
      uTheme: { value: 0 },
      uGlassPass: { value: 0 },
      uInk: { value: new THREE.Color(PALETTE.ink) },
      uCyan: { value: new THREE.Color(PALETTE.neonCyan) },
    },
  }));

  useFrame(() => {
    uniforms.uOpacity.value = useTuning.getState().graduations.opacity;
    uniforms.uTheme.value = flaskRuntime.theme;
  }, -1);

  if (!enabled) return null;
  return (
    <mesh geometry={geometry} renderOrder={6} onBeforeRender={flagGlassPass} material={material} />
  );
}
