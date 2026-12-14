import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { galaxyView } from '@/components/tunnel/galaxyView';
import { PALETTE, QUALITY_PRESETS } from '@/config/experience';
import { seededRandom } from '@/lib/math';
import { useLab } from '@/store/useLab';

// Ciel étoilé du mode sombre : points lointains qui scintillent, quelques étoiles teintées
// cyan / magenta. Réfractés par la fiole comme le reste du décor. Pendant T1, elles s'allument une à
// une dans le noir de la fumée (seuil propre à chaque étoile, petit éclat à l'allumage). Dans la
// galaxie, elles tournent avec le regard de la caméra virtuelle (`galaxyView.starsMatrix`).

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uPixelRatio;
uniform float uTwinkle;
uniform float uReveal;
attribute vec4 aStar;
attribute vec3 aColor;
varying float vBright;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float twinkle = 0.65 + 0.35 * sin(uTime * (0.6 + aStar.y * 2.2) + aStar.z * 40.0) * uTwinkle;
  // Allumage une a une : seuil par etoile, bref eclat au moment ou elle s'allume
  float threshold = fract(aStar.z * 7.31 + aStar.y * 0.37) * 0.92;
  float lit = smoothstep(threshold, threshold + 0.03, uReveal);
  float spark = exp(-pow((uReveal - threshold - 0.02) / 0.025, 2.0)) * 1.6 * step(uReveal, 0.999);
  vBright = aStar.w * twinkle * lit + spark * aStar.w;
  vColor = aColor;
  gl_PointSize = aStar.x * uPixelRatio * (40.0 / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
uniform float uOpacity;
varying float vBright;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  float core = exp(-r * 7.0);
  gl_FragColor = vec4(vColor * vBright * core * uOpacity * 1.6, 1.0);
  #include <colorspace_fragment>
}`;

function createStars(count: number): THREE.BufferGeometry {
  const random = seededRandom(7);
  const positions = new Float32Array(count * 3);
  const stars = new Float32Array(count * 4);
  const colors = new Float32Array(count * 3);
  const white = new THREE.Color('#ffffff');
  const cyan = new THREE.Color(PALETTE.neonCyan);
  const magenta = new THREE.Color(PALETTE.neonMagenta);
  const lavender = new THREE.Color(PALETTE.lavender);
  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    // Coquille lointaine derrière la fiole, plus dense vers le fond
    const depth = 9 + random() * 16;
    const spread = depth * 0.72;
    positions[i * 3] = (random() * 2 - 1) * spread * 1.9;
    positions[i * 3 + 1] = (random() * 2 - 1) * spread;
    positions[i * 3 + 2] = -depth;
    const big = random() > 0.97;
    stars[i * 4] = big ? 2.2 + random() * 1.4 : 0.7 + random() * 1.1;
    stars[i * 4 + 1] = random();
    stars[i * 4 + 2] = random();
    stars[i * 4 + 3] = 0.35 + random() * 0.65;
    const tint = random();
    tmp.copy(white);
    if (tint > 0.92) tmp.lerp(cyan, 0.55);
    else if (tint > 0.85) tmp.lerp(magenta, 0.5);
    else if (tint > 0.7) tmp.lerp(lavender, 0.5);
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aStar', new THREE.BufferAttribute(stars, 4));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

export function Stars() {
  const quality = useLab((s) => s.quality);
  const count = QUALITY_PRESETS[quality].stars;
  const geometry = useMemo(() => createStars(count), [count]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const points = useRef<THREE.Points>(null);
  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uOpacity: { value: 0 },
      uTwinkle: { value: 1 },
      uReveal: { value: 1 },
    },
  }));

  useFrame((state) => {
    const theme = flaskRuntime.theme;
    uniforms.uTime.value = state.clock.elapsedTime;
    uniforms.uPixelRatio.value = state.viewport.dpr;
    uniforms.uOpacity.value = THREE.MathUtils.smoothstep(theme, 0.35, 1);
    uniforms.uTwinkle.value = useLab.getState().reducedMotion ? 0 : 1;
    uniforms.uReveal.value = flaskRuntime.starReveal;
    const p = points.current;
    if (!p) return;
    p.visible = theme > 0.35;
    p.matrix.copy(galaxyView.starsMatrix);
    p.matrixWorldNeedsUpdate = true;
  });

  return (
    <points
      ref={points}
      geometry={geometry}
      frustumCulled={false}
      renderOrder={-900}
      visible={false}
      matrixAutoUpdate={false}
      material={material}
    />
  );
}
