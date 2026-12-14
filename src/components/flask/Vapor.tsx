import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { PALETTE, QUALITY_PRESETS } from '@/config/experience';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { FLASK } from './flask.constants';
import { flaskRuntime } from './flaskRuntime';
import { flagGlassPass } from './glassPass';

// Brume de carboglace : particules CPU émises au goulot pendant l'ébullition, qui
// débordent de la lèvre puis coulent le long du col et du ballon (collisions simples).
// Simulées dans le repère de la fiole : la brume suit ses mouvements.

const VERTEX = /* glsl */ `
attribute vec3 aOffset;
attribute vec4 aParams;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying float vFront;
void main() {
  vUv = uv;
  vAlpha = aParams.y;
  vSeed = aParams.w;
  vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
  float c = cos(aParams.z);
  float s = sin(aParams.z);
  mv.xy += mat2(c, s, -s, c) * position.xy * aParams.x * step(0.001, aParams.y);
  // Devant le centre du ballon : exclu de la passe du verre (sinon vu deux fois)
  float centerZ = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z;
  vFront = step(centerZ, mv.z);
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uTheme;
uniform float uOpacity;
uniform float uTint;
uniform float uGlassPass;
uniform vec3 uFogLight;
uniform vec3 uFogCyan;
uniform vec3 uFogMagenta;
varying vec2 vUv;
varying float vAlpha;
varying float vSeed;
varying float vFront;
${NOISE_GLSL}
void main() {
  if (vAlpha < 0.002 || (uGlassPass > 0.5 && vFront > 0.5)) discard;
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;
  float n = fbm(p * 1.6 + vec2(vSeed * 17.0, vSeed * 9.0) + uTime * 0.12);
  float blob = 1.0 - smoothstep(0.1, 1.0, r + n * 0.5);
  float a = blob * vAlpha * uOpacity;
  if (a < 0.002) discard;
  // Volume : dessus eclaire, dessous plus dense ; teinte gris lavande sur fond clair
  float shade = mix(0.84, 1.04, vUv.y);
  vec3 light = mix(vec3(1.0), uFogLight, uTint) * shade;
  vec3 dark = mix(uFogCyan, uFogMagenta, vSeed) * 0.55;
  gl_FragColor = vec4(mix(light, dark, uTheme), a * mix(1.0, 0.8, uTheme));
  #include <colorspace_fragment>
}`;

interface Particles {
  pos: Float32Array;
  vel: Float32Array;
  age: Float32Array;
  life: Float32Array;
  seed: Float32Array;
  spin: Float32Array;
}

function createParticles(count: number): Particles {
  return {
    pos: new Float32Array(count * 3),
    vel: new Float32Array(count * 3),
    age: new Float32Array(count).fill(1),
    life: new Float32Array(count).fill(0),
    seed: new Float32Array(count),
    spin: new Float32Array(count),
  };
}

const LIP_Y = FLASK.topY - 0.012;
const SHOULDER_TOP = FLASK.neck.baseY;

export function Vapor() {
  const quality = useLab((s) => s.quality);
  const count = QUALITY_PRESETS[quality].vapor;

  const { geometry, offsets, params } = useMemo(() => {
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    const offsetAttr = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    const paramsAttr = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    offsetAttr.setUsage(THREE.DynamicDrawUsage);
    paramsAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aOffset', offsetAttr);
    geo.setAttribute('aParams', paramsAttr);
    geo.instanceCount = count;
    return { geometry: geo, offsets: offsetAttr, params: paramsAttr };
  }, [count]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const particles = useMemo(() => createParticles(count), [count]);
  const emitter = useRef({ accumulator: 0, next: 0 });

  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uTheme: { value: 0 },
      uOpacity: { value: 0.38 },
      uTint: { value: 0.5 },
      uGlassPass: { value: 0 },
      uFogLight: { value: new THREE.Color('#ABA5C6') },
      uFogCyan: { value: new THREE.Color(PALETTE.neonCyan) },
      uFogMagenta: { value: new THREE.Color(PALETTE.neonMagenta) },
    },
  }));

  useFrame((state, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const tuning = useTuning.getState().vapor;
    const reduced = useLab.getState().reducedMotion;
    const { pos, vel, age, life, seed, spin } = particles;

    // Émission proportionnelle à l'ébullition (plus une bouffée au clic, et la surchauffe de fin de recette)
    const intensity =
      THREE.MathUtils.smoothstep(flaskRuntime.boil, 0.15, 0.9) + flaskRuntime.burst * 0.4 + flaskRuntime.overheat * 0.8;
    emitter.current.accumulator += tuning.rate * intensity * dt * (reduced ? 0.4 : 1);
    while (emitter.current.accumulator >= 1) {
      emitter.current.accumulator -= 1;
      const i = emitter.current.next;
      emitter.current.next = (i + 1) % count;
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.sqrt(Math.random()) * FLASK.neck.innerRadius * 0.85;
      const out = 0.06 + Math.random() * 0.1;
      pos[i * 3] = Math.cos(angle) * radius;
      pos[i * 3 + 1] = LIP_Y;
      pos[i * 3 + 2] = Math.sin(angle) * radius;
      vel[i * 3] = Math.cos(angle) * out;
      vel[i * 3 + 1] = 0.04 + Math.random() * 0.07;
      vel[i * 3 + 2] = Math.sin(angle) * out;
      age[i] = 0;
      life[i] = tuning.life * (0.75 + Math.random() * 0.5);
      seed[i] = Math.random();
      spin[i] = (Math.random() - 0.5) * 0.6;
    }

    const R = FLASK.ball.outerRadius;
    const drag = Math.exp(-1.1 * dt);
    for (let i = 0; i < count; i++) {
      const p = i * 3;
      if (age[i] >= life[i]) {
        params.setXYZW(i, 0, 0, 0, 0);
        continue;
      }
      age[i] += dt;
      const f = age[i] / life[i];
      const size = tuning.size * (0.35 + 0.9 * Math.pow(f, 0.6)) * (0.8 + 0.4 * seed[i]);
      const pad = size * 0.22;
      // Gaz plus lourd que l'air : il retombe après un court élan
      vel[p] *= drag;
      vel[p + 1] = vel[p + 1] * drag + tuning.gravity * dt;
      vel[p + 2] *= drag;
      pos[p] += vel[p] * dt;
      pos[p + 1] += vel[p + 1] * dt;
      pos[p + 2] += vel[p + 2] * dt;

      // Collision avec le col (cylindre, plus large à la lèvre)
      const y = pos[p + 1];
      if (y > SHOULDER_TOP - 0.05 && y < FLASK.topY) {
        const minR = (y > FLASK.topY - 0.06 ? FLASK.lip.outerRadius : FLASK.neck.outerRadius) + pad;
        const rxz = Math.hypot(pos[p], pos[p + 2]);
        if (rxz < minR && y < LIP_Y - 0.01) {
          const nx = rxz > 1e-5 ? pos[p] / rxz : 1;
          const nz = rxz > 1e-5 ? pos[p + 2] / rxz : 0;
          pos[p] = nx * minR;
          pos[p + 2] = nz * minR;
          const vn = vel[p] * nx + vel[p + 2] * nz;
          if (vn < 0) {
            vel[p] -= vn * nx;
            vel[p + 2] -= vn * nz;
          }
        }
      }
      // Collision avec le ballon : la brume glisse le long de la sphère
      const d = Math.hypot(pos[p], pos[p + 1], pos[p + 2]);
      if (d < R + pad) {
        const nx = pos[p] / d;
        const ny = pos[p + 1] / d;
        const nz = pos[p + 2] / d;
        pos[p] = nx * (R + pad);
        pos[p + 1] = ny * (R + pad);
        pos[p + 2] = nz * (R + pad);
        const vn = vel[p] * nx + vel[p + 1] * ny + vel[p + 2] * nz;
        if (vn < 0) {
          vel[p] -= vn * nx;
          vel[p + 1] -= vn * ny;
          vel[p + 2] -= vn * nz;
        }
      }
      const alpha = THREE.MathUtils.smoothstep(f, 0, 0.14) * (1 - THREE.MathUtils.smoothstep(f, 0.5, 1));
      offsets.setXYZ(i, pos[p], pos[p + 1], pos[p + 2]);
      params.setXYZW(i, size, alpha, seed[i] * 6.28 + age[i] * spin[i], seed[i]);
    }
    offsets.needsUpdate = true;
    params.needsUpdate = true;

    const u = uniforms;
    u.uTime.value = state.clock.elapsedTime;
    u.uTheme.value = flaskRuntime.theme;
    u.uOpacity.value = tuning.opacity;
    u.uTint.value = tuning.tint;
    // Fond sombre : brume néon additive
    material.blending = flaskRuntime.theme > 0.5 ? THREE.AdditiveBlending : THREE.NormalBlending;
  }, -1);

  return (
    <mesh geometry={geometry} frustumCulled={false} renderOrder={7} onBeforeRender={flagGlassPass} material={material} />
  );
}
