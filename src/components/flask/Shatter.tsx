import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { requestShockwave, shakeCamera } from '@/components/canvas/fxRuntime';
import { playShatter } from '@/components/contact/sound';
import { shardPlayback } from '@/components/tunnel/tunnelTimeline';
import { QUALITY_PRESETS } from '@/config/experience';
import { mix, seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { FLASK } from './flask.constants';
import { flaskRuntime } from './flaskRuntime';
import { createFracture, sampleTrack, simulateShatter } from './fracture';

// Transition T1, premier temps : la fiole éclate. Éclats de verre (pré-fracture maison, une seule
// géométrie, pose de chaque éclat en uniforms) et gerbe de liquide (gouttes instanciées, trajectoires
// analytiques étirées selon la vitesse, flaques au sol). Tout est rejoué au défilement depuis une
// simulation enregistrée : en remontant, la fiole se reconstitue. Masqués sous la fumée totale.

/** Centre du ballon au repos (monde) : la fiole est centrée sur sa boîte englobante. */
const REST_CENTER_Y = -(FLASK.topY + FLASK.bottomY) / 2;
/** Au-delà (écrans de tunnel), la fumée couvre tout l'écran : éclats et gouttes ne sont plus dessinés. */
const HIDDEN_AFTER = 1.02;
const GRAVITY = 6.2;

type ShaderHook = Parameters<THREE.Material['onBeforeCompile']>[0];

/** Pose de chaque éclat (uniforms partagés par les faces et les tranches). */
function createShardUniforms(count: number) {
  return {
    uShardPos: { value: new Float32Array(count * 3) },
    uShardRot: { value: new Float32Array(count * 4) },
  };
}

/** Ajoute à un matériau standard la pose par éclat (rotation puis translation, normales comprises). */
function withShardTransform(material: THREE.MeshPhysicalMaterial, count: number, uniforms: ReturnType<typeof createShardUniforms>) {
  material.onBeforeCompile = (shader: ShaderHook) => {
    shader.uniforms.uShardPos = uniforms.uShardPos;
    shader.uniforms.uShardRot = uniforms.uShardRot;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
attribute float aShard;
uniform vec3 uShardPos[${count}];
uniform vec4 uShardRot[${count}];
vec3 shardRotate(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `#include <beginnormal_vertex>
int shardIndex = int(aShard + 0.5);
objectNormal = shardRotate(uShardRot[shardIndex], objectNormal);`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
transformed = shardRotate(uShardRot[shardIndex], transformed) + uShardPos[shardIndex];`,
      );
  };
  material.customProgramCacheKey = () => `labo-shards-${count}`;
  return material;
}

/** Uniforms de la gerbe : temps de simulation, surface du liquide, sol, taille des gouttes. */
function createDropUniforms() {
  return {
    uDropTime: { value: 0 },
    uSurface: { value: 0 },
    uFloor: { value: -0.66 },
    uGravity: { value: GRAVITY },
    uBall: { value: FLASK.ball.innerRadius * 0.92 },
    uDropSize: { value: 0.026 },
  };
}

/**
 * Gouttes : départ dans le volume du liquide (sous la surface), vitesse vers l'extérieur et le haut,
 * parabole jusqu'au sol puis flaque qui s'étale. Étirées le long de la vitesse en vol.
 */
function withDropMotion(material: THREE.MeshPhysicalMaterial, uniforms: ReturnType<typeof createDropUniforms>) {
  material.onBeforeCompile = (shader: ShaderHook) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
attribute vec4 aSeed;
attribute vec4 aJitter;
uniform float uDropTime;
uniform float uSurface;
uniform float uFloor;
uniform float uGravity;
uniform float uBall;
uniform float uDropSize;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `#include <beginnormal_vertex>
// Depart : un point du liquide (sous la surface, dans la sphere du ballon)
float y0 = mix(-uBall * 0.9, min(uSurface, uBall * 0.8), aSeed.x);
float ring = sqrt(max(uBall * uBall - y0 * y0, 0.0)) * sqrt(aSeed.y) * 0.92;
float turn = aSeed.z * 6.2831853;
vec3 start = vec3(ring * cos(turn), y0, ring * sin(turn));
vec3 dir = normalize(start * vec3(1.0, 0.55, 1.0) + vec3(0.0, 0.32, 0.06) + aJitter.xyz * 0.45);
vec3 vel = dir * mix(1.0, 3.1, aJitter.w);
vel.y += 0.55;
float disc = vel.y * vel.y + 2.0 * uGravity * (start.y - uFloor);
float tHit = (vel.y + sqrt(max(disc, 0.0))) / uGravity;
float t = min(uDropTime, tHit);
vec3 dropPos = start + vel * t + vec3(0.0, -0.5 * uGravity * t * t, 0.0);
vec3 v = vel + vec3(0.0, -uGravity * t, 0.0);
float speed = length(v);
vec3 axis = speed > 1e-4 ? v / speed : vec3(0.0, 1.0, 0.0);
float landed = step(tHit, uDropTime);
float dropSize = uDropSize * aSeed.w * step(0.0001, uDropTime);
vec3 dropShape = position;
if (landed > 0.5) {
  // Flaque : aplatie, elle s'etale un instant
  float spread = 1.4 + min((uDropTime - tHit) * 3.0, 1.1);
  dropShape = vec3(position.x * spread, position.y * 0.2, position.z * spread);
  objectNormal = normalize(vec3(normal.x / spread, normal.y / 0.2, normal.z / spread));
  dropPos.y = uFloor + dropSize * 0.16;
} else {
  float along = 1.0 + speed * 0.24;
  float across = inversesqrt(along);
  float pa = dot(position, axis);
  dropShape = axis * pa * along + (position - axis * pa) * across;
  float na = dot(normal, axis);
  objectNormal = normalize(axis * na / along + (normal - axis * na) / across);
}`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
transformed = dropPos + dropShape * dropSize;`,
      );
  };
  material.customProgramCacheKey = () => 'labo-spray';
  return material;
}

function createDropGeometry(count: number) {
  const base = new THREE.IcosahedronGeometry(1, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('normal', base.getAttribute('normal'));
  const random = seededRandom(41);
  const seeds = new Float32Array(count * 4);
  const jitter = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    seeds[i * 4] = random();
    seeds[i * 4 + 1] = random();
    seeds[i * 4 + 2] = random();
    // Tailles : beaucoup de fines gouttelettes, quelques grosses gouttes
    seeds[i * 4 + 3] = 0.35 + Math.pow(random(), 2.4) * 1.5;
    jitter[i * 4] = random() * 2 - 1;
    jitter[i * 4 + 1] = random() * 2 - 1;
    jitter[i * 4 + 2] = random() * 2 - 1;
    jitter[i * 4 + 3] = Math.pow(random(), 0.8);
  }
  geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute('aJitter', new THREE.InstancedBufferAttribute(jitter, 4));
  geometry.instanceCount = count;
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
  return geometry;
}

export function Shatter() {
  const quality = useLab((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const gap = useTuning((s) => s.caustic.gap);
  const root = useRef<THREE.Group>(null);

  const fracture = useMemo(() => createFracture(preset.shards), [preset.shards]);
  const count = fracture.shards.length;
  const floor = FLASK.bottomY - gap;
  const track = useMemo(() => simulateShatter(fracture.shards, { floor }), [fracture, floor]);
  const shardUniforms = useMemo(() => createShardUniforms(count), [count]);
  const dropUniforms = useMemo(() => createDropUniforms(), []);
  const drops = useMemo(() => createDropGeometry(preset.sprayDrops), [preset.sprayDrops]);

  const materials = useMemo(() => {
    // Verre physique partagé : transmission de three (un seul MeshTransmissionMaterial dans la scène)
    const glass = withShardTransform(
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        metalness: 0,
        roughness: 0.03,
        transmission: 1,
        thickness: 0.05,
        ior: 1.5,
        attenuationColor: new THREE.Color('#e3f4ec'),
        attenuationDistance: 0.9,
        clearcoat: 0.5,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.5,
        specularIntensity: 1,
      }),
      count,
      shardUniforms,
    );
    // Tranches : verre vu par la tranche, vert pâle et brillant (elles accrochent la lumière)
    const edge = withShardTransform(
      new THREE.MeshPhysicalMaterial({
        color: '#cfeee2',
        metalness: 0,
        roughness: 0.08,
        clearcoat: 1,
        clearcoatRoughness: 0.03,
        envMapIntensity: 2.4,
        emissive: new THREE.Color('#bfe8da'),
        emissiveIntensity: 0.32,
      }),
      count,
      shardUniforms,
    );
    const drop = withDropMotion(
      new THREE.MeshPhysicalMaterial({
        metalness: 0,
        roughness: 0.04,
        // Transmission partielle : le décor clair (transparent) n'est pas dans l'image réfractée,
        // une goutte toute en transmission paraîtrait brune ; la lueur rend la couleur de la formule
        transmission: 0.45,
        thickness: 0.03,
        ior: 1.33,
        attenuationDistance: 0.3,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
        envMapIntensity: 1.8,
      }),
      dropUniforms,
    );
    return { glass, edge, drop };
  }, [count, shardUniforms, dropUniforms]);

  useEffect(
    () => () => {
      fracture.geometry.dispose();
      drops.dispose();
      materials.glass.dispose();
      materials.edge.dispose();
      materials.drop.dispose();
    },
    [fracture, drops, materials],
  );

  /** État du rejeu : éclatement armé, point de départ figé, dernière progression. */
  const state = useRef({ armed: false, snap: new THREE.Vector3(), surface: 0, last: -1 });

  useFrame(() => {
    const g = root.current;
    if (!g) return;
    const s = state.current;
    const p = scrollRuntime.tunnel;
    const { reducedMotion } = useLab.getState();
    const previous = s.last;
    s.last = p;
    if (!flaskRuntime.broken) {
      s.armed = false;
      g.visible = false;
      return;
    }
    if (!s.armed) {
      // L'instant du bris : la fiole est figée là où elle flottait
      s.armed = true;
      s.snap.copy(flaskRuntime.ballCenter);
      s.surface = flaskRuntime.surfaceY - flaskRuntime.ballCenter.y;
      const tuning = useTuning.getState().shatter;
      // Saut (lien, rechargement dans le tunnel) : ni éclair ni secousse
      const jumped = p - previous > 0.5 || p > 0.6;
      if (!reducedMotion && !jumped) {
        flaskRuntime.flash = 1;
        requestShockwave(s.snap.x, s.snap.y, s.snap.z, tuning.shock);
        shakeCamera(tuning.shake, 0.7);
        playShatter();
      }
    }
    const visible = !reducedMotion && p < HIDDEN_AFTER;
    g.visible = visible;
    if (!visible) return;

    const time = shardPlayback(p) * track.duration;
    sampleTrack(track, time, shardUniforms.uShardPos.value, shardUniforms.uShardRot.value);
    // Les éclats tombent vers le sol du repos (la fiole flottait un peu plus haut ou plus bas)
    const settle = THREE.MathUtils.smoothstep(time, 0, 0.6);
    g.position.set(s.snap.x, mix(s.snap.y, REST_CENTER_Y, settle), s.snap.z);

    dropUniforms.uDropTime.value = time;
    dropUniforms.uSurface.value = s.surface;
    dropUniforms.uFloor.value = floor;
    dropUniforms.uDropSize.value = useTuning.getState().shatter.dropSize;
    const drop = materials.drop;
    drop.color.copy(flaskRuntime.colorLight);
    drop.attenuationColor.copy(flaskRuntime.color);
    drop.emissive.copy(flaskRuntime.color).multiplyScalar(0.38 + flaskRuntime.theme * 0.4);
  }, -4);

  return (
    <group ref={root} visible={false} userData={{ precompile: true }}>
      <mesh geometry={fracture.geometry} material={[materials.glass, materials.edge]} frustumCulled={false} renderOrder={6} />
      <mesh geometry={drops} material={materials.drop} frustumCulled={false} renderOrder={7} />
    </group>
  );
}
