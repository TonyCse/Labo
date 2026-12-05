import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { PALETTE, QUALITY_PRESETS } from '@/config/experience';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { auroraShared } from './auroraShared';

// Dalles de verre cannelé flottant derrière la fiole (Fluted × Spatial).
// Elles relisent la texture de l'aurora avec un décalage en bandes : pas de second
// MeshTransmissionMaterial, et un coût négligeable.

const PANELS = [
  { position: [-1.05, 0.18, -1.7] as const, rotationY: 0.24, size: [1.0, 2.85] as const, phase: 0 },
  { position: [1.12, -0.12, -2.5] as const, rotationY: -0.2, size: [0.82, 2.45] as const, phase: 2.1 },
];

const VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec4 vClip;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vClip = gl_Position;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uAurora;
uniform vec2 uSize;
uniform float uFlutes;
uniform float uStrength;
uniform float uFrost;
uniform float uHighlight;
uniform float uTheme;
uniform vec3 uPaper;
uniform vec3 uNight;
varying vec2 vUv;
varying vec4 vClip;

float roundedBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 local = (vUv - 0.5) * uSize;
  float sd = roundedBox(local, uSize * 0.5, 0.07);
  if (sd > 0.0) discard;

  vec2 screenUv = vClip.xy / vClip.w * 0.5 + 0.5;
  float f = fract(vUv.x * uFlutes);
  float lens = f - 0.5;
  // Chaque cannelure agit comme une lentille cylindrique : l'image est comprimee et decalee
  vec2 offset = vec2(lens * uStrength * 2.0 + sin(lens * 3.14159) * uStrength * 0.5, lens * uStrength * 0.15);
  vec3 behind = texture2D(uAurora, screenUv + offset).rgb;

  vec3 frost = mix(uPaper * 1.015, uNight + vec3(0.025, 0.025, 0.035), uTheme);
  vec3 col = mix(behind, frost, uFrost);

  // Modele des cannelures : arete claire a gauche, ombre douce a droite
  float hi = smoothstep(0.0, 0.07, f) * (1.0 - smoothstep(0.07, 0.24, f));
  float lo = smoothstep(0.7, 1.0, f);
  col += hi * uHighlight * mix(0.16, 0.018, uTheme);
  col *= 1.0 - lo * mix(0.045, 0.14, uTheme);

  // Lisere du bord de la dalle
  float rim = 1.0 - smoothstep(0.0, 0.012, -sd);
  // Sombre : +0.12 lineaire deviendrait un gris franc apres conversion sRGB (effet fil de fer)
  col += rim * mix(0.35, 0.025, uTheme);
  // Leger degrade vertical (lumiere venant du haut)
  col *= 1.0 + (vUv.y - 0.5) * mix(0.03, 0.08, uTheme);

  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

function Panel({ index }: { index: number }) {
  const config = PANELS[index];
  const mesh = useRef<THREE.Mesh>(null);
  // Matériau créé ici : l'objet uniforms modifié dans useFrame est bien celui du programme
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        toneMapped: false,
        uniforms: {
          uAurora: { value: null as THREE.Texture | null },
          uSize: { value: new THREE.Vector2(config.size[0], config.size[1]) },
          uFlutes: { value: 24 },
          uStrength: { value: 0.055 },
          uFrost: { value: 0.3 },
          uHighlight: { value: 0.35 },
          uTheme: { value: 0 },
          uPaper: { value: new THREE.Color(PALETTE.paper) },
          uNight: { value: new THREE.Color(PALETTE.night) },
        },
      }),
    [config],
  );
  useEffect(() => () => material.dispose(), [material]);
  const uniforms = material.uniforms;

  useFrame((state) => {
    const tuning = useTuning.getState().fluted;
    const reduced = useLab.getState().reducedMotion;
    uniforms.uAurora.value = auroraShared.texture;
    uniforms.uFlutes.value = Math.round(tuning.flutes * config.size[0]);
    uniforms.uStrength.value = tuning.strength;
    uniforms.uFrost.value = tuning.frost;
    uniforms.uHighlight.value = tuning.highlight;
    uniforms.uTheme.value = flaskRuntime.theme;
    if (mesh.current) {
      // Flottaison lente, décalée d'une dalle à l'autre
      const t = state.clock.elapsedTime * 0.22 + config.phase;
      // Entrée dans le tunnel : les dalles s'écartent comme des portes coulissantes
      const open = Math.pow(flaskRuntime.space, 1.4);
      mesh.current.visible = open < 0.995;
      mesh.current.position.x = config.position[0] + Math.sign(config.position[0]) * open * 4.2;
      mesh.current.position.y = config.position[1] + (reduced ? 0 : Math.sin(t) * 0.05);
      mesh.current.rotation.y = config.rotationY + (reduced ? 0 : Math.sin(t * 0.7) * 0.025);
    }
  });

  return (
    <mesh ref={mesh} position={[...config.position]} rotation-y={config.rotationY} renderOrder={-500}>
      <planeGeometry args={[config.size[0], config.size[1]]} />
      <primitive object={material} attach="material" />
    </mesh>
  );
}

export function FlutedPanels() {
  const enabled = useTuning((s) => s.fluted.enabled);
  const allowed = useLab((s) => QUALITY_PRESETS[s.quality].fluted);
  if (!enabled || !allowed) return null;
  return (
    <group>
      {PANELS.map((_, i) => (
        <Panel key={i} index={i} />
      ))}
    </group>
  );
}
