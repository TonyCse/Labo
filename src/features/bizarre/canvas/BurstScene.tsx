'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { burstRuntime, burstShape } from '../burst';
import { colorRuntime } from '../colors';
import { FINAL_WORD, WORD, type QualityTier } from '../config';
import { flaskRuntime } from '../flask/flaskRuntime';
import { heroLayout } from '../layout';
import { isPartVisible } from '../params';
import { measureScroll, scrollRuntime } from '../scroll';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { backgroundUniforms } from './backgroundGlsl';
import { LIQUID_FS, LIQUID_VS, MAX_DROPS, SHARD_FS, SHARD_VS } from './burstShaders';
import { dropAt, seedDrops, seedShards, shardStart, type BurstFrame, type DropPose } from './burstSim';
import { blurField, maskToSdf } from './sdf';
import { srgb } from './srgb';
import { drawWordMask, type WordMask } from './wordTexture';

// Éclatement de la fiole (fin de /bizarre) : éclats de verre (triangles instanciés, trajectoires calculées
// dans le vertex shader) et liquide répandu (calque plein écran : gouttes, flaque à la place de l'ombre
// de la fiole, puis mot géant qui se remplit depuis la flaque). Tout dépend du temps de l'éclatement
// (`burstRuntime.t`) : rejoué à rebours quand on remonte. Calques montés dès le chargement (cachés) :
// leurs shaders sont compilés avec le reste de la scène.

const QUALITY_SHARE: Record<QualityTier, number> = { high: 1, medium: 0.75, low: 0.5 };
const MAX_SHARDS = 64;
/** Sol de la fiole (où est son ombre) : ligne de base du mot liquide, en rayons sous le centre du ballon. */
const FLOOR = 1.04;
/** Largeur du mot de la maquette (px) : échelle des réglages en px de maquette. */
const REF_WORD = WORD.box.right - WORD.box.left;
/** Masque du mot : au plus tant de texels de large (la SDF interpolée reste nette). */
const MASK_TEXELS = 1100;
/** Arête des éclats (gris bleuté, comme l'anneau du verre). */
const SHARD_EDGE = new THREE.Vector3(0.36, 0.4, 0.47);

const DROPS = seedDrops(MAX_DROPS);
const SHARDS = seedShards(MAX_SHARDS);

function lerp(a: number, b: number, k: number) {
  return a + (b - a) * k;
}

/** SDF vide (1 texel très loin) en attendant la police. */
function emptySdf() {
  const texture = new THREE.DataTexture(new Uint16Array([0x7bff]), 1, 1, THREE.RedFormat, THREE.HalfFloatType);
  texture.needsUpdate = true;
  return texture;
}

export function BurstScene() {
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const visible = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const flaskSize = useBizarreTuning((s) => s.flask.size);
  const liquidMesh = useRef<THREE.Mesh>(null);
  const shardMesh = useRef<THREE.Mesh>(null);
  const word = useRef<WordMask | null>(null);
  const shardKey = useRef('');
  const [fontReady, setFontReady] = useState(false);

  const { liquid, shards, shardGeometry, placeholder } = useMemo(() => {
    const placeholder = emptySdf();
    const liquid = new THREE.ShaderMaterial({
      vertexShader: LIQUID_VS,
      fragmentShader: LIQUID_FS,
      uniforms: {
        ...backgroundUniforms,
        uSdf: { value: placeholder as THREE.Texture },
        uSdfSize: { value: new THREE.Vector2(1, 1) },
        uSdfRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uSee: { value: 0 },
        uDropA: { value: Array.from({ length: MAX_DROPS }, () => new THREE.Vector4()) },
        uDropB: { value: Array.from({ length: MAX_DROPS }, () => new THREE.Vector4()) },
        uDropCount: { value: 0 },
        uCore: { value: new THREE.Vector4() },
        uPuddle: { value: new THREE.Vector4(0, 0, 0, -1e4) },
        uFill: { value: new THREE.Vector4() },
        uWordBox: { value: new THREE.Vector4(0, 0, 1, 1) },
        uLag: { value: 0 },
        uWobble: { value: 0 },
        uBlend: { value: 10 },
        uMeniscus: { value: 10 },
        uClock: { value: 0 },
        uRing: { value: new THREE.Vector4() },
        uRingWidth: { value: 1 },
        uShadow: { value: 0 },
        uShadowOffset: { value: new THREE.Vector2() },
        uShadowBlur: { value: 1 },
        uGloss: { value: 1 },
        uOpacity: { value: 1 },
        uDark: { value: new THREE.Vector3() },
        uMid: { value: new THREE.Vector3() },
        uLight: { value: new THREE.Vector3() },
        uAccent: { value: new THREE.Vector3() },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthTest: false,
      depthWrite: false,
    });
    const shards = new THREE.ShaderMaterial({
      vertexShader: SHARD_VS,
      fragmentShader: SHARD_FS,
      uniforms: {
        uView: { value: new THREE.Vector2(1, 1) },
        uTime: { value: 0 },
        uGravity: { value: 1 },
        uTint: { value: new THREE.Vector3() },
        uEdge: { value: SHARD_EDGE },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shardGeometry = new THREE.InstancedBufferGeometry();
    shardGeometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
    shardGeometry.setAttribute('aCorner', new THREE.Float32BufferAttribute([0, 1, 2], 1));
    for (const name of ['aStart', 'aSpin', 'aLand']) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHARDS * 4), 4);
      attribute.setUsage(THREE.DynamicDrawUsage);
      shardGeometry.setAttribute(name, attribute);
    }
    shardGeometry.instanceCount = 0;
    return { liquid, shards, shardGeometry, placeholder };
  }, []);
  useEffect(
    () => () => {
      liquid.dispose();
      shards.dispose();
      shardGeometry.dispose();
      placeholder.dispose();
    },
    [liquid, shards, shardGeometry, placeholder],
  );

  useEffect(() => {
    let alive = true;
    document.fonts
      .load(`${WORD.weight} 100px ${WORD.family}`, FINAL_WORD.text)
      .catch(() => [])
      .then(() => {
        if (alive) setFontReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Mot liquide : masque aux lettres du manifeste, aussi large que BIZARRE, posé sur le sol de la fiole,
  // puis champ de distance (px) envoyé au GPU tout de suite (pas à l'éclatement)
  useEffect(() => {
    if (!fontReady) return;
    measureScroll();
    const layout = heroLayout(size.width, scrollRuntime.compose || size.height);
    const radius = layout.flask.radius * flaskSize;
    const scale = layout.wordWidth / REF_WORD;
    const pad = Math.ceil(64 * Math.max(scale, 0.35));
    const mask = drawWordMask(document.createElement('canvas'), FINAL_WORD.text, layout, layout.wordWidth, layout.flask.y + FLOOR * radius, pad, MASK_TEXELS);
    const sdf = maskToSdf(mask.alpha, mask.width, mask.height);
    blurField(sdf, mask.width, mask.height, 1.6);
    const data = new Uint16Array(sdf.length);
    for (let i = 0; i < sdf.length; i++) data[i] = THREE.DataUtils.toHalfFloat(Math.min(pad, Math.max(-pad, sdf[i] / mask.res)));
    const texture = new THREE.DataTexture(data, mask.width, mask.height, THREE.RedFormat, THREE.HalfFloatType);
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    gl.initTexture(texture);
    liquid.uniforms.uSdf.value = texture;
    (liquid.uniforms.uSdfSize.value as THREE.Vector2).set(mask.width, mask.height);
    word.current = mask;
    return () => {
      liquid.uniforms.uSdf.value = placeholder;
      (liquid.uniforms.uSdfSize.value as THREE.Vector2).set(1, 1);
      word.current = null;
      texture.dispose();
    };
  }, [fontReady, size, flaskSize, liquid, placeholder, gl]);

  const pose = useRef<DropPose>({ ax: 0, ay: 0, bx: 0, by: 0, r: 0, taper: 0 });

  useFrame(({ size: view }) => {
    const lm = liquidMesh.current;
    const sm = shardMesh.current;
    if (!lm || !sm) return;
    const b = useBizarreTuning.getState().burst;
    const t = burstRuntime.t;
    const mask = word.current;
    const R = flaskRuntime.radius;
    const show = visible && flaskRuntime.present && t > 0 && !!mask && R > 0;
    lm.visible = show;
    // Le dernier éclat s'est effacé à 2,3 s
    sm.visible = show && t < 2.4;
    if (!show || !mask) return;

    const share = QUALITY_SHARE[useBizarre.getState().quality];
    const frame: BurstFrame = {
      cx: flaskRuntime.restX,
      cy: flaskRuntime.restY,
      radius: R,
      lipX: flaskRuntime.lipX,
      lipY: flaskRuntime.lipY,
      floor: mask.baseline,
      gravity: b.gravity,
      speed: b.dropSpeed,
      size: b.dropSize,
      wordX: mask.centerX,
      wordHalf: mask.halfWidth,
    };
    const shape = burstShape(t, b.duration);
    const sw = (mask.halfWidth * 2) / REF_WORD;

    // Éclats : départs recalculés quand la mise en page ou les réglages changent
    const count = Math.min(MAX_SHARDS, Math.round(b.shards * share));
    const key = [frame.cx, frame.cy, R, frame.lipX, frame.lipY, frame.floor, b.shardSpeed, b.shardSize, b.gravity, count].map((n) => n.toFixed(2)).join();
    if (key !== shardKey.current) {
      shardKey.current = key;
      const start = shardGeometry.getAttribute('aStart') as THREE.InstancedBufferAttribute;
      const spin = shardGeometry.getAttribute('aSpin') as THREE.InstancedBufferAttribute;
      const land = shardGeometry.getAttribute('aLand') as THREE.InstancedBufferAttribute;
      for (let i = 0; i < count; i++) {
        const seed = SHARDS[i];
        const s = shardStart(seed, frame, b.shardSpeed, b.shardSize);
        start.setXYZW(i, s.x, s.y, s.vx, s.vy);
        spin.setXYZW(i, seed.spin, seed.flip, seed.phase, s.size);
        land.setXYZW(i, s.floor, s.tLand, seed.life, seed.seed);
      }
      start.needsUpdate = spin.needsUpdate = land.needsUpdate = true;
      shardGeometry.instanceCount = count;
    }
    const su = shards.uniforms;
    (su.uView.value as THREE.Vector2).set(view.width, view.height);
    su.uTime.value = t;
    su.uGravity.value = b.gravity * R;
    srgb(colorRuntime.light, su.uTint.value as THREE.Vector3);

    // Liquide (uView : partagé avec le fond, déjà à la taille du canvas)
    const u = liquid.uniforms;
    (u.uSdfRect.value as THREE.Vector4).set(mask.left, mask.top, mask.cssWidth, mask.cssHeight);
    (u.uWordBox.value as THREE.Vector4).set(mask.centerX, mask.baseline, mask.capHeight, mask.halfWidth);
    const blend = Math.max(4, b.blend * sw);
    u.uBlend.value = blend;
    u.uMeniscus.value = Math.max(3, b.meniscus * sw);
    u.uLag.value = b.lag;
    u.uClock.value = burstRuntime.clock;
    u.uWobble.value = b.wobble * sw * shape.wobble;
    u.uSee.value = b.see;
    // Coeur : le liquide de la fiole, qui se vide en gouttes
    (u.uCore.value as THREE.Vector4).set(frame.cx, frame.cy + 0.32 * R, 0.62 * R * shape.core, 0);
    // Flaque : sous la fiole (à la place de son ombre), elle s'étale jusqu'au mot puis s'amincit
    const puddleX = lerp(frame.cx, mask.centerX, shape.spread);
    const halfWidth = lerp(lerp(0.35 * R, mask.halfWidth + 0.25 * R, shape.spread), mask.halfWidth, shape.settle);
    const thick = R * lerp(b.puddle * shape.swell, b.pool, shape.thin);
    (u.uPuddle.value as THREE.Vector4).set(puddleX, mask.baseline + thick * 0.25, halfWidth, thick < 0.5 ? -1e4 : thick);
    // Lettres : remplies depuis la ligne de base, le centre d'abord
    const rise = lerp(-12 * sw, mask.capHeight * 1.5 + b.lag * mask.halfWidth + 30 * sw, shape.rise);
    const open = lerp(0.2 * R, mask.halfWidth + 2 * blend, shape.open);
    (u.uFill.value as THREE.Vector4).set(puddleX, mask.baseline, rise, open);
    (u.uRing.value as THREE.Vector4).set(frame.cx, frame.cy, R * (0.9 + 3.2 * shape.ring), b.ring * shape.ringFade);
    u.uRingWidth.value = 0.05 * R;
    u.uShadow.value = b.shadow;
    (u.uShadowOffset.value as THREE.Vector2).set(5 * sw, 9 * sw);
    u.uShadowBlur.value = Math.max(2, 10 * sw);
    u.uGloss.value = b.gloss;
    srgb(colorRuntime.dark, u.uDark.value as THREE.Vector3);
    srgb(colorRuntime.mid, u.uMid.value as THREE.Vector3);
    srgb(colorRuntime.light, u.uLight.value as THREE.Vector3);
    srgb(colorRuntime.accent, u.uAccent.value as THREE.Vector3);

    // Gouttes
    const drops = Math.min(MAX_DROPS, Math.round(b.drops * share));
    const a = u.uDropA.value as THREE.Vector4[];
    const c = u.uDropB.value as THREE.Vector4[];
    const p = pose.current;
    for (let i = 0; i < drops; i++) {
      dropAt(DROPS[i], t, frame, p);
      a[i].set(p.ax, p.ay, p.r, p.taper);
      c[i].set(p.bx, p.by, 0, 0);
    }
    u.uDropCount.value = drops;
  }, -1);

  return (
    <>
      <mesh ref={liquidMesh} material={liquid} renderOrder={5} frustumCulled={false} visible={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={shardMesh} geometry={shardGeometry} material={shards} renderOrder={6} frustumCulled={false} visible={false} />
    </>
  );
}
