import { MeshTransmissionMaterial } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { QUALITY_PRESETS } from '@/config/experience';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { useFlaskMesh } from './FlaskModel';
import { flaskRuntime } from './flaskRuntime';
import { glassPass } from './glassPass';

type TransmissionMaterial = THREE.MeshPhysicalMaterial & {
  uniforms: Record<string, THREE.IUniform>;
  chromaticAberration: number;
  distortion: number;
  temporalDistortion: number;
  anisotropicBlur: number;
};

/**
 * Lèvre roulée du col (maquette v2) : un tore fusionné à la géométrie de la fiole (un seul mesh, un
 * seul matériau de transmission). Mesures en unités scène ; `y` dans le repère du mesh (décalé par
 * la quantification du GLB).
 */
function withRolledLip(flask: THREE.BufferGeometry, offsetY: number, lip: { radius: number; tube: number; y: number }) {
  const torus = new THREE.TorusGeometry(lip.radius, lip.tube, 20, 96);
  torus.rotateX(Math.PI / 2);
  torus.translate(0, lip.y - offsetY, 0);
  torus.deleteAttribute('uv');
  const source = flask.clone();
  for (const name of Object.keys(source.attributes)) if (name !== 'position' && name !== 'normal') source.deleteAttribute(name);
  // Les attributs quantifiés du GLB (entiers normalisés) ne se fusionnent pas avec des flottants
  for (const name of ['position', 'normal'] as const) {
    const attribute = source.getAttribute(name);
    if (!(attribute.array instanceof Float32Array)) {
      const floats = new Float32Array(attribute.count * attribute.itemSize);
      for (let i = 0; i < attribute.count; i++) {
        for (let c = 0; c < attribute.itemSize; c++) floats[i * attribute.itemSize + c] = attribute.getComponent(i, c);
      }
      source.setAttribute(name, new THREE.BufferAttribute(floats, attribute.itemSize));
    }
  }
  const merged = mergeGeometries([source, torus]);
  source.dispose();
  torus.dispose();
  return merged ?? flask;
}

/**
 * Le seul MeshTransmissionMaterial de la scène. Il re-rend la scène dans un FBO et la
 * réfracte : aurora, liquide, bulles et (au scroll) les mots.
 */
export function FlaskGlass() {
  const flask = useFlaskMesh();
  const quality = useLab((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const glass = useTuning((s) => s.glass);
  const lip = useMemo(() => ({ radius: glass.lipRadius, tube: glass.lipTube, y: glass.lipY }), [glass.lipRadius, glass.lipTube, glass.lipY]);
  const geometry = useMemo(() => withRolledLip(flask.geometry, flask.position.y, lip), [flask, lip]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<TransmissionMaterial>(null);
  // Le type de ref exposé par drei décrit les props, pas l'instance : on la récupère ici
  const setMaterial = useCallback((instance: unknown) => {
    material.current = instance as TransmissionMaterial | null;
  }, []);
  // Valeurs animées, appliquées juste avant le dessin du verre
  const live = useRef({ thickness: glass.thickness, aberration: glass.chromaticAberration, ior: glass.ior });

  useEffect(() => {
    glassPass.mesh = mesh.current;
    glassPass.material = material.current;
    return () => {
      glassPass.mesh = null;
      glassPass.material = null;
    };
  }, []);

  useFrame((_, delta) => {
    const m = material.current;
    if (!m) return;
    glassPass.mesh = mesh.current;
    glassPass.material = m;
    const t = useTuning.getState().glass;
    const words = useTuning.getState().words;
    const boil = flaskRuntime.boil;
    const overlap = flaskRuntime.wordOverlap;
    const dt = Math.min(delta, 1 / 30);
    // Ébullition : miroitement (distorsion, aberration) ; mot dans le ballon : effet loupe
    live.current.thickness = THREE.MathUtils.damp(live.current.thickness, t.thickness * (1 + overlap * words.magnify), 6, dt);
    live.current.aberration = THREE.MathUtils.damp(
      live.current.aberration,
      (t.chromaticAberration + t.hoverAberration * boil) * (1 - overlap * words.clarity),
      5,
      dt,
    );
    live.current.ior = t.ior + overlap * words.magnifyIor;
    m.distortion = t.distortion * (1 + boil * 1.4);
    m.temporalDistortion = t.temporalDistortion * (1 + boil * 3);
    m.anisotropicBlur = t.anisotropicBlur * (1 - overlap * words.clarity);
    m.envMapIntensity = t.envMapIntensity * (1 - flaskRuntime.theme * 0.25);
    // Fiole partie au fond du tunnel : MTM saute ses rendus FBO quand son matériau est invisible
    m.visible = flaskRuntime.depart < 0.985;
  }, -1);

  // MeshTransmissionMaterial réinitialise `thickness` après son FBO : on l'écrase au dessin.
  const applyLive = (
    _renderer: THREE.WebGLRenderer,
    _scene: THREE.Scene,
    _camera: THREE.Camera,
    _geometry: THREE.BufferGeometry,
    drawn: THREE.Material,
  ) => {
    const m = material.current;
    if (!m || drawn !== m) return;
    m.thickness = live.current.thickness;
    m.chromaticAberration = live.current.aberration;
    m.ior = live.current.ior;
  };

  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      position={flask.position}
      quaternion={flask.quaternion}
      scale={flask.scale}
      onBeforeRender={applyLive}
    >
      <MeshTransmissionMaterial
        ref={setMaterial}
        samples={preset.glassSamples}
        resolution={preset.glassResolution}
        backside={glass.backside}
        backsideThickness={glass.backsideThickness}
        thickness={glass.thickness}
        roughness={glass.roughness}
        ior={glass.ior}
        chromaticAberration={glass.chromaticAberration}
        anisotropicBlur={glass.anisotropicBlur}
        distortion={glass.distortion}
        distortionScale={glass.distortionScale}
        temporalDistortion={glass.temporalDistortion}
        envMapIntensity={glass.envMapIntensity}
        clearcoat={glass.clearcoat}
        clearcoatRoughness={0}
        attenuationColor={glass.attenuationColor}
        attenuationDistance={glass.attenuationDistance}
        color="#ffffff"
      />
    </mesh>
  );
}
