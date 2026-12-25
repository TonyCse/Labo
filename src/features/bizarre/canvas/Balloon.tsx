'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  BALLOON_BOTTOM,
  BALLOON_KNOT,
  BALLOON_NECK,
  NEEDLE,
  balloonBody,
  createBalloonGeometry,
  createNeedleGeometry,
  createShredGeometry,
  createStringGeometry,
} from '../balloon/geometry';
import { balloonPalette } from '../balloon/palette';
import { popDuration, popRuntime, popTime } from '../balloon/pop';
import { BALLOON_FS, BALLOON_VS, FLASH_FS, NEEDLE_FS, NEEDLE_VS, SHADOW_FS, SHRED_FS, SHRED_VS, STRING_FS, STRING_VS, TEAR_MAX } from '../balloon/shaders';
import { CAMERA } from '../config';
import { isPartVisible } from '../params';
import { exitShape, portalRuntime } from '../portal';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { backgroundUniforms, FULLSCREEN_VS } from './backgroundGlsl';

// Sortie de /bizarre (« on était dans le ballon », `exitShape` de `portal.ts`) : l'éclair du col franchi
// (voile plein écran, par-dessus le tunnel puis le papier), puis le ballon vu de dehors, sur le papier
// revenu, de la teinte de la formule enregistrée (rose sans formule, `balloon/palette.ts`). Il a sa propre
// caméra (matrices en uniforms, la caméra de la scène sert à la fiole) : elle sort du col à reculons en
// regardant dans le ballon (dans le tunnel, elle s'est déjà retournée : on le voit devant soi, la galaxie
// dedans), recule le long de l'axe, le col se referme en nœud, puis elle tourne jusqu'au ballon entier, de
// face, pendant que la ficelle se déroule ; il gonfle ensuite par paliers au défilement, toujours tendu (le
// latex s'amincit), la galaxie reste dedans.
// Gonflé au maximum, une aiguille tombe d'en haut et le crève (`balloon/pop.ts` : temps réel, réversible) :
// latex enfoncé, déchirure du pôle au nœud au ralenti, lambeaux qui s'enroulent, puis aiguille, nœud et
// ficelle qui tombent. Ombre douce sur le fond. Tout le reste suit le défilement (réversible) ; flottement
// léger en plus, arrêté au gel et en mouvement réduit. Mouvement réduit : ni retournement ni gonflement ni
// éclatement joué, le ballon paraît après le blanc, gonflé et noué, et disparaît d'un coup au bout.

const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
/** Rayon de la ficelle (unités ; jamais moins de 0,75 px à l'écran). */
const STRING_RADIUS = 0.0032;
const STRING_LENGTH = 3.6;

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
  const quality = useBizarre((s) => s.quality);
  const shredCount = Math.round(useBizarreTuning.getState().balloon.shreds * (quality === 'high' ? 1 : quality === 'medium' ? 0.75 : 0.5));
  const balloon = useRef<THREE.Mesh>(null);
  const flash = useRef<THREE.Mesh>(null);
  const string = useRef<THREE.Mesh>(null);
  const needle = useRef<THREE.Mesh>(null);
  const shreds = useRef<THREE.Mesh>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const clock = useRef(0);

  const parts = useMemo(() => {
    const geometry = createBalloonGeometry();
    const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.02, 80);
    // Uniforms partagés : caméra, reste qui tombe, studio, ombre
    const shared = {
      uViewM: { value: new THREE.Matrix4() },
      uProjM: { value: new THREE.Matrix4() },
      uCamPos: { value: new THREE.Vector3() },
      uFall: { value: new THREE.Vector4() },
      uKnotPos: { value: new THREE.Vector3(0, BALLOON_KNOT, 0) },
      uWindow: { value: 1 },
      uMullion: { value: 0.03 },
      uPixelRatio: { value: 1 },
      uShadowE: { value: new THREE.Vector4(0, 0, 1, 1) },
      uShadowTint: { value: new THREE.Color(1, 1, 1) },
      uCausticTint: { value: new THREE.Color(1, 1, 1) },
      uShadowK: { value: new THREE.Vector2() },
      uDeep: { value: new THREE.Color() },
      uTransmit: { value: new THREE.Color() },
    };
    const material = new THREE.ShaderMaterial({
      vertexShader: BALLOON_VS,
      fragmentShader: BALLOON_FS,
      uniforms: {
        ...backgroundUniforms,
        ...shared,
        uInflate: { value: 1 },
        uNeck: { value: BALLOON_NECK },
        uClose: { value: 0 },
        uTwist: { value: 2 },
        uKnot: { value: 0 },
        uDimple: { value: new THREE.Vector3(0, 0.2, 0) },
        uGlow: { value: new THREE.Color() },
        uGlowSpot: { value: 1 },
        uThick: { value: 1 },
        uSheen: { value: 0.5 },
        uSatin: { value: 0.3 },
        uRefract: { value: 16 },
        uBlur: { value: 4 },
        uNight: { value: 0 },
        uTwinkle: { value: 1 },
        uNebulaA: { value: new THREE.Color() },
        uNebulaB: { value: new THREE.Color() },
        uRimTint: { value: new THREE.Color() },
        uCamLocal: { value: new THREE.Vector3() },
        uBody: { value: new THREE.Vector4(0, 0, 0, 1) },
        uClock: { value: 0 },
        uRot: { value: new THREE.Matrix3() },
        uTear: { value: new THREE.Vector4() },
      },
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
    });
    const stringMaterial = new THREE.ShaderMaterial({
      vertexShader: STRING_VS,
      fragmentShader: STRING_FS,
      uniforms: {
        ...shared,
        uShown: { value: 0 },
        uLength: { value: STRING_LENGTH },
        uClock: { value: 0 },
        uSway: { value: 1 },
        uRadius: { value: STRING_RADIUS },
        uPxH: { value: 1 },
        uColor: { value: new THREE.Color() },
      },
    });
    const needleMaterial = new THREE.ShaderMaterial({
      vertexShader: NEEDLE_VS,
      fragmentShader: NEEDLE_FS,
      uniforms: { ...shared },
      side: THREE.DoubleSide,
    });
    const shredMaterial = new THREE.ShaderMaterial({
      vertexShader: SHRED_VS,
      fragmentShader: SHRED_FS,
      uniforms: {
        ...backgroundUniforms,
        ...shared,
        uTau: { value: 0 },
        uTearTime: { value: 0.1 },
        uSphere: { value: new THREE.Vector2(0, 1) },
        uSpeed: { value: 3 },
        uGravity: { value: 9 },
      },
      side: THREE.DoubleSide,
    });
    const shadowMaterial = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VS,
      fragmentShader: SHADOW_FS,
      uniforms: { uView: backgroundUniforms.uView, ...shared },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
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
    return {
      geometry,
      stringGeometry: createStringGeometry(STRING_LENGTH),
      needleGeometry: createNeedleGeometry(),
      camera,
      material,
      stringMaterial,
      needleMaterial,
      shredMaterial,
      shadowMaterial,
      flashMaterial,
      target: new THREE.Vector3(),
      center: new THREE.Vector3(),
      probe: new THREE.Vector3(),
      eye: new THREE.Vector3(),
      tint: new THREE.Color(),
      quat: new THREE.Quaternion(),
      qa: new THREE.Quaternion(),
      euler: new THREE.Euler(),
      axisY: new THREE.Vector3(0, 1, 0),
    };
  }, []);
  const shredGeometry = useMemo(() => createShredGeometry(Math.max(4, shredCount), TEAR_MAX - 0.05), [shredCount]);
  useEffect(() => () => shredGeometry.dispose(), [shredGeometry]);
  useEffect(
    () => () => {
      parts.geometry.dispose();
      parts.stringGeometry.dispose();
      parts.needleGeometry.dispose();
      parts.material.dispose();
      parts.stringMaterial.dispose();
      parts.needleMaterial.dispose();
      parts.shredMaterial.dispose();
      parts.shadowMaterial.dispose();
      parts.flashMaterial.dispose();
    },
    [parts],
  );

  useFrame((state, delta) => {
    const mesh = balloon.current;
    const veil = flash.current;
    const cord = string.current;
    const pin = needle.current;
    const bits = shreds.current;
    const shade = shadow.current;
    if (!mesh || !veil || !cord || !pin || !bits || !shade) return;
    const { portal: p, balloon: b } = useBizarreTuning.getState();
    const bz = useBizarre.getState();
    const reduced = bz.reducedMotion;
    const still = bz.freeze || reduced;
    const ex = exitShape(portalRuntime.exit, p);
    const on = visiblePart && portalRuntime.exit > 0;
    // Blanc du col : par-dessus le tunnel, puis le papier et le ballon (mouvement réduit : le fondu)
    veil.visible = on && ex.white > 0.001;
    parts.flashMaterial.uniforms.uWhite.value = ex.white;

    // Éclatement (temps de la scène τ, ralenti après le perçage)
    const tReal = popRuntime.t;
    const gone = tReal >= popDuration(b) - 1e-4;
    const tau = popTime(tReal, b);
    const tDrop = Math.max(b.popDelay, 0);
    const tContact = tDrop + Math.max(b.needleFall, 0.05);
    const tPierce = tContact + Math.max(b.dimple, 0.01);
    const tear = Math.max(b.tear, 0.01);
    const since = tau - tPierce;
    const tearK = Math.min(1, Math.max(0, since / tear));

    const show = on && ex.paper && !gone;
    mesh.visible = show;
    shade.visible = show;
    pin.visible = false;
    bits.visible = false;
    if (!show) return;

    // Gonflement par paliers, toujours tendu (2026-12-25 : plus d'effet flétri) ; le latex s'amincit en
    // gonflant ; la galaxie reste dedans (arrêtée au gel et en mouvement réduit)
    const k0 = Math.min(Math.max(b.inflateFrom, 0.2), 1);
    const grow = reduced ? 1 : puffs(ex.inflate, b.steps);
    const k = k0 + (1 - k0) * grow;
    const body = balloonBody(k);
    const u = parts.material.uniforms;
    u.uInflate.value = k;
    u.uThick.value = b.thickness * THREE.MathUtils.lerp(b.thickLow, 1, grow);
    u.uNight.value = b.night;
    u.uTwinkle.value = still ? 0 : 1;
    (u.uBody.value as THREE.Vector4).set(0, body.center, 0, body.radius);
    // Teintes de la formule enregistrée (rose sans pastille)
    const palette = balloonPalette(b);
    (u.uTransmit.value as THREE.Color).set(palette.transmit);
    (u.uDeep.value as THREE.Color).set(palette.deep);
    (u.uGlow.value as THREE.Color).set(palette.glow);
    (u.uRimTint.value as THREE.Color).set(palette.rim);
    (u.uNebulaA.value as THREE.Color).set(palette.nebulaA);
    (u.uNebulaB.value as THREE.Color).set(palette.nebulaB);
    u.uGlowSpot.value = b.glowSpot;
    u.uWindow.value = b.window;
    u.uMullion.value = b.mullion;
    u.uSheen.value = b.sheen;
    u.uSatin.value = b.satin;
    u.uRefract.value = b.refract;
    u.uBlur.value = b.blur;
    u.uPixelRatio.value = state.viewport.dpr;

    // Col refermé en nœud pendant le recul : tige pincée, lèvre en anneau au bout de la queue, puis le
    // renflement et sa bande ; ensuite la ficelle se déroule
    const turn = reduced ? 1 : ex.turn;
    const closeTo = Math.max(b.closeTo, b.closeFrom + 0.01);
    const close = reduced ? 1 : smoothstep(b.closeFrom, closeTo, turn);
    u.uClose.value = close;
    u.uTwist.value = b.twist;
    u.uKnot.value = reduced ? 1 : smoothstep(b.closeFrom + 0.55 * (closeTo - b.closeFrom), closeTo + 0.06, turn);
    const unroll = reduced ? 1 : smoothstep(closeTo + 0.04, Math.min(1, closeTo + 0.4), turn);

    // Aiguille : chute jusqu'au pôle, latex enfoncé, perçage ; déchirure du pôle au nœud
    const dimpleDepth = Math.max(b.dimpleDepth, 0);
    const dimple = tau < tContact || since > 0 ? 0 : dimpleDepth * (1 - Math.pow(1 - (tau - tContact) / Math.max(b.dimple, 0.01), 2));
    (u.uDimple.value as THREE.Vector3).set(dimple, 0.2, dimpleDepth > 0 ? (0.045 * dimple) / dimpleDepth : 0);
    const front = since > 0 ? TEAR_MAX * (1 - (1 - tearK) * (1 - tearK)) : 0;
    const cracks = since > 0 ? smoothstep(0, 0.2, tearK) * (1 - smoothstep(0.6, 1, tearK)) * 0.95 : 0;
    (u.uTear.value as THREE.Vector4).set(front, cracks, 3.7, since > 0 ? 1 : 0);
    // Reste autour du nœud : il se froisse et tombe avec la ficelle, un peu de travers
    const fall = since - tear * 0.85;
    const fallen = Math.max(0, fall);
    (u.uFall.value as THREE.Vector4).set(0.5 * b.gravity * fallen * fallen, smoothstep(0, 0.12, fall), 0.7 * fallen, 0);

    // Flottement (rendu au repos quand l'aiguille arrive : elle vise le pôle)
    if (!still) clock.current += Math.min(delta, 0.1);
    const time = still ? 0 : clock.current;
    const float = still ? 0 : b.float * (1 - smoothstep(0, tDrop + 0.3, tau));
    mesh.position.set(0, 0.035 * Math.sin(time * 0.9) * float, 0);
    mesh.rotation.set(0.02 * Math.sin(time * 0.5) * float, 0.18 * Math.sin(time * 0.21) * float, 0.04 * Math.sin(time * 0.63) * float);
    u.uClock.value = time;
    mesh.updateMatrixWorld();
    (u.uRot.value as THREE.Matrix3).setFromMatrix4(mesh.matrixWorld);

    // Ficelle
    const su = parts.stringMaterial.uniforms;
    cord.visible = unroll > 0.002;
    su.uShown.value = unroll;
    su.uClock.value = time;
    su.uSway.value = still ? 0 : b.sway;
    su.uPxH.value = state.size.height * state.viewport.dpr;
    (su.uColor.value as THREE.Color).set(palette.string);

    // Cadrage final : le ballon gonflé tient dans `frame` de la hauteur (et de la largeur en portrait)
    const W = state.size.width;
    const H = state.size.height;
    const aspect = W / Math.max(H, 1);
    const camera = parts.camera;
    const tan = Math.tan((camera.fov * DEG) / 2);
    const full = balloonBody(1);
    const frame = Math.min(Math.max(b.frame, 0.2), 0.98);
    const distance = Math.max((full.top - BALLOON_BOTTOM) / 2 / frame / tan, (1.12 / Math.min(frame + 0.12, 0.95)) / (tan * aspect));
    // Centre visé : celui du ballon courant (il reste au milieu en gonflant)
    const centerY = (body.top + BALLOON_BOTTOM) / 2;

    // Sortie à reculons : dans le col, sur l'axe, le regard dans le ballon (la galaxie dedans) ; recul le
    // long de l'axe (la lèvre passe autour), le col se referme ; puis tour jusqu'à la face
    const target = parts.target.set(0, centerY, 0);
    const start = Math.max(centerY - (BALLOON_NECK - 0.07), 0.1);
    const elevation = THREE.MathUtils.lerp(-89.3, 3, smoothstep(0.32, 0.95, turn)) * DEG;
    const azimuth = THREE.MathUtils.lerp(-38, 0, smoothstep(0.32, 1, turn)) * DEG;
    const back = Math.pow(smoothstep(0, 0.92, turn), 0.75);
    const dist = Math.exp(THREE.MathUtils.lerp(Math.log(start), Math.log(Math.max(distance, start)), back));
    // Secousse au perçage
    const shake = since > 0 && !still ? 0.014 * Math.exp(-since * 40) * Math.sin(since * 260) : 0;
    camera.position.set(Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth)).multiplyScalar(dist).add(target);
    target.y += shake;
    camera.up.copy(UP);
    camera.lookAt(target);
    camera.aspect = aspect;
    camera.near = Math.max(0.005, dist * 0.03);
    camera.far = dist + 20;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    (u.uViewM.value as THREE.Matrix4).copy(camera.matrixWorldInverse);
    (u.uProjM.value as THREE.Matrix4).copy(camera.projectionMatrix);
    (u.uCamPos.value as THREE.Vector3).copy(camera.position);
    (u.uCamLocal.value as THREE.Vector3).copy(mesh.worldToLocal(parts.eye.copy(camera.position)));

    // Ombre douce sur le fond, décalée en bas à droite (fenêtre en haut à gauche) ; tache de la lumière
    // passée au travers au milieu
    const toPx = (v: THREE.Vector3) => {
      v.project(camera);
      return [(v.x * 0.5 + 0.5) * W, (0.5 - v.y * 0.5) * H] as const;
    };
    const [cx, cy] = toPx(parts.probe.set(0, body.center, 0).applyMatrix4(mesh.matrixWorld));
    const rPx = ((body.radius * 0.97) / Math.max(camera.position.distanceTo(parts.center.set(0, body.center, 0)), 0.1) / tan) * (H / 2);
    const ox = 0.24 * rPx;
    const oy = 0.34 * rPx;
    (u.uShadowE.value as THREE.Vector4).set(cx + ox, cy + oy, rPx * 1.02, rPx * 1.12);
    (u.uShadowTint.value as THREE.Color).copy(parts.tint.set(palette.shadowTint).convertLinearToSRGB());
    (u.uCausticTint.value as THREE.Color).copy(parts.tint.set(palette.caustic).convertLinearToSRGB());
    (u.uShadowK.value as THREE.Vector2).set(b.shadow * smoothstep(0.55, 1, turn) * (1 - smoothstep(0, 0.5, tearK)), b.caustic);

    // Aiguille : pointe à l'origine, inclinée, tourne lentement sur elle-même
    const visibleTop = centerY + distance * tan + 0.05;
    const pole = full.top;
    let tipY = Number.POSITIVE_INFINITY;
    if (tau >= tDrop) {
      if (tau < tContact) {
        const s = (tau - tDrop) / Math.max(b.needleFall, 0.05);
        tipY = pole + (visibleTop - pole) * (1 - s * s);
      } else if (since <= 0) tipY = BALLOON_NECK + (pole - dimple - BALLOON_NECK) * (1 - (dimpleDepth > 0 ? (0.045 * dimple) / dimpleDepth : 0));
      else tipY = BALLOON_NECK + (pole - dimpleDepth - BALLOON_NECK) * (dimpleDepth > 0 ? 0.955 : 1) - 0.6 * since - 0.5 * b.gravity * since * since;
    }
    const bottom = centerY - distance * tan - NEEDLE.length;
    pin.visible = tau >= tDrop && tipY > bottom;
    if (pin.visible) {
      pin.position.set(0, tipY, 0);
      const tilt = (b.needleTilt + (since > 0 ? 14 * Math.min(since, 1.5) : 0)) * DEG;
      parts.euler.set(-6 * DEG, 0, -tilt);
      pin.quaternion.setFromEuler(parts.euler).multiply(parts.qa.setFromAxisAngle(parts.axisY, 1.3 * tau));
    }

    // Lambeaux
    const shu = parts.shredMaterial.uniforms;
    bits.visible = since > 0;
    shu.uTau.value = since;
    shu.uTearTime.value = tear;
    (shu.uSphere.value as THREE.Vector2).set(full.center, 1.04);
    shu.uSpeed.value = b.shredSpeed;
    shu.uGravity.value = b.gravity;
  }, -1);

  return (
    <>
      <mesh ref={shadow} material={parts.shadowMaterial} renderOrder={6.9} frustumCulled={false} visible={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <mesh ref={balloon} geometry={parts.geometry} material={parts.material} renderOrder={7} frustumCulled={false} visible={false}>
        <mesh ref={string} geometry={parts.stringGeometry} material={parts.stringMaterial} renderOrder={7} frustumCulled={false} visible={false} />
      </mesh>
      <mesh ref={shreds} geometry={shredGeometry} material={parts.shredMaterial} renderOrder={7} frustumCulled={false} visible={false} />
      <mesh ref={needle} geometry={parts.needleGeometry} material={parts.needleMaterial} renderOrder={7} frustumCulled={false} visible={false} />
      <mesh ref={flash} material={parts.flashMaterial} renderOrder={7.5} frustumCulled={false} visible={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
    </>
  );
}
