'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import {
  BALLOON_BOTTOM,
  BALLOON_KNOT_CENTER,
  BALLOON_NECK,
  NEEDLE,
  balloonBody,
  createBalloonGeometry,
  createNeedleGeometry,
  createStringGeometry,
} from '../balloon/geometry';
import { balloonPalette } from '../balloon/palette';
import { popDuration, popRuntime, popTime } from '../balloon/pop';
import { BALLOON_FS, BALLOON_VS, GHOST_FS, GHOST_VS, NEEDLE_FS, NEEDLE_VS, SHADOW_FS, STRING_FS, STRING_VS, TEAR_MAX } from '../balloon/shaders';
import { CAMERA } from '../config';
import { isPartVisible } from '../params';
import { BALLOON_WALK, exitShape, portalRuntime } from '../portal';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { backgroundUniforms, FULLSCREEN_VS } from './backgroundGlsl';

// Sortie de /bizarre (« on était dans le ballon », `exitShape` de `portal.ts`) : le ballon, de la teinte de la
// formule enregistrée (rose sans formule, `balloon/palette.ts`), d'abord vu de dedans sous le tunnel qui s'y
// fond (relais, sans éclair : même latex, même galaxie), puis de dehors sur le papier revenu. Il a sa propre
// caméra (matrices en uniforms, la caméra de la scène sert à la fiole), menée par la marche (`walk`,
// `BALLOON_WALK`) : dans le ballon, le regard vers le haut de la paroi (dans le tunnel, elle s'est déjà
// retournée), elle recule le long de l'axe, passe le col (la lèvre passe autour), en sort en regardant dans le
// ballon (la galaxie dedans), recule, le col se referme en nœud, puis elle tourne jusqu'au ballon entier, de
// face, pendant que la ficelle se déroule ; il gonfle ensuite par paliers au défilement, toujours tendu (le
// latex s'amincit), la galaxie reste dedans.
// Gonflé au maximum, une aiguille fine tombe d'en haut et le crève (`balloon/pop.ts` : temps réel, réversible) :
// latex à peine enfoncé, déchirure du pôle au nœud au ralenti, le latex se retracte en trois grands lambeaux
// froissés (les deux moitiés du haut projetées, le bas ramassé contre le nœud), la galaxie garde un instant la
// forme du ballon puis se dissipe ; l'aiguille, chassée par le souffle, culbute ; nœud et ficelle tombent.
// Ombre douce sur le fond. Tout le reste suit le défilement (réversible) ; flottement léger en plus, arrêté au
// gel et en mouvement réduit. Mouvement réduit : ni marche ni gonflement ni éclatement joué, le ballon gonflé
// et noué paraît en fondu sous le tunnel, et disparaît d'un coup au bout.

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
  const balloon = useRef<THREE.Mesh>(null);
  const string = useRef<THREE.Mesh>(null);
  const needle = useRef<THREE.Mesh>(null);
  const ghost = useRef<THREE.Mesh>(null);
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
      uKnotPos: { value: new THREE.Vector3(...BALLOON_KNOT_CENTER) },
      uWindow: { value: 1 },
      uMullion: { value: 0.03 },
      uPixelRatio: { value: 1 },
      uShadowE: { value: new THREE.Vector4(0, 0, 1, 1) },
      uShadowTint: { value: new THREE.Color(1, 1, 1) },
      uCausticTint: { value: new THREE.Color(1, 1, 1) },
      uShadowK: { value: new THREE.Vector2() },
      uDeep: { value: new THREE.Color() },
      uTransmit: { value: new THREE.Color() },
      uBody: { value: new THREE.Vector4(0, 0, 0, 1) },
      uCamLocal: { value: new THREE.Vector3() },
      uClock: { value: 0 },
      uNight: { value: 0 },
      uTwinkle: { value: 1 },
      uNebulaA: { value: new THREE.Color() },
      uNebulaB: { value: new THREE.Color() },
      uTear: { value: new THREE.Vector4() },
      uRag: { value: new THREE.Vector4() },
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
        uRimTint: { value: new THREE.Color() },
        uRot: { value: new THREE.Matrix3() },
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
    const ghostMaterial = new THREE.ShaderMaterial({
      vertexShader: GHOST_VS,
      fragmentShader: GHOST_FS,
      uniforms: { ...shared, uExpand: { value: 1 }, uGhost: { value: 0 } },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: false,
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
    return {
      geometry,
      stringGeometry: createStringGeometry(STRING_LENGTH),
      needleGeometry: createNeedleGeometry(),
      ghostGeometry: new THREE.SphereGeometry(1, 64, 40),
      camera,
      material,
      stringMaterial,
      needleMaterial,
      ghostMaterial,
      shadowMaterial,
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
  useEffect(
    () => () => {
      parts.geometry.dispose();
      parts.stringGeometry.dispose();
      parts.needleGeometry.dispose();
      parts.ghostGeometry.dispose();
      parts.material.dispose();
      parts.stringMaterial.dispose();
      parts.needleMaterial.dispose();
      parts.ghostMaterial.dispose();
      parts.shadowMaterial.dispose();
    },
    [parts],
  );

  useFrame((state, delta) => {
    const mesh = balloon.current;
    const cord = string.current;
    const pin = needle.current;
    const mist = ghost.current;
    const shade = shadow.current;
    if (!mesh || !cord || !pin || !mist || !shade) return;
    const { portal: p, balloon: b } = useBizarreTuning.getState();
    const bz = useBizarre.getState();
    const reduced = bz.reducedMotion;
    const still = bz.freeze || reduced;
    const ex = exitShape(portalRuntime.exit, p);
    const on = visiblePart && portalRuntime.exit > 0;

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

    // Dessiné dès le relais (vu de dedans, sous le tunnel qui s'y fond)
    const show = on && (ex.paper || ex.handoff > 0) && !gone;
    mesh.visible = show;
    shade.visible = show;
    pin.visible = false;
    mist.visible = false;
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

    // Col refermé en nœud pendant le recul (d'après une photo) : le bas du ballon s'effile en plis, le col
    // s'incline vers l'objectif et se tord, son bout devient l'entonnoir, la lèvre le grand anneau ; le
    // tonneau enroulé sort ; ensuite la ficelle se déroule
    const walk = reduced ? 1 : ex.walk;
    const closeTo = Math.max(b.closeTo, b.closeFrom + 0.01);
    const close = reduced ? 1 : smoothstep(b.closeFrom, closeTo, walk);
    u.uClose.value = close;
    u.uTwist.value = b.twist;
    u.uKnot.value = reduced ? 1 : smoothstep(b.closeFrom + 0.55 * (closeTo - b.closeFrom), closeTo + 0.06, walk);
    const unroll = reduced ? 1 : smoothstep(closeTo + 0.04, Math.min(1, closeTo + 0.4), walk);

    // Aiguille : chute jusqu'au pôle, latex à peine enfoncé, perçage ; déchirure du pôle au nœud, le latex
    // libéré se retracte en lambeaux
    const dimpleDepth = Math.max(b.dimpleDepth, 0);
    const dimple = tau < tContact || since > 0 ? 0 : dimpleDepth * (1 - Math.pow(1 - (tau - tContact) / Math.max(b.dimple, 0.01), 2));
    (u.uDimple.value as THREE.Vector3).set(dimple, 0.13, dimpleDepth > 0 ? (0.03 * dimple) / dimpleDepth : 0);
    const front = since > 0 ? TEAR_MAX * (1 - (1 - tearK) * (1 - tearK)) : 0;
    (u.uTear.value as THREE.Vector4).set(front, 0, 3.7, since > 0 ? 1 : 0);
    (u.uRag.value as THREE.Vector4).set(Math.max(since, 0), tear, b.ragSpeed, b.gravity);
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

    // Marche à reculons : dans le ballon, sur l'axe, le regard vers le haut de la paroi (la galaxie
    // dedans) ; recul le long de l'axe, parti lancé comme dans le tunnel (le col, puis la lèvre passent
    // autour), le col se referme ; puis tour jusqu'à la face
    const target = parts.target.set(0, centerY, 0);
    const start = BALLOON_WALK.start;
    const reach = Math.min(walk / BALLOON_WALK.reach, 1);
    const back = 1 - Math.pow(1 - reach, BALLOON_WALK.ease);
    const elevation = THREE.MathUtils.lerp(-89.3, 3, smoothstep(0.4, 0.95, walk)) * DEG;
    const azimuth = THREE.MathUtils.lerp(-38, 0, smoothstep(0.4, 1, walk)) * DEG;
    const dist = Math.exp(THREE.MathUtils.lerp(Math.log(start), Math.log(Math.max(distance, start)), back));
    // Secousse au perçage
    const shake = since > 0 && !still ? 0.014 * Math.exp(-since * 40) * Math.sin(since * 260) : 0;
    camera.position.set(Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth)).multiplyScalar(dist).add(target);
    target.y += shake;
    camera.up.copy(UP);
    camera.lookAt(target);
    camera.aspect = aspect;
    camera.near = Math.max(0.004, dist * 0.03);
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
    (u.uShadowK.value as THREE.Vector2).set(b.shadow * smoothstep(0.62, 1, walk) * (1 - smoothstep(0, 0.5, tearK)), b.caustic);

    // Aiguille fine (« lourde » avant, 2026-12-25) : elle tombe vite, en vacillant un peu, pique le pôle ;
    // au perçage, le souffle du latex qui se retracte la rejette vers le haut et de côté, elle culbute et
    // retombe lentement, légère (ralenti compris)
    const visibleTop = centerY + distance * tan + 0.05;
    const pole = full.top;
    const pierceY = BALLOON_NECK + (pole - dimpleDepth - BALLOON_NECK) * (1 - (dimpleDepth > 0 ? 0.03 : 0));
    let tipX = 0;
    let tipY = Number.POSITIVE_INFINITY;
    let roll = 0;
    if (tau >= tDrop) {
      if (tau < tContact) {
        const s = (tau - tDrop) / Math.max(b.needleFall, 0.05);
        tipY = pole + (visibleTop - pole) * (1 - s * s);
        roll = 2.5 * DEG * Math.sin(s * 9);
      } else if (since <= 0) tipY = BALLOON_NECK + (pole - dimple - BALLOON_NECK) * (1 - (dimpleDepth > 0 ? (0.03 * dimple) / dimpleDepth : 0));
      else {
        const drag = 3;
        const e = 1 - Math.exp(-drag * since);
        tipY = pierceY + (1.6 * e) / drag - 0.35 * b.gravity * (since / drag - e / (drag * drag));
        tipX = (0.45 * e) / drag;
        roll = -Math.PI * 0.9 * (1 - Math.exp(-1.4 * since)) - 0.8 * since;
      }
    }
    const bottom = centerY - distance * tan - NEEDLE.length;
    pin.visible = tau >= tDrop && tipY > bottom;
    if (pin.visible) {
      pin.position.set(tipX, tipY, 0);
      parts.euler.set(-6 * DEG, 0, -b.needleTilt * DEG + roll);
      pin.quaternion.setFromEuler(parts.euler).multiply(parts.qa.setFromAxisAngle(parts.axisY, 2.4 * tau));
    }

    // Fantôme de la galaxie : là où le latex s'est retiré, l'espace garde un instant la forme du ballon,
    // puis s'étend et se dissipe
    const gu = parts.ghostMaterial.uniforms;
    const ghostLeft = since > 0 ? 1 - smoothstep(0.05, 0.2, since) : 0;
    mist.visible = ghostLeft > 0.001 && b.night > 0;
    gu.uGhost.value = ghostLeft;
    gu.uExpand.value = 1 + 0.4 * smoothstep(0, 0.2, Math.max(since, 0));
  }, -1);

  return (
    <>
      <mesh ref={shadow} material={parts.shadowMaterial} renderOrder={6.9} frustumCulled={false} visible={false}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <mesh ref={balloon} geometry={parts.geometry} material={parts.material} renderOrder={7} frustumCulled={false} visible={false}>
        <mesh ref={string} geometry={parts.stringGeometry} material={parts.stringMaterial} renderOrder={7} frustumCulled={false} visible={false} />
        <mesh ref={ghost} geometry={parts.ghostGeometry} material={parts.ghostMaterial} renderOrder={7.2} frustumCulled={false} visible={false} />
      </mesh>
      <mesh ref={needle} geometry={parts.needleGeometry} material={parts.needleMaterial} renderOrder={7} frustumCulled={false} visible={false} />
    </>
  );
}
