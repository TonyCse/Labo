'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { BALLOON_BOTTOM, BALLOON_LIP, BALLOON_NECK, balloonBody, createBalloonGeometry } from '../balloon/geometry';
import { BALLOON_FS, BALLOON_VS, FLASH_FS } from '../balloon/shaders';
import { CAMERA } from '../config';
import { isPartVisible } from '../params';
import { exitShape, portalRuntime } from '../portal';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { backgroundUniforms, FULLSCREEN_VS } from './backgroundGlsl';

// Sortie de /bizarre (« on était dans le ballon », `exitShape` de `portal.ts`) : le blanc du col franchi
// (voile plein écran, par-dessus le tunnel puis le papier), puis le ballon vu de dehors, sur le papier
// revenu. Il a sa propre caméra (matrices en uniforms, la caméra de la scène sert à la fiole) : au sortir
// du col elle regarde l'ouverture d'en dessous, à l'envers, puis se retourne et recule en tournant
// jusqu'au ballon entier, de face ; il gonfle ensuite par paliers au défilement (la nuit du tunnel, dedans,
// s'efface, le latex s'amincit). Tout suit le défilement (réversible) ; flottement léger en plus, arrêté au
// gel et en mouvement réduit. Mouvement réduit : ni retournement ni gonflement, le ballon paraît après le
// blanc, gonflé.

const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Gonflement par paliers : une bouffée rapide, puis un palier (`steps` bouffées). */
function puffs(u: number, steps: number) {
  const n = Math.max(1, Math.round(steps));
  const x = Math.min(1, Math.max(0, u)) * n;
  const i = Math.min(n - 1, Math.floor(x));
  return (i + smoothstep(0.1, 0.65, x - i)) / n;
}

export function Balloon() {
  const visiblePart = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const balloon = useRef<THREE.Mesh>(null);
  const flash = useRef<THREE.Mesh>(null);
  const clock = useRef(0);

  const parts = useMemo(() => {
    const geometry = createBalloonGeometry();
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.02, 80);
    const material = new THREE.ShaderMaterial({
      vertexShader: BALLOON_VS,
      fragmentShader: BALLOON_FS,
      uniforms: {
        ...backgroundUniforms,
        uViewM: { value: new THREE.Matrix4() },
        uProjM: { value: new THREE.Matrix4() },
        uInflate: { value: 1 },
        uStretch: { value: 1 },
        uNeck: { value: BALLOON_NECK },
        uCamPos: { value: new THREE.Vector3() },
        uTransmit: { value: new THREE.Color() },
        uDeep: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color() },
        uThick: { value: 1 },
        uWindow: { value: 1 },
        uMullion: { value: 0.03 },
        uSheen: { value: 0.5 },
        uRefract: { value: 16 },
        uNight: { value: 0 },
        uWrinkle: { value: 0 },
        uPixelRatio: { value: 1 },
        uBody: { value: new THREE.Vector4(0, 0, 0, 1) },
        uClock: { value: 0 },
        uRot: { value: new THREE.Matrix3() },
      },
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    });
    const flashMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VS,
      fragmentShader: FLASH_FS,
      uniforms: { uWhite: { value: 0 } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    return { geometry, camera, material, flashMaterial, target: new THREE.Vector3(), center: new THREE.Vector3(), lip: new THREE.Vector3(0, BALLOON_LIP.y + 0.04, 0) };
  }, []);
  useEffect(
    () => () => {
      parts.geometry.dispose();
      parts.material.dispose();
      parts.flashMaterial.dispose();
    },
    [parts],
  );

  useFrame((state, delta) => {
    const mesh = balloon.current;
    const veil = flash.current;
    if (!mesh || !veil) return;
    const { portal: p, balloon: b } = useBizarreTuning.getState();
    const bz = useBizarre.getState();
    const reduced = bz.reducedMotion;
    const still = bz.freeze || reduced;
    const ex = exitShape(portalRuntime.exit, p);
    const on = visiblePart && portalRuntime.exit > 0;
    // Blanc du col : par-dessus le tunnel, puis le papier et le ballon (mouvement réduit : le fondu)
    veil.visible = on && ex.white > 0.001;
    parts.flashMaterial.uniforms.uWhite.value = ex.white;
    const show = on && ex.paper;
    mesh.visible = show;
    if (!show) return;

    // Gonflement par paliers ; dégonflé, le latex est plus épais, plissé, plus allongé ; la nuit dedans
    // s'efface en gonflant
    const k0 = Math.min(Math.max(b.inflateFrom, 0.2), 1);
    const grow = reduced ? 1 : puffs(ex.inflate, b.steps);
    const k = k0 + (1 - k0) * grow;
    const stretch = 1 + 0.07 * (1 - grow);
    const body = balloonBody(k, stretch);
    const u = parts.material.uniforms;
    u.uInflate.value = k;
    u.uStretch.value = stretch;
    u.uThick.value = b.thickness * THREE.MathUtils.lerp(b.thickLow, 1, grow);
    u.uWrinkle.value = b.wrinkle * (1 - grow) * (1 - grow);
    u.uNight.value = b.night * (reduced ? 0 : 1 - smoothstep(0.05, 0.85, ex.inflate));
    (u.uBody.value as THREE.Vector4).set(0, body.center, 0, body.radius);
    (u.uTransmit.value as THREE.Color).set(b.transmit);
    (u.uDeep.value as THREE.Color).set(b.deep);
    (u.uGlow.value as THREE.Color).set(b.glow);
    u.uWindow.value = b.window;
    u.uMullion.value = b.mullion;
    u.uSheen.value = b.sheen;
    u.uRefract.value = b.refract;
    u.uPixelRatio.value = state.viewport.dpr;

    // Flottement
    if (!still) clock.current += Math.min(delta, 0.1);
    const time = still ? 0 : clock.current;
    const float = still ? 0 : b.float;
    mesh.position.set(0, 0.035 * Math.sin(time * 0.9) * float, 0);
    mesh.rotation.set(0.02 * Math.sin(time * 0.5) * float, 0.18 * Math.sin(time * 0.21) * float, 0.04 * Math.sin(time * 0.63) * float);
    u.uClock.value = time;
    mesh.updateMatrixWorld();
    (u.uRot.value as THREE.Matrix3).setFromMatrix4(mesh.matrixWorld);

    // Cadrage final : le ballon gonflé tient dans `frame` de la hauteur (et de la largeur en portrait)
    const W = state.size.width;
    const H = state.size.height;
    const aspect = W / Math.max(H, 1);
    const camera = parts.camera;
    const tan = Math.tan((camera.fov * DEG) / 2);
    const full = balloonBody(1, 1);
    const frame = Math.min(Math.max(b.frame, 0.2), 0.98);
    const distance = Math.max((full.top - BALLOON_BOTTOM) / 2 / frame / tan, (1.12 / Math.min(frame + 0.12, 0.95)) / (tan * aspect));
    // Centre visé : celui du ballon courant (il reste au milieu en gonflant)
    const centerY = (body.top + BALLOON_BOTTOM) / 2;

    // Retournement : sous l'ouverture du col, à l'envers, puis recul en tournant jusqu'à la face
    // (d'abord sous l'ouverture : on voit d'où l'on sort, la nuit dedans), puis recul en tournant
    const turn = reduced ? 1 : ex.turn;
    const away = smoothstep(0.28, 1, turn);
    const target = parts.target.copy(parts.lip).lerp(parts.center.set(0, centerY, 0), smoothstep(0.3, 0.95, turn));
    const elevation = THREE.MathUtils.lerp(-86, 3, smoothstep(0.25, 0.92, turn)) * DEG;
    const azimuth = THREE.MathUtils.lerp(-38, 0, smoothstep(0.3, 1, turn)) * DEG;
    const near = THREE.MathUtils.lerp(0.3, 0.62, smoothstep(0, 0.3, turn));
    const dist = Math.exp(THREE.MathUtils.lerp(Math.log(near), Math.log(distance), Math.pow(away, 0.85)));
    const roll = Math.PI * Math.pow(1 - smoothstep(0, 0.3, turn), 2);
    camera.position.set(Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth)).multiplyScalar(dist).add(target);
    camera.up.copy(UP);
    camera.lookAt(target);
    camera.rotateZ(roll);
    camera.aspect = aspect;
    camera.near = Math.max(0.01, dist * 0.05);
    camera.far = dist + 20;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    (u.uViewM.value as THREE.Matrix4).copy(camera.matrixWorldInverse);
    (u.uProjM.value as THREE.Matrix4).copy(camera.projectionMatrix);
    (u.uCamPos.value as THREE.Vector3).copy(camera.position);
  }, -1);

  return (
    <>
      <mesh ref={balloon} geometry={parts.geometry} material={parts.material} renderOrder={7} frustumCulled={false} visible={false} />
      <mesh ref={flash} material={parts.flashMaterial} renderOrder={7.5} frustumCulled={false} visible={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
    </>
  );
}
