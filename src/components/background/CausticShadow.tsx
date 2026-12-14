import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { FLASK } from '@/components/flask/flask.constants';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { PALETTE } from '@/config/experience';
import { useTuning } from '@/store/useTuning';
import { NOISE_GLSL } from './shaders/noise';

// Sol de la fiole : ombre douce, ombre de contact sous le fond et flaque de caustiques dorées.
// Le ballon rempli agit comme une lentille : la lumière du studio (de l'arrière, en hauteur) le
// traverse, prend la couleur du liquide et se concentre devant lui en un réseau de lignes.
// Mélange prémultiplié : le fond est assombri (ombre) et éclairé (caustique) dans la même passe.
// Plan horizontal vu en incidence rasante : l'ellipse est donnée par la perspective.

const SIZE = 3.6;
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
uniform float uContact;
uniform float uStrength;
uniform float uLines;
uniform float uTime;
uniform float uTheme;
uniform vec3 uInk;
uniform vec3 uFloor;
uniform vec3 uColor;
uniform vec3 uLight;
varying vec2 vXZ;
${NOISE_GLSL}

// Reseau de caustiques : cretes de bruit sur un domaine deforme, deux echelles
float causticNet(vec2 p, float t) {
  vec2 w = vec2(snoise(p * 0.55 + vec2(t * 0.18, 0.0)), snoise(p * 0.55 + vec2(5.2, -t * 0.14)));
  p += w * 0.7;
  float a = 1.0 - abs(snoise(p + vec2(t * 0.45, -t * 0.3)));
  float b = 1.0 - abs(snoise(p * 1.8 - vec2(t * 0.22, t * 0.55) + 3.1));
  return pow(a, 7.0) + pow(b, 9.0) * 0.6 + pow(a * b, 4.0) * 0.4;
}

// Ellipse douce : 1 au centre, 0 au-dela du rayon
float softEllipse(vec2 p, vec2 radius, float softness) {
  float r = length(p / radius);
  return 1.0 - smoothstep(1.0 - softness, 1.0, r);
}

void main() {
  vec2 p = vXZ - uCenter;
  // Plus la fiole s'eleve, plus tout s'etale et pali
  float spread = 1.0 + uLift * 2.2;

  // Ombre portee : large et douce, un peu vers l'avant (lumiere de l'arriere) et la droite
  vec2 qs = p - vec2(0.06, 0.08 + uLift * 0.3);
  float shadow = softEllipse(qs, vec2(uRadius * 1.35, uRadius * 1.05) * spread, uSoftness) / spread;
  shadow *= 0.55 + 0.45 * softEllipse(qs, vec2(uRadius * 0.8) * spread, 0.9);
  // Ombre de contact : serree sous le fond, elle disparait des que la fiole decolle
  float contact = exp(-dot(p, p) / (0.018 * spread * spread)) * exp(-uLift * 9.0);
  float shadowA = clamp(shadow * uOpacity + contact * uContact, 0.0, 1.0);

  // Flaque de lumiere filtree par le liquide, devant la fiole ; foyer au coeur
  vec2 c = p - vec2(-0.02, 0.12 + uLift * 0.4);
  float pool = softEllipse(c, vec2(uRadius * 1.02, uRadius * 0.7) * spread, 0.7);
  vec2 cf = c - vec2(0.0, 0.08);
  float focus = exp(-dot(cf * vec2(0.8, 1.2), cf * vec2(0.8, 1.2)) / (0.035 * spread * spread));
  // Lignes etirees en travers (vues en rasant, elles s'allongent comme sur la maquette)
  float lines = causticNet(c * vec2(1.7, 3.6) / spread, uTime) * pool;
  float poolA = clamp(pool * uStrength / spread, 0.0, 1.0);

  // Clair : le papier passe sous un filtre dore, les lignes et le foyer l'eclairent
  vec3 tint = mix(vec3(1.0), uColor, 0.7);
  vec3 gold = mix(uColor, uLight, 0.5);
  vec3 lit = uFloor * tint * (1.0 + focus * 0.4) + gold * (lines * uLines + focus * 0.45) / spread;
  vec3 lightRgb = uInk * shadowA * (1.0 - poolA) + lit * poolA;
  float lightA = 1.0 - (1.0 - shadowA) * (1.0 - poolA);

  // Sombre : seule la caustique luit (additif, valeurs HDR pour le bloom)
  vec3 glowCol = mix(uColor, uLight, 0.4);
  vec3 darkRgb = glowCol * (lines * uLines * 1.6 + focus * 1.2 + pool * 0.18) * uStrength / spread;

  gl_FragColor = vec4(mix(lightRgb, darkRgb, uTheme), mix(lightA, 0.0, uTheme));
  #include <colorspace_fragment>
}`;

export function CausticShadow() {
  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    // Prémultiplié : rgb ajouté, alpha = part du fond retirée (ombre)
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uCenter: { value: new THREE.Vector2() },
      uRadius: { value: 0.62 },
      uSoftness: { value: 0.6 },
      uLift: { value: 0 },
      uOpacity: { value: 0.2 },
      uContact: { value: 0.35 },
      uStrength: { value: 0.85 },
      uLines: { value: 0.9 },
      uTime: { value: 0 },
      uTheme: { value: 0 },
      uInk: { value: new THREE.Color(PALETTE.ink) },
      uFloor: { value: new THREE.Color() },
      uColor: { value: new THREE.Color() },
      uLight: { value: new THREE.Color() },
    },
  }));

  const tuningGap = useTuning((s) => s.caustic.gap);

  const mesh = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const tuning = useTuning.getState().caustic;
    const u = uniforms;
    // Le sol s'efface dans l'espace du tunnel ; fiole brisée (T1) : plus d'ombre ni de caustiques
    const fade = 1 - THREE.MathUtils.smoothstep(flaskRuntime.space, 0, 0.6);
    const flask = flaskRuntime.broken ? 0 : fade;
    if (mesh.current) mesh.current.visible = fade > 0.001;
    u.uCenter.value.set(flaskRuntime.ballCenter.x, flaskRuntime.ballCenter.z);
    u.uRadius.value = tuning.radius;
    u.uSoftness.value = tuning.softness;
    // Hauteur au-dessus du point le plus bas du flottement : ombre plus large et plus douce
    u.uLift.value = Math.max(0, flaskRuntime.lift + 0.045);
    u.uOpacity.value = tuning.opacity * THREE.MathUtils.smoothstep(flaskRuntime.intro, 0.2, 1) * flask;
    u.uContact.value = tuning.contact * THREE.MathUtils.smoothstep(flaskRuntime.intro, 0.5, 1) * flask;
    u.uStrength.value = tuning.strength * (0.2 + 0.8 * flaskRuntime.introFill) * flask;
    u.uLines.value = tuning.lines;
    u.uTime.value = state.clock.elapsedTime * tuning.speed;
    u.uTheme.value = flaskRuntime.theme;
    u.uFloor.value.set(tuning.floor);
    u.uColor.value.copy(flaskRuntime.color);
    u.uLight.value.copy(flaskRuntime.colorLight);
  }, -1);

  return (
    <mesh ref={mesh} position={[0, REST_BOTTOM_Y - tuningGap, 0]} rotation-x={-Math.PI / 2} renderOrder={-450} material={material}>
      <planeGeometry args={[SIZE, SIZE]} />
    </mesh>
  );
}
