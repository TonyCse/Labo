import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { FLASK } from './flask.constants';
import { flaskRuntime } from './flaskRuntime';

// Recette : chaque ingrédient versé devient une goutte de sa couleur qui tombe dans le col
// (repère local de la fiole), touche la surface, éclabousse, puis rejoint le mélange.
// Un seul InstancedMesh pour les gouttes et les gouttelettes, mis à jour sur CPU.

const MAX_PARTICLES = 64;

const VERTEX = /* glsl */ `
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorld;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec4 world = m * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(m) * normal);
  #ifdef USE_INSTANCING_COLOR
  vColor = instanceColor;
  #else
  vColor = vec3(1.0);
  #endif
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
uniform float uTheme;
varying vec3 vColor;
varying vec3 vNormalW;
varying vec3 vWorld;
const vec3 LIGHT_DIR = vec3(-0.3713907, 0.8253127, 0.4126563);
void main() {
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vWorld);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 2.5);
  float spec = pow(max(dot(reflect(-LIGHT_DIR, N), V), 0.0), 70.0);
  // Coeur lumineux (lumiere transmise), bords plus denses, reflet net
  vec3 col = vColor * (0.72 + 0.4 * ndv);
  col = mix(col, vColor * 0.5, fres * 0.55);
  col += spec * 0.95 + fres * 0.12;
  col *= 1.0 + uTheme * 1.7;
  gl_FragColor = vec4(col, 0.97);
  #include <colorspace_fragment>
}`;

interface Particle {
  active: boolean;
  /** 0 : goutte versée (déclenche le mélange à l'impact), 1 : gouttelette d'éclaboussure. */
  kind: 0 | 1;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  size: number;
  color: THREE.Color;
  age: number;
}

const matrix = new THREE.Matrix4();
const scale = new THREE.Vector3();
const upright = new THREE.Quaternion();

export function IngredientDrops() {
  const { mesh, material, particles } = useMemo(() => {
    const geometry = new THREE.SphereGeometry(1, 20, 14);
    const shader = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uTheme: { value: 0 } },
      transparent: true,
      depthWrite: false,
    });
    const instanced = new THREE.InstancedMesh(geometry, shader, MAX_PARTICLES);
    // Couleurs d'instance créées d'emblée : un seul programme, compilé avec le reste de la scène
    instanced.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    instanced.instanceColor.setUsage(THREE.DynamicDrawUsage);
    instanced.count = 0;
    instanced.frustumCulled = false;
    instanced.renderOrder = 4;
    const pool: Particle[] = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      kind: 0,
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      size: 0,
      color: new THREE.Color(),
      age: 0,
    }));
    return { mesh: instanced, material: shader, particles: pool };
  }, []);

  useEffect(
    () => () => {
      mesh.geometry.dispose();
      material.dispose();
      mesh.dispose();
    },
    [mesh, material],
  );

  // Nouvel ingrédient versé : une goutte part du col. Fiole vidée : tout disparaît.
  useEffect(
    () =>
      useLab.subscribe(
        (s) => s.recipe,
        (recipe, previous) => {
          if (recipe.length < previous.length) {
            particles.forEach((p) => (p.active = false));
            return;
          }
          const { mixed } = useLab.getState();
          const size = useTuning.getState().recipe.dropSize;
          for (let i = previous.length; i < recipe.length; i++) {
            // Versement instantané (mouvement réduit) : déjà mélangé, pas de goutte
            if (i < mixed) continue;
            const p = particles.find((candidate) => !candidate.active);
            if (!p) break;
            p.active = true;
            p.kind = 0;
            p.position.set(0, FLASK.topY + 0.04, 0);
            p.velocity.set(0, -0.5, 0);
            p.size = size;
            p.color.set(recipe[i].color);
            p.age = 0;
          }
        },
      ),
    [particles],
  );

  useFrame((_, delta) => {
    const dt = Math.min(delta, 1 / 30);
    const tuning = useTuning.getState().recipe;
    // Surface libre dans le repère de la fiole (inclinaison négligée : la chute suit l'axe du col)
    const surface = flaskRuntime.fill;
    let count = 0;

    for (const p of particles) {
      if (!p.active) continue;
      p.age += dt;
      p.velocity.y -= tuning.gravity * dt;
      p.position.addScaledVector(p.velocity, dt);

      if (p.kind === 0 && p.position.y - p.size * 0.5 <= surface) {
        p.active = false;
        splash(p, surface, tuning.droplets);
        useLab.getState().landIngredient();
        continue;
      }
      if ((p.kind === 1 && p.velocity.y < 0 && p.position.y <= surface) || p.age > 3) {
        p.active = false;
        continue;
      }

      // Étirement dans le sens de la chute (volume conservé)
      const stretch = 1 + Math.min(p.velocity.length() * 0.12, 0.8);
      const squeeze = p.size / Math.sqrt(stretch);
      scale.set(squeeze, p.size * stretch, squeeze);
      matrix.compose(p.position, upright, scale);
      mesh.setMatrixAt(count, matrix);
      mesh.setColorAt(count, p.color);
      count++;
    }

    mesh.count = count;
    if (count > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    material.uniforms.uTheme.value = flaskRuntime.theme;
  }, -1);

  /** Impact : rides de surface et gouttelettes projetées en couronne. */
  function splash(drop: Particle, surface: number, droplets: number) {
    flaskRuntime.splash = 1;
    for (let k = 0; k < droplets; k++) {
      const q = particles.find((candidate) => !candidate.active);
      if (!q) return;
      const angle = (k / droplets) * Math.PI * 2 + Math.random() * 0.6;
      const spread = 0.22 + Math.random() * 0.3;
      q.active = true;
      q.kind = 1;
      q.position.set(drop.position.x, surface + 0.012, drop.position.z);
      q.velocity.set(Math.cos(angle) * spread, 0.8 + Math.random() * 0.8, Math.sin(angle) * spread);
      q.size = drop.size * (0.2 + Math.random() * 0.22);
      q.color.copy(drop.color);
      q.age = 0;
    }
  }

  return <primitive object={mesh} />;
}
