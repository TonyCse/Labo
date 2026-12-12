import { Environment, Lightformer, useEnvironment } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FLASK } from '@/components/flask/flask.constants';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { shakeOffset } from './fxRuntime';
import { viewRuntime } from './viewRuntime';

/**
 * Remet `autoClear` à vrai en début de frame : postprocessing le force à false,
 * ce qui empêcherait le FBO du verre (et nos render targets) d'être vidés.
 */
function RendererGuard() {
  useFrame(({ gl }) => {
    gl.autoClear = true;
  }, -100);
  return null;
}

/** Caméra : distance calculée pour cadrer la fiole selon le viewport, parallaxe au pointeur. */
function CameraRig() {
  const size = useThree((s) => s.size);
  /** Position amortie, avant la secousse éventuelle (explosion du ballon). */
  const base = useRef({ x: 0, y: 0 });
  useFrame((state, delta) => {
    const camera = state.camera as THREE.PerspectiveCamera;
    const tuning = useTuning.getState().camera;
    const reduced = useLab.getState().reducedMotion;
    if (camera.fov !== tuning.fov) {
      camera.fov = tuning.fov;
      camera.updateProjectionMatrix();
    }
    const aspect = size.width / Math.max(size.height, 1);
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(tuning.fov) / 2);
    // Portrait : la fiole rétrécit et remonte dans le cadre, le bas de l'écran revient au texte
    const portrait = THREE.MathUtils.smoothstep(1 - aspect, 0, 0.35);
    const fillHeight = THREE.MathUtils.lerp(tuning.fillHeight, tuning.portraitFillHeight, portrait);
    const byHeight = FLASK.height / fillHeight / (2 * tanHalf);
    const byWidth = (FLASK.ball.outerRadius * 2) / tuning.fillWidth / (2 * tanHalf * aspect);
    const distance = Math.max(byHeight, byWidth);
    const lift = portrait * tuning.portraitLift * 2 * distance * tanHalf;
    const k = reduced ? 0 : tuning.parallax;
    const b = base.current;
    b.x = THREE.MathUtils.damp(b.x, state.pointer.x * k, 2.5, delta);
    b.y = THREE.MathUtils.damp(b.y, state.pointer.y * k * 0.6 - lift, 2.5, delta);
    const shake = shakeOffset();
    camera.position.x = b.x + shake.x;
    camera.position.y = b.y + shake.y;
    camera.position.z = THREE.MathUtils.damp(camera.position.z, distance, 4, delta);
    camera.lookAt(0, -lift, 0);
    viewRuntime.targetY = -lift;
    viewRuntime.distance = camera.position.z;
    viewRuntime.aspect = aspect;
    viewRuntime.portrait = portrait;
    viewRuntime.tanHalfFov = tanHalf;
  }, -10);
  return null;
}

/** Studio de prise de vue (Poly Haven, CC0) : cyclo blanc, boîtes à lumière octogonales, plafond sombre. */
const HDRI_URL = '/hdri/studio_small_09_1k.hdr';
useEnvironment.preload({ files: HDRI_URL });

/**
 * Éclairage d'environnement : HDRI de studio projetée sur une sphère (intensité et rotation réglables)
 * et Lightformers (bandes rectangulaires) pour les reflets nets et longilignes du verre. Rendu une fois
 * dans une cubemap, recalculé quand un réglage change.
 */
function StudioEnvironment() {
  const hdri = useEnvironment({ files: HDRI_URL });
  const env = useTuning((s) => s.environment);
  const studioColor = useMemo(() => new THREE.Color().setScalar(env.hdri), [env.hdri]);
  const k = env.lights;
  return (
    <Environment resolution={512} frames={1} background={false} environmentIntensity={env.intensity}>
      <mesh scale={40} rotation-y={env.turn * Math.PI * 2}>
        <sphereGeometry args={[1, 64, 32]} />
        <meshBasicMaterial map={hdri} color={studioColor} side={THREE.BackSide} toneMapped={false} />
      </mesh>
      <Lightformer form="rect" intensity={5 * k} position={[-3.2, 0.6, 2.4]} scale={[0.9, 7, 1]} target={[0, 0, 0]} />
      <Lightformer form="rect" intensity={3.2 * k} position={[3.4, 0.2, 1.8]} scale={[0.55, 7, 1]} target={[0, 0, 0]} />
      <Lightformer form="rect" intensity={2.4 * k} position={[0, 4.5, 0.6]} scale={[5, 2.5, 1]} target={[0, 0, 0]} />
      <Lightformer form="rect" intensity={1.1 * k} position={[0, 0.4, -5]} scale={[9, 3, 1]} target={[0, 0, 0]} />
      <Lightformer form="ring" intensity={2.4 * k} position={[1.9, 2.7, 3.3]} scale={0.6} target={[0, 0, 0]} />
    </Environment>
  );
}

export function Stage() {
  return (
    <>
      <RendererGuard />
      <CameraRig />
      <StudioEnvironment />
    </>
  );
}
