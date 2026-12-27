'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { burstRuntime, burstShape } from '../burst';
import { colorRuntime, neonOf } from '../colors';
import { FINAL_WORD, WORD, type BizarreTuning, type QualityTier } from '../config';
import { flaskRuntime } from '../flask/flaskRuntime';
import { fractureSteps, sampleShatter, shatterSteps, type Fracture, type ShardTrack } from '../flask/shards';
import { Job, runIdle } from '../jobs';
import { heroLayout } from '../layout';
import { isPartVisible } from '../params';
import { portalRuntime } from '../portal';
import { measureScroll, scrollRuntime } from '../scroll';
import { useBizarre } from '../store';
import { themeRuntime } from '../theme';
import { useBizarreTuning } from '../tuning';
import { backgroundUniforms } from './backgroundGlsl';
import { dropAt, EMIT, H_MAX, LiquidSim, type LiquidTuning } from './burstLiquid';
import { DROPS_FS, DROPS_VS, LIQUID_FS, LIQUID_VS, SHARD_FS, SHARD_SHADOW_FS, SHARD_SHADOW_VS, SHARD_VS } from './burstShaders';
import { finalWord } from './finalWord';
import { findCounter } from './holes';
import { sceneStage } from './SceneReady';
import { blurField, maskToSdf } from './sdf';
import { srgb } from './srgb';
import { screenToWorld } from './viewMap';
import { drawWordMask, type WordMask } from './wordTexture';

// Éclatement de la fiole (fin de /bizarre). Le mot final est déjà là, invisible : le liquide de la fiole
// part en gerbe, se dépose sur ses lettres et les révèle en coulant dessus ; le reste tombe au sol en
// flaque (à la place de l'ombre de la fiole). Trois parties, toutes fonctions du temps de l'éclatement
// (`burstRuntime.t`, rejoué à rebours quand on remonte) :
// - liquide (`burstLiquid.ts`) : plan des gouttes et simulation du film sur les lettres et de la flaque,
//   précalculés (dès l'arrivée, en tranches sur le temps libre : `jobs.ts`) puis lus image par image ; gouttes en vol et gouttes
//   qui pendent sous les traits dessinées chaque image en épaisseur dans une cible hors écran ;
// - calque plein écran (`LIQUID_FS`) : rendu physique du liquide (absorption selon l'épaisseur, fond
//   réfracté, reflets du studio, flaque qui reflète le mot, ombre colorée) ;
// - éclats de verre 3D (`flask/shards.ts` : bris de Voronoi de la paroi, corps rigides précalculés),
//   poses lues dans une texture, ombre projetée au sol.
// Mode sombre : liquide fluorescent (réglages `dark.fluo*`, `halo*`) : sa lumière (`neonOf`, teinte du ton
// moyen poussée au bord du sRGB), halo lu dans des copies à niveaux de mip du film, de la flaque et de la
// passe des gouttes (envoyées et réduites seulement en sombre).
// Calques montés dès le chargement (cachés) : leurs shaders sont compilés avec le reste de la scène ; la
// passe des gouttes, hors scène, à la première image.

const QUALITY_SHARE: Record<QualityTier, number> = { high: 1, medium: 0.75, low: 0.5 };
const MAX_SHARDS = 160;
const MAX_BLOBS = 2400;
/** Masse liquide de la fiole : elle se vide en jets pendant leur émission (s). */
const CORE_TIME = EMIT;
/** Sol de la fiole (où est son ombre) : ligne de base du mot, en rayons sous le centre du ballon. */
const FLOOR = 1.04;
/** Largeur du mot de la maquette (px) : échelle des réglages en px de maquette. */
const REF_WORD = WORD.box.right - WORD.box.left;
/** Masque du mot : au plus tant de texels de large (la SDF interpolée reste nette). */
const MASK_TEXELS = 1100;
/** Lumière du studio (scène : en haut à gauche, devant) : ombres des éclats. */
const LIGHT = new THREE.Vector3(-0.45, 0.62, 0.64).normalize();
/** Plan des lettres invisibles (z de la scène, en rayons du ballon) : les éclats y rebondissent. */
const WALL = -0.45;

type BurstTuning = BizarreTuning['burst'];

/** Texture vide (1 texel) en attendant la police ou la simulation. */
function emptyTexture(format: THREE.PixelFormat, type: THREE.TextureDataType) {
  const data = type === THREE.HalfFloatType ? new Uint16Array([0x7bff]) : new Uint8Array(2);
  const texture = new THREE.DataTexture(data, 1, 1, format, type);
  texture.needsUpdate = true;
  return texture;
}

/** Deux images de la simulation entrelacées (RG8), lues interpolées. */
function frameTexture(width: number, height: number) {
  const texture = new THREE.DataTexture(new Uint8Array(width * height * 2), width, height, THREE.RGFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** Copie à niveaux de mip d'un enregistrement (mêmes données) : halo du liquide fluorescent. */
function glowTexture(source: THREE.DataTexture) {
  const { width, height } = source.image;
  const texture = new THREE.DataTexture(source.image.data, width, height, THREE.RGFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

function toLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function liquidTuning(b: BurstTuning): LiquidTuning {
  return {
    duration: b.duration,
    gravity: b.gravity,
    reach: b.reach,
    beads: b.beads,
    volume: b.volume,
    pour: b.pour,
    dropSize: b.dropSize,
    accent: b.accent,
    flow: b.flow,
    residual: b.residual,
    pin: b.pin,
    spread: b.spread,
    meander: b.meander,
    squash: b.squash,
    floorDepth: b.floorDepth,
    floorSpread: b.floorSpread,
  };
}

interface LiquidState {
  key: string;
  sim: LiquidSim;
  film: THREE.DataTexture;
  floor: THREE.DataTexture;
  packed: number;
  /** Copies à niveaux de mip (halo, sombre) et l'image qu'elles portent. */
  filmGlow: THREE.DataTexture;
  floorGlow: THREE.DataTexture;
  glowPacked: number;
}

interface ShardState {
  key: string;
  /** Bris en cours, puis le bris et la texture des poses. */
  job: Job<Fracture>;
  fracture: Fracture | null;
  pose: THREE.DataTexture | null;
  /** Simulation en cours (réglages ou pose changés), puis le rejeu. */
  shatter: Job<ShardTrack> | null;
  track: ShardTrack | null;
  trackKey: string;
}

export function BurstScene() {
  const size = useThree((s) => s.size);
  const gl = useThree((s) => s.gl);
  const visible = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const flaskSize = useBizarreTuning((s) => s.flask.size);
  const liquidMesh = useRef<THREE.Mesh>(null);
  const shardMesh = useRef<THREE.Mesh>(null);
  const shadowMesh = useRef<THREE.Mesh>(null);
  const word = useRef<WordMask | null>(null);
  const liquidState = useRef<LiquidState | null>(null);
  const shardState = useRef<ShardState | null>(null);
  const idle = useRef<(() => void) | null>(null);
  const warmed = useRef<{ liquid: LiquidState | null; track: ShardTrack | null }>({ liquid: null, track: null });
  const compiled = useRef(false);
  const [fontReady, setFontReady] = useState(false);

  const parts = useMemo(() => {
    const placeholderSdf = emptyTexture(THREE.RedFormat, THREE.HalfFloatType);
    const placeholderFrame = emptyTexture(THREE.RGFormat, THREE.UnsignedByteType);
    const placeholderPose = new THREE.DataTexture(new Float32Array(12), 3, 1, THREE.RGBAFormat, THREE.FloatType);
    placeholderPose.needsUpdate = true;

    // Gouttes : épaisseur (px) et couverture additionnées, hauteur de la surface en max, dans une cible
    // flottante, 1 texel par px CSS ; niveaux de mip réduits seulement en sombre (halo) : lue à 1 texel par
    // px CSS ou plus grand, la lecture ordinaire reste au niveau 0
    const drops = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      depthBuffer: false,
      stencilBuffer: false,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
    });
    drops.texture.mipmapsAutoUpdate = false;
    const dropGeometry = new THREE.InstancedBufferGeometry();
    dropGeometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    dropGeometry.setIndex([0, 1, 2, 0, 2, 3]);
    for (const name of ['aA', 'aB']) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLOBS * 4), 4);
      attribute.setUsage(THREE.DynamicDrawUsage);
      dropGeometry.setAttribute(name, attribute);
    }
    const backRadius = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLOBS).fill(1), 1);
    backRadius.setUsage(THREE.DynamicDrawUsage);
    dropGeometry.setAttribute('aC', backRadius);
    dropGeometry.instanceCount = 0;
    const dropMaterial = new THREE.ShaderMaterial({
      vertexShader: DROPS_VS,
      fragmentShader: DROPS_FS,
      uniforms: { uView: { value: new THREE.Vector2(1, 1) } },
      transparent: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendEquationAlpha: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const dropMesh = new THREE.Mesh(dropGeometry, dropMaterial);
    dropMesh.frustumCulled = false;
    const dropScene = new THREE.Scene();
    dropScene.add(dropMesh);
    const dropCamera = new THREE.Camera();

    const liquid = new THREE.ShaderMaterial({
      vertexShader: LIQUID_VS,
      fragmentShader: LIQUID_FS,
      uniforms: {
        ...backgroundUniforms,
        uDrops: { value: drops.texture },
        uDropsSize: { value: new THREE.Vector2(1, 1) },
        uFilm: { value: placeholderFrame as THREE.Texture },
        uFilmSize: { value: new THREE.Vector2(1, 1) },
        uFilmRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uFilmMix: { value: 0 },
        uSdf: { value: placeholderSdf as THREE.Texture },
        uSdfSize: { value: new THREE.Vector2(1, 1) },
        uSdfRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uFloor: { value: placeholderFrame as THREE.Texture },
        uFloorSize: { value: new THREE.Vector2(1, 1) },
        uFloorRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uFloorMix: { value: 0 },
        uSquash: { value: 0.2 },
        uLu: { value: 1 },
        uHMax: { value: H_MAX },
        uSigma: { value: new THREE.Vector3() },
        uBodyColor: { value: new THREE.Vector3() },
        uScatter: { value: 0 },
        uRefract: { value: 0 },
        uGloss: { value: 1 },
        uEdge: { value: 4 },
        uRim: { value: new THREE.Vector2() },
        uTintDepth: { value: 3 },
        uWetAt: { value: 0.3 },
        uRipple: { value: 0 },
        uStreak: { value: 0 },
        uShadowOffset: { value: new THREE.Vector2() },
        uShadow: { value: 0 },
        uCaustic: { value: 0 },
        uClock: { value: 0 },
        uMist: { value: new THREE.Vector4() },
        uOpacity: { value: 1 },
        uNeon: { value: new THREE.Vector3() },
        uFluo: { value: new THREE.Vector4() },
        uHalo: { value: new THREE.Vector4() },
        uFilmGlow: { value: placeholderFrame as THREE.Texture },
        uFloorGlow: { value: placeholderFrame as THREE.Texture },
        uGlowLod: { value: new THREE.Vector3(0, 0, -1) },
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
        uPose: { value: placeholderPose as THREE.Texture },
        uScale: { value: 1 },
        uExposure: { value: 0 },
        uWet: { value: new THREE.Vector3() },
        uWetK: { value: 0 },
        uFade: { value: 1 },
        uNeonS: { value: new THREE.Vector3() },
        uDark: { value: 0 },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shadow = new THREE.ShaderMaterial({
      vertexShader: SHARD_SHADOW_VS,
      fragmentShader: SHARD_SHADOW_FS,
      uniforms: {
        uPose: shards.uniforms.uPose,
        uScale: shards.uniforms.uScale,
        uFloor: { value: 0 },
        uLightDir: { value: LIGHT },
        uShadow: { value: 0 },
        uFade: shards.uniforms.uFade,
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    // Géométrie des éclats remplacée par celle du bris (au premier besoin)
    const shardGeometry = new THREE.BufferGeometry();
    for (const [name, n] of [
      ['position', 3],
      ['normal', 3],
      ['aShard', 1],
      ['aEdge', 1],
    ] as const) {
      shardGeometry.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(3 * n), n));
    }
    return { placeholderSdf, placeholderFrame, placeholderPose, drops, dropGeometry, dropMaterial, dropScene, dropCamera, liquid, shards, shadow, shardGeometry };
  }, []);
  useEffect(
    () => () => {
      for (const item of [parts.placeholderSdf, parts.placeholderFrame, parts.placeholderPose, parts.drops, parts.dropGeometry, parts.dropMaterial, parts.liquid, parts.shards, parts.shadow, parts.shardGeometry]) item.dispose();
      idle.current?.();
      idle.current = null;
      liquidState.current?.film.dispose();
      liquidState.current?.floor.dispose();
      liquidState.current?.filmGlow.dispose();
      liquidState.current?.floorGlow.dispose();
      liquidState.current = null;
      shardState.current?.fracture?.geometry.dispose();
      shardState.current?.pose?.dispose();
      shardState.current = null;
    },
    [parts],
  );

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { __bizarreLiquid: () => ({ liquid: liquidState.current, shards: shardState.current, mask: word.current }) });
  }, []);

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

  // Mot invisible : masque aux lettres du manifeste, aussi large que BIZARRE, posé sur le sol de la
  // fiole, puis champ de distance (px) envoyé au GPU tout de suite (pas à l'éclatement)
  useEffect(() => {
    if (!fontReady) return;
    const { liquid, placeholderSdf } = parts;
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
    (liquid.uniforms.uSdfRect.value as THREE.Vector4).set(mask.left, mask.top, mask.cssWidth, mask.cssHeight);
    word.current = mask;
    // Trou du R (zoom de la fin) : contreforme la plus à gauche ; à défaut, un disque sur le R
    const counter = findCounter(mask.alpha, mask.width, mask.height, sdf, mask.res, mask.left, mask.top);
    const region = counter?.region ?? new Uint8Array(mask.width * mask.height);
    const hole = new THREE.DataTexture(region, mask.width, mask.height, THREE.RedFormat, THREE.UnsignedByteType);
    hole.unpackAlignment = 1;
    hole.minFilter = THREE.LinearFilter;
    hole.magFilter = THREE.LinearFilter;
    hole.needsUpdate = true;
    gl.initTexture(hole);
    finalWord.sdf = texture;
    finalWord.size.set(mask.width, mask.height);
    finalWord.rect.set(mask.left, mask.top, mask.cssWidth, mask.cssHeight);
    finalWord.hole = hole;
    finalWord.circle = !counter;
    finalWord.counter = counter
      ? { x: counter.x, y: counter.y, radius: counter.radius }
      : { x: mask.centerX - 0.33 * mask.halfWidth, y: mask.baseline - 0.62 * mask.capHeight, radius: 0.12 * mask.capHeight };
    return () => {
      liquid.uniforms.uSdf.value = placeholderSdf;
      (liquid.uniforms.uSdfSize.value as THREE.Vector2).set(1, 1);
      word.current = null;
      finalWord.sdf = null;
      finalWord.hole = null;
      finalWord.counter = null;
      texture.dispose();
      hole.dispose();
    };
  }, [fontReady, size, flaskSize, parts, gl]);

  const scratch = useMemo(
    () => ({
      p: { x: 0, y: 0, vx: 0, vy: 0 },
      px: new Float32Array(1024),
      py: new Float32Array(1024),
      clear: new THREE.Color(),
      color: new THREE.Vector3(),
      origin: new THREE.Vector3(),
      rotation: new THREE.Quaternion(),
    }),
    [],
  );

  /** Simulation du liquide pour la mise en page et les réglages courants (refaite s'ils changent). */
  function liquidFor(mask: WordMask, b: BurstTuning, share: number): LiquidState {
    const R = flaskRuntime.radius;
    const tuning = liquidTuning(b);
    const key = [mask.left, mask.top, mask.cssWidth, mask.baseline, R, flaskRuntime.restX, flaskRuntime.restY, share, ...Object.values(tuning)].map((n) => n.toFixed(3)).join();
    const current = liquidState.current;
    if (current && current.key === key) return current;
    current?.film.dispose();
    current?.floor.dispose();
    current?.filmGlow.dispose();
    current?.floorGlow.dispose();
    const sim = new LiquidSim({
      cx: flaskRuntime.restX,
      cy: flaskRuntime.restY,
      R,
      baseline: mask.baseline,
      mask,
      lu: (mask.halfWidth * 2) / REF_WORD,
      share,
      tuning,
    });
    const film = frameTexture(sim.W, sim.H);
    const floor = frameTexture(sim.FW, sim.FH);
    const filmGlow = glowTexture(film);
    const floorGlow = glowTexture(floor);
    for (const texture of [film, floor, filmGlow, floorGlow]) gl.initTexture(texture);
    const next = { key, sim, film, floor, packed: -1, filmGlow, floorGlow, glowPacked: -1 };
    liquidState.current = next;
    return next;
  }

  /**
   * Bris et simulation des éclats, calculés en tranches sur le temps libre (`idleWork`) ; `finish` :
   * terminés d'un trait (l'éclatement a commencé avant la fin du calcul).
   */
  function shardsFor(b: BurstTuning, share: number, floorY: number, finish: boolean): ShardState {
    const { flask } = useBizarreTuning.getState();
    const count = Math.min(MAX_SHARDS, Math.max(8, Math.round(b.shards * share)));
    const key = [count, flask.neckLength, flask.neckWidth].join();
    let current = shardState.current;
    if (!current || current.key !== key) {
      current?.fracture?.geometry.dispose();
      current?.pose?.dispose();
      const job = new Job(fractureSteps(count, { length: flask.neckLength, width: flask.neckWidth }));
      current = { key, job, fracture: null, pose: null, shatter: null, track: null, trackKey: '' };
      shardState.current = current;
    }
    if (!current.fracture) {
      if (finish) current.job.finish();
      if (!current.job.done) return current;
      const fracture = current.job.result as Fracture;
      const n = fracture.shards.length;
      const pose = new THREE.DataTexture(new Float32Array(3 * n * 4), 3, n, THREE.RGBAFormat, THREE.FloatType);
      pose.minFilter = THREE.NearestFilter;
      pose.magFilter = THREE.NearestFilter;
      pose.needsUpdate = true;
      gl.initTexture(pose);
      current.fracture = fracture;
      current.pose = pose;
    }
    const rest = flaskRuntime.rest;
    const trackKey = [rest.x, rest.y, rest.scale, rest.qx, rest.qy, rest.qz, rest.qw, floorY, b.gravity, b.shardSpeed, b.shardSpin, b.bounce, b.duration, b.swell]
      .map((n) => n.toFixed(4))
      .join();
    if (current.trackKey !== trackKey) {
      const scale = rest.scale * (1 + b.swell);
      current.shatter = new Job(
        shatterSteps(current.fracture.shards, {
          origin: new THREE.Vector3(rest.x, rest.y, 0),
          rotation: new THREE.Quaternion(rest.qx, rest.qy, rest.qz, rest.qw),
          scale,
          floor: floorY,
          wall: WALL * 0.60818 * scale,
          gravity: b.gravity,
          speed: b.shardSpeed,
          spin: b.shardSpin,
          bounce: b.bounce,
          duration: Math.min(b.duration, 4),
        }),
      );
      current.trackKey = trackKey;
    }
    if (current.shatter) {
      if (finish) current.shatter.finish();
      if (current.shatter.done) {
        current.track = current.shatter.result as ShardTrack;
        current.shatter = null;
      }
    }
    return current;
  }

  /** Une tranche de la préparation (éclats, puis liquide) ; `false` quand il n'y a plus rien à faire. */
  function idleWork() {
    const ss = shardState.current;
    if (ss && !ss.job.done) {
      ss.job.step();
      return true;
    }
    if (ss?.shatter && !ss.shatter.done) {
      ss.shatter.step();
      return true;
    }
    const ls = liquidState.current;
    if (ls && !ls.sim.done) {
      ls.sim.work();
      return true;
    }
    return false;
  }

  /**
   * Première image de l'éclatement jouée d'avance, une fois tout calculé, dans une image où rien n'est
   * dessiné (plages vides) : textures du liquide et des poses remplies et envoyées, passe des gouttes
   * rendue, calques liés (géométries, état du GPU) ; le code de lecture tourne une fois. Sinon cette
   * première image coûte 9 ms de plus (téléphone, CPU ÷ 4) et saute.
   */
  function warmUp(ls: LiquidState, ss: ShardState, lm: THREE.Mesh, sm: THREE.Mesh, hm: THREE.Mesh) {
    if (!ss.track || !ss.pose || !ss.fracture) return;
    const { sim, film, floor } = ls;
    sim.pack(0, false, film.image.data as Uint8Array);
    sim.pack(0, true, floor.image.data as Uint8Array);
    film.needsUpdate = true;
    floor.needsUpdate = true;
    ls.packed = 0;
    gl.initTexture(film);
    gl.initTexture(floor);
    if (themeRuntime.dark > 0) {
      ls.filmGlow.needsUpdate = true;
      ls.floorGlow.needsUpdate = true;
      ls.glowPacked = 0;
      gl.initTexture(ls.filmGlow);
      gl.initTexture(ls.floorGlow);
    }
    sampleShatter(ss.track, 0, ss.pose.image.data as Float32Array);
    ss.pose.needsUpdate = true;
    gl.initTexture(ss.pose);
    parts.liquid.uniforms.uFilm.value = film;
    parts.liquid.uniforms.uFloor.value = floor;
    parts.shards.uniforms.uPose.value = ss.pose;
    parts.dropGeometry.instanceCount = 0;
    const previous = gl.getRenderTarget();
    gl.setRenderTarget(parts.drops);
    gl.render(parts.dropScene, parts.dropCamera);
    gl.setRenderTarget(previous);
    lm.geometry.setDrawRange(0, 0);
    sm.geometry.setDrawRange(0, 0);
    lm.visible = true;
    sm.visible = true;
    hm.visible = true;
  }

  useFrame(({ size: view }) => {
    const lm = liquidMesh.current;
    const sm = shardMesh.current;
    const hm = shadowMesh.current;
    if (!lm || !sm || !hm) return;
    const { liquid, shards, shadow, drops, dropGeometry, dropMaterial, dropScene, dropCamera } = parts;
    const b = useBizarreTuning.getState().burst;
    const state = useBizarre.getState();
    const t = burstRuntime.t;
    const mask = word.current;
    const R = flaskRuntime.radius;
    const share = QUALITY_SHARE[state.quality];
    const width = Math.max(1, Math.ceil(view.width));
    const height = Math.max(1, Math.ceil(view.height));

    // Passe des gouttes : compilée à la première image (hors scène), pour une cible flottante
    if (drops.width !== width || drops.height !== height) drops.setSize(width, height);
    if (!compiled.current && sceneStage.later) {
      compiled.current = true;
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(drops);
      gl.compile(dropScene, dropCamera);
      gl.setRenderTarget(previous);
    }

    // Zoom de la fin au bout : le trou du R couvre l'écran, plus rien d'autre n'est dessiné
    const show = visible && flaskRuntime.present && t > 0 && !!mask && R > 0 && !portalRuntime.cover;
    lm.visible = show;
    sm.visible = show;
    hm.visible = show && b.shardShadow > 0;
    const floorY = mask ? screenToWorld(flaskRuntime.restX, mask.baseline, view.width, view.height, 0).y : 0;

    // Préparation dès l'arrivée, sur le temps libre entre deux images (`runIdle`) : bris et simulation
    // des éclats, mise en place et simulation du liquide, en tranches (jamais d'image qui saute) ; si
    // l'éclatement commence avant la fin, le reste se calcule d'un trait
    if (!mask || R <= 0 || !flaskRuntime.present) return;
    const ls = liquidFor(mask, b, share);
    const ss = shardsFor(b, share, floorY, show);
    const pending = !ss.job.done || !!ss.shatter || !ls.sim.done;
    if (pending && !idle.current) {
      idle.current = runIdle(() => {
        const more = idleWork();
        if (!more) idle.current = null;
        return more;
      });
    }
    // Image d'avance de l'éclatement (`warmUp`), une fois tout calculé ; plages rendues à l'image suivante
    for (const geometry of [lm.geometry, sm.geometry]) if (geometry.drawRange.count === 0) geometry.setDrawRange(0, Infinity);
    if (ss.fracture && sm.geometry !== ss.fracture.geometry) {
      sm.geometry = ss.fracture.geometry;
      hm.geometry = ss.fracture.geometry;
    }
    if (!show) {
      const w = warmed.current;
      // (une fois le reste de la scène compilé et montré : caché, rien n'y serait lié)
      if (sceneStage.later && !pending && ss.track && (w.liquid !== ls || w.track !== ss.track)) {
        warmed.current = { liquid: ls, track: ss.track };
        warmUp(ls, ss, lm, sm, hm);
      }
      return;
    }

    // Liquide : la simulation avance au besoin jusqu'à t (saut : tout d'un coup), deux images lues
    const sim = ls.sim;
    sim.advanceTo(t);
    const { k, mix } = sim.frameAt(t);
    if (k !== ls.packed) {
      sim.pack(k, false, ls.film.image.data as Uint8Array);
      sim.pack(k, true, ls.floor.image.data as Uint8Array);
      ls.film.needsUpdate = true;
      ls.floor.needsUpdate = true;
      ls.packed = k;
    }
    const lu = (mask.halfWidth * 2) / REF_WORD;
    const u = liquid.uniforms;
    u.uFilm.value = ls.film;
    u.uFloor.value = ls.floor;
    u.uFilmMix.value = mix;
    u.uFloorMix.value = mix;
    (u.uFilmSize.value as THREE.Vector2).set(sim.W, sim.H);
    (u.uFilmRect.value as THREE.Vector4).set(sim.left, sim.top, sim.W * sim.cell, sim.H * sim.cell);
    (u.uFloorSize.value as THREE.Vector2).set(sim.FW, sim.FH);
    (u.uFloorRect.value as THREE.Vector4).set(sim.floorLeft, mask.baseline, sim.FW * sim.cell, sim.FH * sim.cell);
    (u.uDropsSize.value as THREE.Vector2).set(width, height);
    u.uSquash.value = b.squash;
    u.uLu.value = lu;
    u.uEdge.value = b.edge;
    (u.uRim.value as THREE.Vector2).set(b.rim, b.rimWidth);
    u.uTintDepth.value = Math.max(b.tintDepth, 0.5);
    u.uWetAt.value = Math.max(0.5 * b.residual, 0.05);
    u.uScatter.value = b.scatter;
    u.uRefract.value = b.refract;
    u.uGloss.value = b.gloss;
    u.uRipple.value = b.ripple;
    u.uStreak.value = b.streak;
    u.uShadow.value = b.shadow;
    u.uCaustic.value = b.caustic;
    (u.uShadowOffset.value as THREE.Vector2).set(5 * lu, 9 * lu);
    u.uClock.value = burstRuntime.clock;
    const shape = burstShape(t, b.duration);
    (u.uMist.value as THREE.Vector4).set(flaskRuntime.restX, flaskRuntime.restY, 1.7 * R, 0.3 * shape.mist);
    // Couleur : absorption telle qu'une épaisseur `tintDepth` donne le ton moyen du coloris
    const c = srgb(colorRuntime.mid, scratch.color);
    const sigma = u.uSigma.value as THREE.Vector3;
    const body = u.uBodyColor.value as THREE.Vector3;
    const depth = Math.max(b.tintDepth, 0.5);
    const channels = [c.x, c.y, c.z].map(toLinear);
    sigma.set(...(channels.map((v) => -Math.log(Math.min(0.97, Math.max(0.015, v))) / depth) as [number, number, number]));
    body.set(channels[0], channels[1], channels[2]);
    // Mode sombre : fluorescent (lumière de sa couleur, halo) ; 0 : rendu du clair tel quel
    const night = useBizarreTuning.getState().dark;
    const dk = themeRuntime.dark;
    const neonHex = neonOf(colorRuntime.mid, night.neonLight);
    const neon = srgb(neonHex, u.uNeon.value as THREE.Vector3);
    neon.set(toLinear(neon.x), toLinear(neon.y), toLinear(neon.z));
    (u.uFluo.value as THREE.Vector4).set(night.fluo, night.fluoDepth, night.fluoEdge, night.room);
    const haloPx = night.haloRadius * lu;
    (u.uHalo.value as THREE.Vector4).set(night.halo, haloPx, 0.8, night.mist);
    const glowing = dk > 0 && night.halo > 0;
    const lod = u.uGlowLod.value as THREE.Vector3;
    if (glowing) {
      if (ls.glowPacked !== ls.packed) {
        ls.filmGlow.needsUpdate = true;
        ls.floorGlow.needsUpdate = true;
        ls.glowPacked = ls.packed;
      }
      u.uFilmGlow.value = ls.filmGlow;
      u.uFloorGlow.value = ls.floorGlow;
      const level = Math.max(0, Math.round(Math.log2(haloPx / sim.cell)));
      lod.set(level, level, -1);
    } else lod.set(0, 0, -1);

    // Gouttes en vol (ligaments compris)
    const aA = dropGeometry.getAttribute('aA') as THREE.InstancedBufferAttribute;
    const aB = dropGeometry.getAttribute('aB') as THREE.InstancedBufferAttribute;
    const aC = dropGeometry.getAttribute('aC') as THREE.InstancedBufferAttribute;
    const A = aA.array as Float32Array;
    const B = aB.array as Float32Array;
    const C = aC.array as Float32Array;
    let n = 0;
    const push = (x: number, y: number, r: number, smear: number, dx: number, dy: number, len: number, aspect: number, back = 1) => {
      if (n >= MAX_BLOBS || r < 0.3) return;
      C[n] = back;
      const o = n * 4;
      A[o] = x;
      A[o + 1] = y;
      A[o + 2] = r;
      A[o + 3] = smear;
      B[o] = dx;
      B[o + 1] = dy;
      B[o + 2] = len;
      B[o + 3] = aspect;
      n++;
    };
    // Masse liquide de la fiole : elle se vide en gerbe pendant les premiers instants
    const core = 1 - Math.min(1, t / CORE_TIME);
    if (core > 0) push(flaskRuntime.restX, flaskRuntime.restY + 0.3 * R, 0.6 * R * core, 0, 1, 0, 0, 1.45);
    const p = scratch.p;
    const list = sim.drops;
    if (scratch.px.length < list.length) {
      scratch.px = new Float32Array(list.length);
      scratch.py = new Float32Array(list.length);
    }
    for (let i = 0; i < list.length; i++) {
      const d = list[i];
      if (t < d.t0 || t >= d.tEnd) {
        scratch.px[i] = Number.NaN;
        continue;
      }
      dropAt(d, t, sim.g, p);
      scratch.px[i] = p.x;
      scratch.py[i] = p.y;
      const speed = Math.hypot(p.vx, p.vy);
      const dx = speed > 1e-3 ? p.vx / speed : 0;
      const dy = speed > 1e-3 ? p.vy / speed : 1;
      // Flou de bougé pour la tête du filet seulement : le reste avance dans sa longueur (un tube lisse)
      if (d.link < 0) push(p.x, p.y, d.r, 1, dx, dy, speed * b.blur, 1);
      else push(p.x, p.y, d.r, 0, dx, dy, 0, 1);
      // Col du filet vers la perle précédente (ou son point d'arrivée, une fois posée : le filet s'y verse)
      if (d.link >= 0) {
        const prev = list[d.link];
        const landed = Number.isNaN(scratch.px[d.link]);
        const lx = landed ? prev.ex : scratch.px[d.link];
        const ly = landed ? prev.ey : scratch.py[d.link];
        const dist = Math.hypot(p.x - lx, p.y - ly);
        if (dist > 1 && t >= prev.t0) push(p.x, p.y, d.r * d.neck, 0, (p.x - lx) / dist, (p.y - ly) / dist, dist, 1, prev.r / d.r);
      }
    }
    dropGeometry.instanceCount = n;
    aA.needsUpdate = true;
    aB.needsUpdate = true;
    aC.needsUpdate = true;

    (dropMaterial.uniforms.uView.value as THREE.Vector2).set(width, height);
    // Halo des gouttes (sombre) : niveaux de mip de la passe, réduits après son rendu
    drops.texture.mipmapsAutoUpdate = glowing && n > 0;
    if (glowing && n > 0) lod.z = Math.max(0, Math.round(Math.log2(haloPx)) - 1);
    const previous = gl.getRenderTarget();
    gl.getClearColor(scratch.clear);
    const clearAlpha = gl.getClearAlpha();
    gl.setRenderTarget(drops);
    gl.setClearColor(0x000000, 0);
    gl.clear(true, false, false);
    if (n > 0) gl.render(dropScene, dropCamera);
    gl.setRenderTarget(previous);
    gl.setClearColor(scratch.clear, clearAlpha);

    // Éclats : poses à l'instant t
    const track = ss.track;
    if (!track || !ss.fracture || !ss.pose) {
      sm.visible = false;
      hm.visible = false;
      return;
    }
    if (sm.geometry !== ss.fracture.geometry) {
      sm.geometry = ss.fracture.geometry;
      hm.geometry = ss.fracture.geometry;
    }
    sampleShatter(track, t, ss.pose.image.data as Float32Array);
    ss.pose.needsUpdate = true;
    const su = shards.uniforms;
    su.uPose.value = ss.pose;
    su.uScale.value = flaskRuntime.rest.scale * (1 + b.swell);
    su.uExposure.value = b.blur;
    // Gouttes sur les éclats : fluorescentes en sombre
    const wet = srgb(colorRuntime.mid, su.uWet.value as THREE.Vector3);
    srgb(neonHex, su.uNeonS.value as THREE.Vector3);
    if (dk > 0) wet.lerp(su.uNeonS.value as THREE.Vector3, dk);
    su.uDark.value = dk;
    su.uWetK.value = b.wet;
    su.uFade.value = 1;
    shadow.uniforms.uFloor.value = floorY;
    shadow.uniforms.uShadow.value = b.shardShadow;
  }, -1);

  return (
    <>
      <mesh ref={liquidMesh} material={parts.liquid} renderOrder={5} frustumCulled={false} visible={false}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <mesh ref={shadowMesh} geometry={parts.shardGeometry} material={parts.shadow} renderOrder={5.5} frustumCulled={false} visible={false} />
      <mesh ref={shardMesh} geometry={parts.shardGeometry} material={parts.shards} renderOrder={6} frustumCulled={false} visible={false} />
    </>
  );
}
