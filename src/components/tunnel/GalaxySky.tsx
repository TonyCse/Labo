import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { QUALITY_PRESETS, type Tuning } from '@/config/experience';
import { seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { galaxyView } from './galaxyView';
import { STAR_FS, STAR_VS, starColor } from './starShader';
import { milkyWayFactor, T1_END } from './tunnelTimeline';

// Ciel de la galaxie (étape F) : bleu nuit profond, Voie lactée procédurale en diagonale (bruit fbm sur
// la sphère : nuages d'étoiles, bandes de poussière sombres, bulbe plus clair), étoiles lointaines à
// l'infini, plus denses le long de la bande. Il ne prend que la rotation de la caméra virtuelle
// (`galaxyView.rel`) : à l'infini, la marche ne le déplace pas. Voilé par la fumée de T1, il paraît
// avec l'espace ; la bande se lève avec l'ouverture du trou.

const SKY_VS = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const SKY_FS = /* glsl */ `
uniform mat3 uRot;
uniform float uTanHalf;
uniform float uAspect;
uniform vec3 uNormal;
uniform vec3 uBulge;
uniform vec3 uSky;
uniform vec3 uBandColor;
uniform vec3 uCoreColor;
uniform float uBandWidth;
uniform float uBand;
uniform float uLanes;
uniform float uAmount;
varying vec2 vNdc;
${NOISE_GLSL}

float skyFbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * snoise(p);
    p = p * 2.07 + vec3(1.7, 9.2, 4.1);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 ray = normalize(vec3(vNdc.x * uTanHalf * uAspect, vNdc.y * uTanHalf, -1.0));
  vec3 d = uRot * ray;
  // Latitude galactique, ondulee par de grands nuages
  float warp = skyFbm(d * 1.6) * 0.09;
  float lat = dot(d, uNormal) + warp;
  float w = uBandWidth;
  float band = exp(-lat * lat / (w * w));
  float wide = exp(-lat * lat / (w * w * 9.0));
  // Nuages d'etoiles : grain moyen et fin, plus riches au coeur de la bande
  float clouds = smoothstep(-0.35, 0.75, skyFbm(d * 4.2 + 3.0));
  float grain = smoothstep(-0.1, 0.9, skyFbm(d * 14.0 + 11.0));
  // Bulbe : la bande s'eclaire vers le centre galactique
  float bulge = exp(-pow(acos(clamp(dot(d, uBulge), -1.0, 1.0)) / 0.55, 2.0));
  // Bandes de poussiere sombres, filamenteuses, le long du plan
  float laneNoise = skyFbm(d * 7.0 + vec3(4.0, 1.0, 7.0));
  float lane = smoothstep(0.05, 0.45, laneNoise) * exp(-pow((lat + 0.012) / (w * 0.42), 2.0));
  float light = band * (0.3 + 0.7 * clouds) * (0.5 + 0.5 * grain) * (1.0 + bulge * 1.6) + wide * 0.12;
  light *= 1.0 - lane * uLanes * 0.85;
  vec3 col = uSky;
  // Ciel un peu plus clair pres de la bande, plus profond loin d'elle
  col *= 0.78 + 0.3 * wide;
  col += uBandColor * light * uBand * 0.16;
  col += uCoreColor * band * bulge * clouds * 0.05 * uBand * (1.0 - lane * uLanes);
  gl_FragColor = vec4(col, uAmount);
  #include <colorspace_fragment>
}`;

type SkyTuning = Tuning['tunnel'];

/** Normale du plan galactique (repère de la caméra au départ) : bande inclinée de `bandTilt` degrés. */
function bandNormal(t: SkyTuning, target: THREE.Vector3) {
  const tilt = THREE.MathUtils.degToRad(t.bandTilt);
  return target.set(-Math.sin(tilt), Math.cos(tilt), -t.bandOffset).normalize();
}

/** Centre galactique : sur la bande, un peu à droite du regard de départ (le cœur de la maquette). */
function bulgeDirection(t: SkyTuning, normal: THREE.Vector3, target: THREE.Vector3) {
  const along = new THREE.Vector3(Math.cos(THREE.MathUtils.degToRad(t.bandTilt)), Math.sin(THREE.MathUtils.degToRad(t.bandTilt)), 0);
  target.set(0, 0, -1).addScaledVector(along, t.bulgeShift);
  // Ramené dans le plan de la bande
  target.addScaledVector(normal, -target.dot(normal));
  return target.normalize();
}

/** Étoiles lointaines : sphère complète, une part resserrée sur le plan galactique. */
function createFarStars(count: number, t: SkyTuning) {
  const random = seededRandom(211);
  const positions = new Float32Array(count * 3);
  const stars = new Float32Array(count * 4);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  const normal = bandNormal(t, new THREE.Vector3());
  const d = new THREE.Vector3();
  const gauss = () => {
    const u = Math.max(random(), 1e-6);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
  };
  for (let i = 0; i < count; i++) {
    d.set(gauss(), gauss(), gauss()).normalize();
    const inBand = random() < 0.5;
    if (inBand) {
      // Latitude ramenée près du plan : la bande est semée de poussière d'étoiles
      const lat = d.dot(normal);
      d.addScaledVector(normal, -lat + gauss() * t.bandWidth * 0.55).normalize();
    }
    positions.set([d.x * 60, d.y * 60, d.z * 60], i * 3);
    const big = Math.pow(random(), inBand ? 9 : 6);
    stars.set([0.55 + big * 3.4, random(), random(), (inBand ? 0.3 : 0.4) + big * 2.2 + random() * 0.35], i * 4);
    starColor(random(), color);
    colors.set([color.r, color.g, color.b], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aStar', new THREE.BufferAttribute(stars, 4));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

const rotation = new THREE.Matrix3();
const relMatrix = new THREE.Matrix4();
const scratch = { normal: new THREE.Vector3(), bulge: new THREE.Vector3() };

export function GalaxySky() {
  const quality = useLab((s) => s.quality);
  const count = QUALITY_PRESETS[quality].galaxyStars;
  const tuning = useTuning((s) => s.tunnel);
  const sky = useRef<THREE.Mesh>(null);
  const far = useRef<THREE.Points>(null);
  const geometry = useMemo(() => createFarStars(count, tuning), [count, tuning]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const { material: skyMaterial, uniforms: skyUniforms } = useShaderMaterial(() => ({
    vertexShader: SKY_VS,
    fragmentShader: SKY_FS,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uRot: { value: new THREE.Matrix3() },
      uTanHalf: { value: Math.tan(THREE.MathUtils.degToRad(15)) },
      uAspect: { value: 1 },
      uNormal: { value: new THREE.Vector3(0, 1, 0) },
      uBulge: { value: new THREE.Vector3(0, 0, -1) },
      uSky: { value: new THREE.Color('#0A1022') },
      uBandColor: { value: new THREE.Color('#5a74c8') },
      uCoreColor: { value: new THREE.Color('#c9d6ff') },
      uBandWidth: { value: 0.16 },
      uBand: { value: 0 },
      uLanes: { value: 0.8 },
      uAmount: { value: 0 },
    },
  }));
  const { material: starMaterial, uniforms: starUniforms } = useShaderMaterial(() => ({
    vertexShader: STAR_VS,
    fragmentShader: STAR_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uReveal: { value: 1 },
      uTwinkle: { value: 0.35 },
      uNear: { value: 0 },
      uOpacity: { value: 0 },
    },
  }));

  useFrame((state, delta) => {
    const space = flaskRuntime.space;
    const visible = space > 0.004;
    if (sky.current) sky.current.visible = visible;
    if (far.current) far.current.visible = visible;
    if (!visible) return;
    const t = useTuning.getState().tunnel;
    const reduced = useLab.getState().reducedMotion;
    const camera = state.camera as THREE.PerspectiveCamera;
    const u = skyUniforms;
    u.uRot.value.copy(rotation.setFromMatrix4(relMatrix.makeRotationFromQuaternion(galaxyView.rel)));
    u.uTanHalf.value = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    u.uAspect.value = state.size.width / Math.max(state.size.height, 1);
    u.uNormal.value.copy(bandNormal(t, scratch.normal));
    u.uBulge.value.copy(bulgeDirection(t, scratch.normal, scratch.bulge));
    u.uSky.value.set(t.sky);
    u.uBandColor.value.set(t.bandColor);
    u.uBandWidth.value = t.bandWidth;
    u.uLanes.value = t.dustLanes;
    u.uAmount.value = space;
    // T1 : la Voie lactée se lève avec l'ouverture du trou (après les premières étoiles)
    const progress = scrollRuntime.tunnel;
    u.uBand.value = t.milkyWay * (progress > 0 && progress < T1_END + 0.25 ? milkyWayFactor(progress) : 1);

    const st = starUniforms;
    st.uTime.value += reduced ? 0 : Math.min(delta, 1 / 30);
    st.uPixelRatio.value = state.viewport.dpr;
    st.uReveal.value = flaskRuntime.starReveal;
    st.uTwinkle.value = reduced ? 0 : t.twinkle;
    st.uOpacity.value = space;
    // À l'infini : la caméra, puis l'inverse de la rotation de la marche
    const points = far.current;
    if (points) {
      points.matrix.multiplyMatrices(camera.matrixWorld, relMatrix.makeRotationFromQuaternion(galaxyView.rel).invert());
      points.matrixWorldNeedsUpdate = true;
    }
  }, -2);

  return (
    <>
      <mesh ref={sky} material={skyMaterial} renderOrder={-990} frustumCulled={false} visible={false} userData={{ precompile: true }}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <points
        ref={far}
        geometry={geometry}
        material={starMaterial}
        renderOrder={-895}
        frustumCulled={false}
        visible={false}
        matrixAutoUpdate={false}
        userData={{ precompile: true }}
      />
    </>
  );
}
