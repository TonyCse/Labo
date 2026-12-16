import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useTuning } from '@/store/useTuning';
import { FLASK } from './flask.constants';
import { flaskRuntime } from './flaskRuntime';

// Fiole penchée, quand le liquide affleure la lèvre ou vient d'y couler (l'écoulement lui-même : PourStream) :
// une goutte puis une seconde, plus petite, perlent au bord le plus bas de la lèvre et s'étirent vers le sol ;
// elles rentrent quand la fiole se rétablit. Direction et intensité écrites par Flask (`dripDown`, `drip`).

const DROPS = [
  { delay: 0, size: 1, spread: 0, reach: 1 },
  { delay: 0.35, size: 0.6, spread: 0.42, reach: 0.7 },
] as const;

const Y_AXIS = new THREE.Vector3(0, 1, 0);

export function LipDrops() {
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const geometry = useMemo(() => new THREE.SphereGeometry(1, 20, 14), []);
  const material = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        roughness: 0.05,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        envMapIntensity: 1.8,
        transparent: true,
        opacity: 0.94,
      }),
    [],
  );
  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );

  useFrame((state) => {
    const drip = flaskRuntime.drip;
    const size = useTuning.getState().physics.dropSize;
    const down = flaskRuntime.dripDown;
    const side = Math.atan2(down.z, down.x);
    material.color.copy(flaskRuntime.colorLight);
    material.emissive.copy(flaskRuntime.color).multiplyScalar(0.3 + flaskRuntime.theme * 0.5);
    const time = state.clock.elapsedTime;
    DROPS.forEach((drop, index) => {
      const mesh = meshes.current[index];
      if (!mesh) return;
      const k = THREE.MathUtils.smoothstep(drip, drop.delay, 1);
      mesh.visible = k > 0.02 && !flaskRuntime.broken;
      if (!mesh.visible) return;
      const radius = size * drop.size * Math.min(1, k * 1.6);
      const stretch = 1 + 0.9 * k;
      // Sur le bord bas de la lèvre, puis la goutte pend vers le sol en tremblant un peu
      const angle = side + drop.spread;
      const hang = k * k * 0.04 * drop.reach * (1 + 0.15 * Math.sin(time * 9 + index * 2.1)) + radius * stretch * 0.55;
      mesh.position
        .set(Math.cos(angle) * FLASK.lip.outerRadius, FLASK.topY - 0.012, Math.sin(angle) * FLASK.lip.outerRadius)
        .addScaledVector(down, hang);
      mesh.quaternion.setFromUnitVectors(Y_AXIS, down);
      mesh.scale.set(radius, radius * stretch, radius);
    });
  }, -4);

  return (
    <>
      {DROPS.map((drop, index) => (
        <mesh
          key={drop.delay}
          ref={(mesh) => {
            meshes.current[index] = mesh;
          }}
          geometry={geometry}
          material={material}
          visible={false}
          renderOrder={7}
          userData={{ precompile: true }}
        />
      ))}
    </>
  );
}
