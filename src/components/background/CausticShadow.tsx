import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { FLASK } from '@/components/flask/flask.constants';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { PALETTE } from '@/config/experience';
import { useTuning } from '@/store/useTuning';
import { NOISE_GLSL } from './shaders/noise';

// Ombre portée au sol et caustique colorée : le ballon rempli agit comme une lentille
// et concentre la lumière (teintée par le liquide) au cœur de l'ombre.
// Plan horizontal vu en incidence rasante : l'ellipse est donnée par la perspective.

const SIZE = 3.2;
/** Bas de la fiole au repos, en espace monde (boîte englobante centrée sur l'origine). */
const REST_BOTTOM_Y = FLASK.bottomY - (FLASK.topY + FLASK.bottomY) / 2;

const VERTEX = /* glsl */ `
varying vec2 vXZ;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vXZ = world.xz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
uniform vec2 uCenter;
uniform float uRadius;
uniform float uSoftness;
uniform float uLift;
uniform float uOpacity;
uniform float uStrength;
uniform float uTime;
uniform float uTheme;
uniform vec3 uInk;
uniform vec3 uColor;
uniform vec3 uLight;
varying vec2 vXZ;
${NOISE_GLSL}

// Reseau de caustiques : bruit " en cretes " anime, deux echelles
float causticNet(vec2 p, float t) {
  float a = 1.0 - abs(snoise(p + vec2(t * 0.6, -t * 0.4)));
  float b = 1.0 - abs(snoise(p * 1.9 - vec2(t * 0.3, t * 0.7) + 3.1));
  return pow(a, 7.0) * 0.7 + pow(b, 9.0) * 0.5;
}

void main() {
  vec2 p = vXZ - uCenter;
  // Lumiere en haut a gauche, devant : ombre legerement decalee vers la droite et l'arriere
  vec2 q = p - vec2(0.07, -0.05);
  float spread = 1.0 + uLift * 1.8;
  float R = uRadius * spread;
  float r = length(q * vec2(1.0, 1.08));
  float shadow = (1.0 - smoothstep(R * (1.0 - uSoftness * spread * 0.7), R, r)) / spread;
  float core = 1.0 - smoothstep(0.0, R * 0.6, r);
  float shadowA = shadow * uOpacity * (0.55 + 0.45 * core);

  // Foyer de la lentille et reseau lumineux dans l'ombre
  vec2 c = p - vec2(-0.04, 0.03);
  float focus = exp(-dot(c, c) / (0.045 * spread * spread));
  float net = causticNet(c * 4.5, uTime) * (1.0 - smoothstep(R * 0.1, R * 0.75, length(c)));
  float caustic = clamp((focus * 1.05 + net * 0.45) * uStrength / spread, 0.0, 1.0);

  vec3 causticCol = mix(uColor, uLight, focus * 0.6);
  // Clair : ombre encre + lumiere coloree ; sombre : seule la caustique luit
  vec3 lightCol = mix(uInk, causticCol, caustic);
  float lightA = max(shadowA, caustic * 0.72);
  vec3 darkCol = causticCol * (1.0 + caustic * 1.6);
  float darkA = caustic * 0.6;
  gl_FragColor = vec4(mix(lightCol, darkCol, uTheme), mix(lightA, darkA, uTheme));
  #include <colorspace_fragment>
}`;

export function CausticShadow() {
  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uCenter: { value: new THREE.Vector2() },
      uRadius: { value: 0.66 },
      uSoftness: { value: 0.45 },
      uLift: { value: 0 },
      uOpacity: { value: 0.22 },
      uStrength: { value: 0.85 },
      uTime: { value: 0 },
      uTheme: { value: 0 },
      uInk: { value: new THREE.Color(PALETTE.ink) },
      uColor: { value: new THREE.Color() },
      uLight: { value: new THREE.Color() },
    },
  }));

  const tuningGap = useTuning((s) => s.caustic.gap);

  const mesh = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const tuning = useTuning.getState().caustic;
    const u = uniforms;
    // L'ombre s'efface quand la fiole quitte le sol pour le tunnel (et ne revient pas sans elle)
    const fade = (1 - THREE.MathUtils.smoothstep(flaskRuntime.space, 0, 0.6)) * (1 - flaskRuntime.depart);
    if (mesh.current) mesh.current.visible = fade > 0.001;
    u.uCenter.value.set(flaskRuntime.ballCenter.x, flaskRuntime.ballCenter.z);
    u.uRadius.value = tuning.radius;
    u.uSoftness.value = tuning.softness;
    // Hauteur au-dessus de la position de repos : ombre plus large et plus douce
    u.uLift.value = Math.max(0, flaskRuntime.lift + 0.1);
    u.uOpacity.value = tuning.opacity * THREE.MathUtils.smoothstep(flaskRuntime.intro, 0.2, 1) * fade;
    u.uStrength.value = tuning.strength * (0.35 + 0.65 * flaskRuntime.introFill) * fade;
    u.uTime.value = state.clock.elapsedTime * tuning.speed;
    u.uTheme.value = flaskRuntime.theme;
    u.uColor.value.copy(flaskRuntime.color);
    u.uLight.value.copy(flaskRuntime.colorLight);
  }, -1);

  return (
    <mesh ref={mesh} position={[0, REST_BOTTOM_Y - tuningGap, 0]} rotation-x={-Math.PI / 2} renderOrder={-450} material={material}>
      <planeGeometry args={[SIZE, SIZE]} />
    </mesh>
  );
}
