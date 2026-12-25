'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useCursor } from '@/store/useCursor';
import { popRuntime, popTime, punctureTime } from '../balloon/pop';
import { TEAR_MAX } from '../balloon/shaders';
import { balloonView } from '../balloon/view';
import { CARD_THICKNESS, drawAtlases, FLOAT_MAX, type CardAtlases } from '../cards/deck';
import { createCardGeometry, createCardInstances, createShadowGeometry } from '../cards/geometry';
import { CardRig, type CardPose } from '../cards/motion';
import { CARD_FS, CARD_SHADOW_FS, CARD_SHADOW_VS, CARD_VS, LETTERS } from '../cards/shaders';
import { BZ_QUALITY, WORD } from '../config';
import { Job, runIdle } from '../jobs';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';

// Cartes du contact (2026-12-25, demandé : « quand le ballon éclate voir des cartes de jeu (trèfle, cœur…)
// qui volent et ensuite qui viennent se déposer sur l'écran avec le mot CONTACT, tandis que d'autres
// continuent à flotter et se balader derrière ; réalisme pur ») : le ballon en était plein. Au perçage, la
// déchirure les libère une à une, l'éclatement les projette au ralenti (même temps de scène que les lambeaux,
// `balloon/pop.ts` : réversible au défilement), puis les sept cartes du mot sont attrapées et posées sur
// l'écran, les autres flottent derrière (et quelques-unes tout près de l'objectif). Même caméra que le ballon
// (`balloon/view.ts`) : les lambeaux les cachent. Mise au point qui passe du ballon au mot (flou par carte,
// cartes triées du plus loin au plus près). Ombres sur le papier (quads projetés vers la lumière, avant les
// cartes) et des cartes du mot les unes sur les autres (shader). Posées : survol (soulevée, penchée sous le
// pointeur, curseur « Retourner »), clic ou tap : un tour sur elle-même. Faces dessinées sur le temps libre
// dès l'arrivée (`cards/deck.ts`, `jobs.ts`), envoyées au GPU d'avance. Gel, mouvement réduit : état final,
// immobile (ni dérive ni survol).

const CLICK_SLOP = 8;
const CLICK_TIME = 500;
const INTERACTIVE = 'a[href], button, input, select, textarea, label, [data-ui], [data-bz-ui]';
/** Lumière des ombres (repère de la vue) : en haut à gauche, presque de face. */
const SHADOW_LIGHT = new THREE.Vector3(-0.32, 0.5, 1).normalize();
/** Fenêtre du studio (repère de la vue, `KEY` des shaders du ballon). */
const KEY_DIR = new THREE.Vector3(-0.5534, 0.654, 0.5031);

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Atlas d'attente (1 × 1, papier) tant que les faces ne sont pas dessinées. */
function placeholder() {
  const t = new THREE.DataTexture(new Uint8Array([247, 246, 241, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

export function Cards() {
  const visiblePart = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const quality = useBizarre((s) => s.quality);
  const gl = useThree((s) => s.gl);
  const cards = useRef<THREE.Mesh>(null);
  const shadows = useRef<THREE.Mesh>(null);
  const clock = useRef(0);
  const atlasScale = useRef(BZ_QUALITY[useBizarre.getState().quality].cardAtlas);
  const floating = Math.min(BZ_QUALITY[quality].cards, FLOAT_MAX);
  const front = BZ_QUALITY[quality].cardsFront;

  // Matériaux (partagés quelle que soit la qualité)
  const materials = useMemo(() => {
    const letterInv = Array.from({ length: LETTERS }, () => new THREE.Matrix4());
    const common = {
      ...balloonView.uniforms,
      uSize: { value: new THREE.Vector3(0.5, 0.78, 0.003) },
      uShadowL: { value: new THREE.Vector3() },
    };
    const card = new THREE.ShaderMaterial({
      vertexShader: CARD_VS,
      fragmentShader: CARD_FS,
      uniforms: {
        ...common,
        uPxScale: { value: 1000 },
        uWindow: { value: 1 },
        uMullion: { value: 0.03 },
        uHi: { value: placeholder() as THREE.Texture },
        uLo: { value: placeholder() as THREE.Texture },
        uHiSize: { value: new THREE.Vector2(1, 1) },
        uLoSize: { value: new THREE.Vector2(1, 1) },
        uPaper: { value: new THREE.Color('#f7f6f1') },
        uInk: { value: new THREE.Color() },
        uGloss: { value: 1 },
        uLinen: { value: 1 },
        uOcclude: { value: 1 },
        uKeyPos: { value: new THREE.Vector4() },
        uLetterInv: { value: letterInv },
        uLetterOn: { value: new Array<number>(LETTERS).fill(0) },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: true,
    });
    const shadow = new THREE.ShaderMaterial({
      vertexShader: CARD_SHADOW_VS,
      fragmentShader: CARD_SHADOW_FS,
      uniforms: {
        ...common,
        uPaperPlane: { value: new THREE.Vector4() },
        uShadow: { value: 0.3 },
        uShadowTint: { value: new THREE.Color() },
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
    });
    return { card, shadow, letterInv };
  }, []);

  // Cartes : chorégraphie et attributs par instance (refaits si la qualité change le nombre)
  const parts = useMemo(() => {
    const rig = new CardRig(floating, front);
    const inst = createCardInstances(rig.count);
    return {
      rig,
      inst,
      geometry: createCardGeometry(inst),
      shadowGeometry: createShadowGeometry(inst),
      poses: Array.from({ length: rig.count }, (): CardPose => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), bendX: 0, bendY: 0, landed: 0, shown: false })),
      order: Array.from({ length: rig.count }, (_, i) => i),
      depth: new Float32Array(rig.count),
      blur: new Float32Array(rig.count),
    };
  }, [floating, front]);

  // Survol, tour au clic (cartes du mot posées) ; pointeur lu sur `window`
  const ui = useRef({
    x: -1e5,
    y: -1e5,
    blocked: false,
    touch: false,
    press: null as { x: number; y: number; t: number; id: number } | null,
    hover: -1,
    lift: new Float32Array(LETTERS),
    liftV: new Float32Array(LETTERS),
    tiltX: new Float32Array(LETTERS),
    tiltY: new Float32Array(LETTERS),
    flip: new Float32Array(LETTERS).fill(-1),
    quads: Array.from({ length: LETTERS }, () => [0, 0, 0, 0, 0, 0, 0, 0]),
    landed: new Float32Array(LETTERS),
    local: Array.from({ length: LETTERS }, () => [0, 0]),
    tmp: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    m: new THREE.Matrix4(),
    one: new THREE.Vector3(1, 1, 1),
    axisX: new THREE.Vector3(1, 0, 0),
    axisY: new THREE.Vector3(0, 1, 0),
    shown: false,
  });

  useEffect(
    () => () => {
      parts.geometry.dispose();
      parts.shadowGeometry.dispose();
    },
    [parts],
  );
  useEffect(
    () => () => {
      materials.card.dispose();
      materials.shadow.dispose();
      (materials.card.uniforms.uHi.value as THREE.Texture).dispose();
      (materials.card.uniforms.uLo.value as THREE.Texture).dispose();
    },
    [materials],
  );

  // Faces dessinées sur le temps libre une fois la police du mot chargée, puis envoyées au GPU ; si
  // l'éclatement arrive avant, le reste se dessine d'un trait (`atlas.current.finish`)
  const atlas = useRef<{ finish: () => void } | null>(null);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let alive = true;
    let installed = false;
    const job = new Job<CardAtlases>(drawAtlases(atlasScale.current, WORD.family, FLOAT_MAX));
    const install = () => {
      if (installed || !job.done || !job.result) return;
      installed = true;
      const u = materials.card.uniforms;
      const make = (canvas: HTMLCanvasElement) => {
        const t = new THREE.CanvasTexture(canvas);
        t.colorSpace = THREE.SRGBColorSpace;
        t.flipY = false;
        t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true;
        gl.initTexture(t);
        return t;
      };
      (u.uHi.value as THREE.Texture).dispose();
      (u.uLo.value as THREE.Texture).dispose();
      u.uHi.value = make(job.result.hi);
      u.uLo.value = make(job.result.lo);
      (u.uHiSize.value as THREE.Vector2).set(job.result.hi.width, job.result.hi.height);
      (u.uLoSize.value as THREE.Vector2).set(job.result.lo.width, job.result.lo.height);
    };
    atlas.current = {
      finish: () => {
        if (installed || !alive) return;
        stop?.();
        job.finish();
        install();
      },
    };
    void document.fonts
      .load(`${WORD.weight} 100px ${WORD.family}`, 'CONTACTB')
      .catch(() => [])
      .then(() => {
        if (!alive || installed) return;
        stop = runIdle(() => {
          job.step();
          if (!job.done) return true;
          install();
          return false;
        });
      });
    return () => {
      alive = false;
      atlas.current = null;
      stop?.();
    };
  }, [gl, materials]);

  useEffect(() => {
    const s = ui.current;
    const read = (event: PointerEvent) => {
      s.x = event.clientX;
      s.y = event.clientY;
      s.touch = event.pointerType !== 'mouse';
      s.blocked = event.target instanceof Element && event.target.closest(INTERACTIVE) !== null;
    };
    const onMove = (event: PointerEvent) => read(event);
    const onDown = (event: PointerEvent) => {
      read(event);
      if (event.button === 0) s.press = { x: s.x, y: s.y, t: event.timeStamp, id: event.pointerId };
    };
    const onUp = (event: PointerEvent) => {
      read(event);
      const press = s.press;
      s.press = null;
      if (!press || press.id !== event.pointerId) return;
      if (Math.hypot(s.x - press.x, s.y - press.y) > CLICK_SLOP || event.timeStamp - press.t > CLICK_TIME) return;
      const hit = hitCard(s.quads, s.landed, s.x, s.y);
      if (hit >= 0 && s.flip[hit] < 0 && s.shown) s.flip[hit] = 0;
    };
    const onLeave = () => {
      s.x = -1e5;
      s.y = -1e5;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      if (useCursor.getState().target === 'card') useCursor.getState().setTarget(null);
    };
  }, []);

  useFrame((state, delta) => {
    const mesh = cards.current;
    const shade = shadows.current;
    if (!mesh || !shade) return;
    const { balloon: b, cards: c } = useBizarreTuning.getState();
    const bz = useBizarre.getState();
    const still = bz.freeze || bz.reducedMotion;
    const s = ui.current;
    const since = popTime(popRuntime.t, b) - punctureTime(b);
    let ready = (materials.card.uniforms.uHi.value as THREE.Texture).image instanceof HTMLCanvasElement;
    if (!ready && visiblePart && balloonView.live && since > 0) {
      atlas.current?.finish();
      ready = (materials.card.uniforms.uHi.value as THREE.Texture).image instanceof HTMLCanvasElement;
    }
    const show = visiblePart && balloonView.live && since > 0 && ready;
    mesh.visible = show;
    shade.visible = show;
    s.shown = show;
    if (!show) {
      s.landed.fill(0);
      s.flip.fill(-1);
      s.lift.fill(0);
      s.liftV.fill(0);
      if (s.hover >= 0 && useCursor.getState().target === 'card') useCursor.getState().setTarget(null);
      s.hover = -1;
      return;
    }
    const dt = Math.min(delta, 0.1);
    if (!still) clock.current += dt;
    const tf = still ? 0 : clock.current;

    const { rig, inst, poses, order, depth, blur } = parts;
    const camera = balloonView.camera;
    rig.frame(camera, balloonView.distance, s.tmp.set(0, balloonView.center, 0), balloonView.radius, c, Math.max(b.tear, 0.01), TEAR_MAX);
    const W = state.size.width;
    const H = state.size.height;
    const dpr = state.viewport.dpr;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const pxScale = H / 2 / tan;
    // Mise au point : du ballon au plan du mot, pendant que les lettres arrivent
    const rack = smoothstep(c.letterAt - 0.1, c.letterAt + 6 * c.letterGap + c.flight * 0.85, since);
    const focus = THREE.MathUtils.lerp(balloonView.distance, rig.plane, rack);
    const w = rig.width;

    for (let i = 0; i < rig.count; i++) {
      const pose = poses[i];
      rig.pose(i, since, tf, c, pose);
      const L = rig.seeds[i].letter;
      if (L >= 0) {
        s.landed[L] = pose.landed;
        // Survol et tour (posée seulement)
        const toward = rig.forward;
        if (!still && s.lift[L] > 1e-4) {
          pose.pos.addScaledVector(toward, -c.hoverLift * w * s.lift[L]);
          s.q.setFromAxisAngle(s.axisX, THREE.MathUtils.degToRad(-c.hoverTilt) * s.tiltY[L] * s.lift[L]);
          pose.quat.multiply(s.q);
          s.q.setFromAxisAngle(s.axisY, THREE.MathUtils.degToRad(c.hoverTilt) * s.tiltX[L] * s.lift[L]);
          pose.quat.multiply(s.q);
        }
        if (s.flip[L] >= 0) {
          const k = Math.min(1, s.flip[L] / Math.max(c.flipTime, 0.2));
          const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
          pose.pos.addScaledVector(toward, -0.35 * w * Math.sin(Math.PI * k));
          pose.quat.multiply(s.q.setFromAxisAngle(s.axisY, 2 * Math.PI * e));
          pose.bendX += (0.25 / w) * Math.sin(Math.PI * k) * Math.sin(2 * Math.PI * e);
          s.flip[L] = k >= 1 ? -1 : s.flip[L] + dt;
        }
      }
      depth[i] = rig.depth(pose.pos);
      const coc = 0.5 * c.aperture * Math.abs(1 / focus - 1 / Math.max(depth[i], 0.05)) * pxScale;
      blur[i] = Math.min(coc, c.maxBlur) * dpr;
    }

    // Quads des cartes du mot à l'écran (survol) ; carte survolée : la plus proche sous le pointeur
    for (let L = 0; L < LETTERS; L++) {
      const quad = s.quads[L];
      for (let k = 0; k < 4; k++) {
        const sx = k === 0 || k === 3 ? -0.5 : 0.5;
        const sy = k < 2 ? -0.5 : 0.5;
        s.tmp.set(sx * w, sy * rig.height, 0).applyQuaternion(rig.slot(L).quat).add(rig.slot(L).pos).project(camera);
        quad[2 * k] = (s.tmp.x * 0.5 + 0.5) * W;
        quad[2 * k + 1] = (0.5 - s.tmp.y * 0.5) * H;
      }
    }
    const hover = still || s.blocked || (s.touch && !s.press) ? -1 : hitCard(s.quads, s.landed, s.x, s.y);
    if (hover !== s.hover) {
      const cursor = useCursor.getState();
      if (hover >= 0 && cursor.target !== 'card') cursor.setTarget('card');
      else if (hover < 0 && cursor.target === 'card') cursor.setTarget(null);
      s.hover = hover;
    }
    // Ressorts du survol (soulèvement amorti, penchée vers le point survolé)
    for (let L = 0; L < LETTERS; L++) {
      const target = L === hover ? 1 : 0;
      const k = 170;
      const damp = 2 * Math.sqrt(k) * 0.72;
      s.liftV[L] += (k * (target - s.lift[L]) - damp * s.liftV[L]) * dt;
      s.lift[L] += s.liftV[L] * dt;
      if (L === hover) {
        localPoint(s.quads[L], s.x, s.y, s.local[L]);
        s.tiltX[L] += (s.local[L][0] - s.tiltX[L]) * Math.min(1, dt * 12);
        s.tiltY[L] += (s.local[L][1] - s.tiltY[L]) * Math.min(1, dt * 12);
      }
    }

    // Tri du plus loin au plus près (transparence, flou)
    order.sort((a, z) => depth[z] - depth[a]);
    const pos = inst.pos.array as Float32Array;
    const quat = inst.quat.array as Float32Array;
    const bend = inst.bend.array as Float32Array;
    const data = inst.data.array as Float32Array;
    for (let n = 0; n < order.length; n++) {
      const i = order[n];
      const pose = poses[i];
      const seed = rig.seeds[i];
      pos[3 * n] = pose.pos.x;
      pos[3 * n + 1] = pose.pos.y;
      pos[3 * n + 2] = pose.pos.z;
      quat[4 * n] = pose.quat.x;
      quat[4 * n + 1] = pose.quat.y;
      quat[4 * n + 2] = pose.quat.z;
      quat[4 * n + 3] = pose.quat.w;
      bend[2 * n] = pose.bendX;
      bend[2 * n + 1] = pose.bendY;
      data[4 * n] = seed.cell;
      data[4 * n + 1] = blur[i];
      data[4 * n + 2] = pose.shown ? 1 : 0;
      data[4 * n + 3] = seed.letter;
      if (seed.letter >= 0) {
        materials.letterInv[seed.letter].compose(pose.pos, pose.quat, s.one).invert();
      }
    }
    inst.pos.needsUpdate = true;
    inst.quat.needsUpdate = true;
    inst.bend.needsUpdate = true;
    inst.data.needsUpdate = true;

    const u = materials.card.uniforms;
    (u.uSize.value as THREE.Vector3).set(w, rig.height, CARD_THICKNESS * w);
    u.uPxScale.value = pxScale * dpr;
    u.uGloss.value = c.gloss;
    u.uLinen.value = c.linen;
    u.uOcclude.value = c.occlude;
    // Fenêtre (source proche, repère de la vue) : dans la direction KEY du studio, à 2,2 × la distance du mot
    (u.uKeyPos.value as THREE.Vector4).set(KEY_DIR.x * 2.2 * rig.plane, KEY_DIR.y * 2.2 * rig.plane, KEY_DIR.z * 2.2 * rig.plane - rig.plane, 2.2 * rig.plane);
    (u.uLetterOn.value as number[]).fill(1);
    (u.uInk.value as THREE.Color).set(balloonView.ink);
    (u.uShadowL.value as THREE.Vector3).copy(SHADOW_LIGHT).applyQuaternion(rig.cameraQuat);
    const su = materials.shadow.uniforms;
    (su.uPaperPlane.value as THREE.Vector4).set(rig.forward.x, rig.forward.y, rig.forward.z, rig.plane + c.paperGap * w);
    su.uShadow.value = c.shadow;
    (su.uShadowTint.value as THREE.Color).set(c.shadowTint).convertLinearToSRGB();
  }, -0.9);

  return (
    <>
      <mesh ref={shadows} geometry={parts.shadowGeometry} material={materials.shadow} renderOrder={6.95} frustumCulled={false} visible={false} />
      <mesh ref={cards} geometry={parts.geometry} material={materials.card} renderOrder={7.1} frustumCulled={false} visible={false} />
    </>
  );
}

/** Carte du mot sous le point (px), la plus proche d'abord (rang le plus haut) ; posées seulement. */
function hitCard(quads: number[][], landed: Float32Array, x: number, y: number) {
  for (let L = quads.length - 1; L >= 0; L--) {
    if (landed[L] < 0.6) continue;
    const q = quads[L];
    let inside = true;
    let sign = 0;
    for (let k = 0; k < 4 && inside; k++) {
      const ax = q[2 * k];
      const ay = q[2 * k + 1];
      const bx = q[(2 * k + 2) % 8];
      const by = q[(2 * k + 3) % 8];
      const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (cross !== 0) {
        if (sign === 0) sign = Math.sign(cross);
        else if (Math.sign(cross) !== sign) inside = false;
      }
    }
    if (inside) return L;
  }
  return -1;
}

/** Point (px) dans le repère d'une carte à l'écran : -1 → 1 de gauche à droite, de bas en haut. */
function localPoint(q: number[], x: number, y: number, out: number[]) {
  // Coins : 0 bas gauche, 1 bas droite, 2 haut droite, 3 haut gauche
  const cx = (q[0] + q[2] + q[4] + q[6]) / 4;
  const cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  const ux = (q[2] + q[4] - q[0] - q[6]) / 2;
  const uy = (q[3] + q[5] - q[1] - q[7]) / 2;
  const vx = (q[4] + q[6] - q[0] - q[2]) / 2;
  const vy = (q[5] + q[7] - q[1] - q[3]) / 2;
  const dx = x - cx;
  const dy = y - cy;
  out[0] = Math.max(-1, Math.min(1, (2 * (dx * ux + dy * uy)) / Math.max(ux * ux + uy * uy, 1)));
  out[1] = Math.max(-1, Math.min(1, (2 * (dx * vx + dy * vy)) / Math.max(vx * vx + vy * vy, 1)));
}
