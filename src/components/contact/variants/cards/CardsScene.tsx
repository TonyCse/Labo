import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { viewRuntime } from '@/components/canvas/viewRuntime';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { QUALITY_PRESETS } from '@/config/experience';
import { easeInOutCubic, mix, organicNoise, seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useCursor } from '@/store/useCursor';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { useContactForm } from '../../formReveal';
import { playFlick, playRiffle, playWhee } from '../../sound';
import { stageProgress } from '../../stageScroll';
import type { StageProps } from '../types';
import {
  ATLAS_COLUMNS,
  ATLAS_ROWS,
  BACK_CELL,
  CARD_ASPECT,
  CARD_RADIUS,
  drawAtlas,
  EXTRA_COUNT,
  extraCell,
  loadCardFont,
  loadCardImages,
} from './cardFaces';
import { CARD_BREAK, CARD_LETTERS } from './cards.config';
import { cardsRuntime, resetCardsRuntime } from './cardsState';
import {
  CARD_FRAGMENT,
  CARD_VERTEX,
  CONFETTI_FRAGMENT,
  CONFETTI_VERTEX,
  SHADOW_FRAGMENT,
  SHADOW_VERTEX,
} from './shaders';

// Variante « cartes » (partie 3D). Au bout du tunnel, des cartes jaillissent de la lumière et
// tourbillonnent ; au défilement (scène épinglée, plage libre), chaque carte lettre rejoint sa place
// dans une diagonale montante (traits d'impact), puis le mot CONTACT se redresse et flotte en vague.
// Le formulaire apparaît dessous ; le mot se range au-dessus de lui (ou dans l'en-tête, ou s'en va).
// Survol : la carte se soulève, s'incline, son coin se corne ; clic : tour complet ; glisser :
// retour au ressort ; double-clic : battage ; focus d'un champ : vague ; envoi réussi : cascade.

const LETTERS = CARD_LETTERS.length;
const HALF_W = 0.5;
const HALF_H = 0.5 / CARD_ASPECT;
/** Demi-diagonale d'une carte, en largeurs (sphère englobante). */
const HALF_DIAGONAL = Math.hypot(HALF_W, HALF_H);
const FLIP_TIME = 0.85;
/** Écart entre deux échos d'une carte, en échantillons (un toutes les 35 ms). */
const TRAIL_STEP = 3;
const TRAIL_SAMPLE = 0.035;

type Phase = 'idle' | 'live';

const clamp01 = (x: number) => Math.min(Math.max(x, 0), 1);
const smooth = (t: number) => t * t * (3 - 2 * t);
const smoothstep = (x: number, a: number, b: number) => smooth(clamp01((x - a) / (b - a)));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInCubic = (t: number) => t * t * t;
/** T3 : durée du jaillissement hors du ballon, et du retour dans le ballon reformé (s). */
const BURST_DURATION = 1.7;
const OUTRO_DURATION = 0.45;
const easeOutBack = (t: number, s = 1.6) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2);

/** Clic ou survol sur un élément d'interface posé par-dessus le canvas : la scène l'ignore. */
function overInterface(target: EventTarget | null) {
  return (
    target instanceof Element &&
    // L'en-tête (data-ui) laisse passer : le mot peut s'y ranger
    target.closest('a, button, input, select, textarea, label, [data-ui]:not(header), .contact-panel') !== null
  );
}

interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  width: number;
  bend: number;
  flutter: number;
  peel: number;
  alpha: number;
}

const createPose = (): Pose => ({
  pos: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  width: 1,
  bend: 0,
  flutter: 0,
  peel: 0,
  alpha: 1,
});

/** Échantillon de pose pour les échos (largeur 0 : vide). */
interface HistorySlot {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  width: number;
  time: number;
}

const echo = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), width: 0 };

/**
 * Pose de la carte à l'instant `at`, interpolée entre les deux échantillons qui l'encadrent (la pose
 * courante sert d'échantillon le plus récent) : l'écho glisse à chaque image au lieu de sauter
 * d'échantillon en échantillon. Largeur 0 : pas encore d'échantillon valable.
 */
function pastPose(history: HistorySlot[], newest: number, pose: Pose, now: number, at: number) {
  let newerPos = pose.pos;
  let newerQuat = pose.quat;
  let newerWidth = pose.width;
  let newerTime = now;
  let found = false;
  for (let j = 0; j < history.length; j++) {
    const slot = history[(newest - j + history.length) % history.length];
    if (slot.width <= 0 || slot.time > newerTime) break;
    found = true;
    if (slot.time <= at) {
      const span = newerTime - slot.time;
      const r = span > 1e-6 ? (at - slot.time) / span : 0;
      echo.pos.lerpVectors(slot.pos, newerPos, r);
      echo.quat.slerpQuaternions(slot.quat, newerQuat, r);
      echo.width = mix(slot.width, newerWidth, r);
      return echo;
    }
    newerPos = slot.pos;
    newerQuat = slot.quat;
    newerWidth = slot.width;
    newerTime = slot.time;
  }
  // Historique trop court : l'échantillon le plus ancien
  echo.pos.copy(newerPos);
  echo.quat.copy(newerQuat);
  echo.width = found ? newerWidth : 0;
  return echo;
}

interface Card {
  /** Indice de lettre (0 → 6), ou -1 pour une figurante. */
  letter: number;
  cell: number;
  seeds: number[];
  /** Taille relative (figurantes plus petites). */
  size: number;
  pose: Pose;
  history: HistorySlot[];
  hover: number;
  /** Part de l'arc atteinte (0 → 1) : les ombres douces suivent. */
  aligned: number;
  flipAt: number;
  arrived: boolean;
  dealt: boolean;
  offset: THREE.Vector3;
  velocity: THREE.Vector3;
  /** Tourbillon : angle d'orbite et angles de rotation propre, intégrés image par image. */
  orbit: number;
  turn: THREE.Vector3;
  /** Écart dû aux voisines (les cartes ne se traversent pas), gardé d'une image à l'autre. */
  sep: THREE.Vector3;
  /** Part que la carte prend à l'écart : 1 en vol, 0 posée (lettre rassemblée). */
  mobility: number;
  prevMobility: number;
  /** Pose avant l'écart, demi-axes de la carte (largeur, hauteur) dans la scène. */
  base: THREE.Vector3;
  axisU: THREE.Vector3;
  axisV: THREE.Vector3;
  normal: THREE.Vector3;
}

interface Falling {
  launched: boolean;
  done: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  lastStamp: number;
}

interface InstancedAttributes {
  cell: THREE.InstancedBufferAttribute;
  bend: THREE.InstancedBufferAttribute;
  peel: THREE.InstancedBufferAttribute;
  flutter: THREE.InstancedBufferAttribute;
  alpha: THREE.InstancedBufferAttribute;
  phase: THREE.InstancedBufferAttribute;
}

/**
 * Carte en carton épais : recto et verso (grilles subdivisées pour la flexion, coins découpés par le
 * shader) et tranche le long du contour arrondi. Tout est à z = 0 : le shader écarte recto et verso
 * de l'épaisseur (`aSide`), la tranche (`aEdge`) les relie.
 */
function createCardGeometry(segX: number, segY: number) {
  const w = 1;
  const h = 1 / CARD_ASPECT;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const sides: number[] = [];
  const edges: number[] = [];
  const index: number[] = [];
  let count = 0;
  const push = (x: number, y: number, nx: number, ny: number, nz: number, side: number, edge: number) => {
    positions.push(x, y, 0);
    normals.push(nx, ny, nz);
    uvs.push(x / w + 0.5, y / h + 0.5);
    sides.push(side);
    edges.push(edge);
    return count++;
  };
  for (const side of [1, -1]) {
    const start = count;
    for (let j = 0; j <= segY; j++) {
      for (let i = 0; i <= segX; i++) push((i / segX - 0.5) * w, (j / segY - 0.5) * h, 0, 0, side, side, 0);
    }
    for (let j = 0; j < segY; j++) {
      for (let i = 0; i < segX; i++) {
        const a = start + j * (segX + 1) + i;
        const b = a + 1;
        const c = a + segX + 1;
        const d = c + 1;
        if (side > 0) index.push(a, b, d, a, d, c);
        else index.push(a, d, b, a, c, d);
      }
    }
  }
  // Contour arrondi, sens trigonométrique : coins en arcs, côtés subdivisés (ils suivent la flexion)
  const r = CARD_RADIUS * w;
  const hw = w / 2 - r;
  const hh = h / 2 - r;
  const outline: [number, number, number, number][] = [];
  const corner = (cx: number, cy: number, from: number) => {
    for (let k = 0; k <= 6; k++) {
      const a = from + (k / 6) * (Math.PI / 2);
      outline.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, Math.cos(a), Math.sin(a)]);
    }
  };
  const straight = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, steps: number) => {
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      outline.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, nx, ny]);
    }
  };
  corner(hw, -hh, -Math.PI / 2);
  straight(w / 2, -hh, w / 2, hh, 1, 0, Math.max(2, segY));
  corner(hw, hh, 0);
  straight(hw, h / 2, -hw, h / 2, 0, 1, Math.max(2, segX));
  corner(-hw, hh, Math.PI / 2);
  straight(-w / 2, hh, -w / 2, -hh, -1, 0, Math.max(2, segY));
  corner(-hw, -hh, Math.PI);
  straight(-hw, -h / 2, hw, -h / 2, 0, -1, Math.max(2, segX));
  const start = count;
  for (const [x, y, nx, ny] of outline) {
    push(x, y, nx, ny, 0, 1, 1);
    push(x, y, nx, ny, 0, -1, 1);
  }
  for (let k = 0; k < outline.length; k++) {
    const front = start + k * 2;
    const next = start + ((k + 1) % outline.length) * 2;
    index.push(front, front + 1, next, next, front + 1, next + 1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(sides, 1));
  geometry.setAttribute('aEdge', new THREE.Float32BufferAttribute(edges, 1));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Carton laqué (CSM sur MeshPhysicalMaterial) : diffus et reflets du studio, vernis léger (clearcoat),
 * rugosité du papier et de l'encre, grain toilé. Un seul côté par triangle : la géométrie a deux faces.
 */
function createCardMaterial(uniforms: Record<string, THREE.IUniform>, depthWrite: boolean, depthTest = true) {
  return new CustomShaderMaterial({
    baseMaterial: THREE.MeshPhysicalMaterial,
    vertexShader: CARD_VERTEX,
    fragmentShader: CARD_FRAGMENT,
    uniforms,
    transparent: true,
    depthWrite,
    depthTest,
    side: THREE.FrontSide,
    roughness: 0.42,
    metalness: 0,
    clearcoat: 0.3,
    clearcoatRoughness: 0.24,
    specularIntensity: 0.6,
    envMapIntensity: 1,
  });
}

/** Maillage instancié de cartes : géométrie propre (attributs par instance), matériau partagé. */
function createCardMesh(base: THREE.BufferGeometry, count: number, material: THREE.Material) {
  const geometry = base.clone();
  const make = (name: string) => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(count, 1)), 1);
    attribute.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, attribute);
    return attribute;
  };
  const attributes: InstancedAttributes = {
    cell: make('aCell'),
    bend: make('aBend'),
    peel: make('aPeel'),
    flutter: make('aFlutter'),
    alpha: make('aAlpha'),
    phase: make('aPhase'),
  };
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(count, 1));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = count;
  return { mesh, attributes };
}

function flagUpdate(attributes: InstancedAttributes) {
  attributes.bend.needsUpdate = true;
  attributes.peel.needsUpdate = true;
  attributes.flutter.needsUpdate = true;
  attributes.alpha.needsUpdate = true;
  attributes.cell.needsUpdate = true;
}

const tmpEuler = new THREE.Euler();
const tmpQuat = new THREE.Quaternion();
const tmpQuat2 = new THREE.Quaternion();
const tmpVec = new THREE.Vector3();
const tmpVec2 = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpMatrix = new THREE.Matrix4();
const ndc = new THREE.Vector3();
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);
const IDENTITY = new THREE.Quaternion();

const quatFromEuler = (target: THREE.Quaternion, x: number, y: number, z: number) =>
  target.setFromEuler(tmpEuler.set(x, y, z));

/**
 * Marge entre deux cartes, en largeurs : hors du plan (flexion et ondulation, ≤ 0,06) et dans le plan
 * (la flexion ne fait que rétrécir l'empreinte ; plus petite que l'espace entre deux lettres posées).
 */
const SEPARATION_MARGIN = 0.08;
const IN_PLANE_MARGIN = 0.02;

const sepDelta = new THREE.Vector3();
const sepAxis = new THREE.Vector3();
const sepBest = new THREE.Vector3();
let sepDepth = 0;

/**
 * Recouvrement de A et B le long de l'axe unitaire `axis` (négatif : séparées) ; garde le plus petit
 * dans `sepBest` (orienté de A vers B) et `sepDepth`.
 */
function overlapAlong(A: Card, B: Card, axis: THREE.Vector3) {
  const along = sepDelta.dot(axis);
  const extent =
    Math.abs(A.axisU.dot(axis)) + Math.abs(A.axisV.dot(axis)) + Math.abs(B.axisU.dot(axis)) + Math.abs(B.axisV.dot(axis));
  const outOfPlane = Math.max(Math.abs(A.normal.dot(axis)), Math.abs(B.normal.dot(axis)));
  const margin = (A.pose.width + B.pose.width) * mix(IN_PLANE_MARGIN, SEPARATION_MARGIN, outOfPlane);
  const depth = extent + margin - Math.abs(along);
  if (depth < sepDepth) {
    sepDepth = depth;
    sepBest.copy(axis).multiplyScalar(along < 0 ? -1 : 1);
  }
}

/**
 * Écarte les cartes qui se traverseraient (projection itérative). Axes séparateurs testés : la ligne
 * des centres, les normales et les côtés des deux cartes ; l'écart se fait le long de celui où le
 * recouvrement est le plus petit (souvent la profondeur : la carte passe derrière plutôt que d'être
 * chassée de côté). `stiffness` : part de la correction appliquée (montée progressive à l'arrivée,
 * quand elles sortent toutes du même point) ; `decay` : relâchement de l'écart gardé.
 */
function separate(cards: Card[], stiffness: number, decay: number) {
  if (stiffness <= 0) return;
  for (const card of cards) {
    const pose = card.pose;
    // Lettre qui se pose : son écart s'efface avec sa mobilité (elle arrive pile à sa place)
    const ratio = card.letter >= 0 ? Math.min(1, card.mobility / Math.max(card.prevMobility, 1e-3)) : 1;
    card.sep.multiplyScalar(decay * ratio);
    card.prevMobility = card.mobility;
    card.base.copy(pose.pos);
    pose.pos.add(card.sep);
    card.axisU.set(pose.width * HALF_W, 0, 0).applyQuaternion(pose.quat);
    card.axisV.set(0, pose.width * HALF_H, 0).applyQuaternion(pose.quat);
    card.normal.set(0, 0, 1).applyQuaternion(pose.quat);
  }
  for (let iteration = 0; iteration < 3; iteration++) {
    for (let a = 0; a < cards.length; a++) {
      const A = cards[a];
      if (A.pose.alpha < 0.05) continue;
      for (let b = a + 1; b < cards.length; b++) {
        const B = cards[b];
        const total = A.mobility + B.mobility;
        if (total < 1e-3 || B.pose.alpha < 0.05) continue;
        const wa = A.pose.width;
        const wb = B.pose.width;
        sepDelta.subVectors(B.pose.pos, A.pose.pos);
        const distance = sepDelta.length();
        // Sphères englobantes : loin, rien à faire
        if (distance >= (wa + wb) * (HALF_DIAGONAL + SEPARATION_MARGIN)) continue;
        sepDepth = Infinity;
        if (distance > 1e-5) overlapAlong(A, B, sepAxis.copy(sepDelta).divideScalar(distance));
        else sepBest.set(0, 0, a % 2 ? 1 : -1);
        overlapAlong(A, B, A.normal);
        overlapAlong(A, B, B.normal);
        overlapAlong(A, B, sepAxis.copy(A.axisU).normalize());
        overlapAlong(A, B, sepAxis.copy(A.axisV).normalize());
        overlapAlong(A, B, sepAxis.copy(B.axisU).normalize());
        overlapAlong(A, B, sepAxis.copy(B.axisV).normalize());
        // Un axe les sépare : elles ne se touchent pas
        if (sepDepth <= 0) continue;
        const push = sepDepth * stiffness;
        // Part de chacune bornée par sa mobilité : une lettre presque posée contre une lettre posée ne
        // prend presque plus rien (sinon tout l'écart, puis plus rien d'un coup : saut à l'atterrissage)
        const share = push / Math.max(total, 1);
        A.pose.pos.addScaledVector(sepBest, -share * A.mobility);
        B.pose.pos.addScaledVector(sepBest, share * B.mobility);
      }
    }
  }
  for (const card of cards) card.sep.subVectors(card.pose.pos, card.base);
}

const CONFETTI_COLORS = ['#FBF7EE', '#FBF7EE', '#FBF7EE', '#D7263D', '#2443C9', '#C9B8FF', '#9FE6C8'];

export default function CardsScene({ events, revealForm }: Pick<StageProps, 'events' | 'revealForm'>) {
  const quality = useLab((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const cameraRef = useRef(camera);
  const sizeRef = useRef(size);
  useEffect(() => {
    cameraRef.current = camera;
    sizeRef.current = size;
  }, [camera, size]);

  const root = useRef<THREE.Group>(null);

  // Atlas des faces : redessiné une fois la police display et les images du jeu chargées
  const atlas = useMemo(() => {
    const canvas = document.createElement('canvas');
    const inkCanvas = document.createElement('canvas');
    drawAtlas(canvas, preset.cardsCell, inkCanvas);
    const make = (source: HTMLCanvasElement, srgb: boolean) => {
      const texture = new THREE.CanvasTexture(source);
      if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = true;
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.anisotropy = gl.capabilities.getMaxAnisotropy();
      return texture;
    };
    // Relief du dos : normale plate en attendant l'image du modèle
    const flatNormal = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
    flatNormal.needsUpdate = true;
    return { canvas, inkCanvas, texture: make(canvas, true), ink: make(inkCanvas, false), flatNormal };
  }, [preset.cardsCell, gl]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uHalf: { value: new THREE.Vector2(HALF_W, HALF_H) },
      uThick: { value: 0.006 },
      uAtlas: { value: atlas.texture as THREE.Texture },
      uInk: { value: atlas.ink as THREE.Texture },
      uBackNormal: { value: atlas.flatNormal as THREE.Texture },
      uBackRelief: { value: 0.6 },
      uGrid: { value: new THREE.Vector2(ATLAS_COLUMNS, ATLAS_ROWS) },
      uTexel: { value: new THREE.Vector2(1.5 / atlas.canvas.width, 1.5 / atlas.canvas.height) },
      uBackCell: { value: BACK_CELL },
      uRadius: { value: CARD_RADIUS },
      uAspect: { value: CARD_ASPECT },
      uTheme: { value: 0 },
      uBlur: { value: 0 },
      uLinen: { value: 0.12 },
      uLinenScale: { value: 150 },
      uPaperRough: { value: 0.42 },
      uInkRough: { value: 0.82 },
      uVarnish: { value: 0.35 },
      uSelfLight: { value: 0.2 },
      uEdgeColor: { value: new THREE.Color('#1F0D7B') },
    }),
    [atlas],
  );

  useEffect(() => {
    let cancelled = false;
    let backNormal: THREE.Texture | null = null;
    void Promise.all([loadCardFont(), loadCardImages()]).then(([, images]) => {
      if (cancelled) return;
      drawAtlas(atlas.canvas, preset.cardsCell, atlas.inkCanvas, images);
      atlas.texture.needsUpdate = true;
      atlas.ink.needsUpdate = true;
      // Envoi au GPU tout de suite (mipmaps compris), pas à l'éclatement du ballon : 50 ms d'image
      gl.initTexture(atlas.texture);
      gl.initTexture(atlas.ink);
      if (images.backNormal) {
        // Lue telle quelle (v vers le bas, comme le glTF) : pas de retournement
        backNormal = new THREE.Texture(images.backNormal);
        backNormal.flipY = false;
        backNormal.colorSpace = THREE.NoColorSpace;
        backNormal.generateMipmaps = true;
        backNormal.minFilter = THREE.LinearMipmapLinearFilter;
        backNormal.anisotropy = gl.capabilities.getMaxAnisotropy();
        backNormal.needsUpdate = true;
        uniforms.uBackNormal.value = backNormal;
        gl.initTexture(backNormal);
      }
    });
    return () => {
      cancelled = true;
      atlas.texture.dispose();
      atlas.ink.dispose();
      atlas.flatNormal.dispose();
      backNormal?.dispose();
    };
  }, [atlas, uniforms, preset.cardsCell, gl]);

  // Cartes : lettres + figurantes ; échos (traînées) ; empreintes de la cascade ; confettis
  const extras = preset.cardsExtras;
  const trails = preset.cardsTrails;
  const stampCapacity = quality === 'high' ? 420 : quality === 'medium' ? 300 : 180;
  const confettiCount = preset.cardsConfetti;
  const meshes = useMemo(() => {
    const card = createCardGeometry(10, 14);
    const flat = createCardGeometry(1, 1);
    // Échos (traînées) : faces lues plus floues (flou de bouge)
    const cardMaterial = createCardMaterial(uniforms, true);
    const ghostMaterial = createCardMaterial({ ...uniforms, uBlur: { value: 2.6 } }, false);
    const stampMaterial = createCardMaterial(uniforms, false, false);
    const cards = createCardMesh(card, LETTERS + extras, cardMaterial);
    const ghosts = createCardMesh(card, (LETTERS + extras) * trails, ghostMaterial);
    const stamps = createCardMesh(flat, stampCapacity, stampMaterial);
    cards.mesh.renderOrder = -300;
    ghosts.mesh.renderOrder = -310;
    stamps.mesh.renderOrder = -320;
    // Ombres douces des lettres : portée sur la carte voisine, et tache au sol sous le mot
    const shadowGeometry = new THREE.PlaneGeometry(1, 1);
    const shadowCount = LETTERS * 2;
    const shadowOpacity = new THREE.InstancedBufferAttribute(new Float32Array(shadowCount), 1);
    const shadowSoft = new THREE.InstancedBufferAttribute(new Float32Array(shadowCount), 1);
    shadowOpacity.setUsage(THREE.DynamicDrawUsage);
    shadowSoft.setUsage(THREE.DynamicDrawUsage);
    shadowGeometry.setAttribute('aOpacity', shadowOpacity);
    shadowGeometry.setAttribute('aSoft', shadowSoft);
    const shadowMaterial = new THREE.ShaderMaterial({
      vertexShader: SHADOW_VERTEX,
      fragmentShader: SHADOW_FRAGMENT,
      uniforms: { uColor: { value: new THREE.Color('#2a1838') } },
      transparent: true,
      depthWrite: false,
    });
    const shadows = new THREE.InstancedMesh(shadowGeometry, shadowMaterial, shadowCount);
    shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    shadows.frustumCulled = false;
    shadows.renderOrder = -299;
    const diamond = new THREE.Shape();
    diamond.moveTo(0, 0.6);
    diamond.lineTo(0.36, 0);
    diamond.lineTo(0, -0.6);
    diamond.lineTo(-0.36, 0);
    diamond.closePath();
    const confettiGeometry = new THREE.ShapeGeometry(diamond);
    const confettiMaterial = new THREE.ShaderMaterial({
      vertexShader: CONFETTI_VERTEX,
      fragmentShader: CONFETTI_FRAGMENT,
      uniforms: { uAlpha: { value: 0 } },
      side: THREE.DoubleSide,
      transparent: true,
    });
    const confetti = new THREE.InstancedMesh(confettiGeometry, confettiMaterial, Math.max(confettiCount, 1));
    confetti.count = confettiCount;
    confetti.frustumCulled = false;
    confetti.renderOrder = -305;
    confetti.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const random = seededRandom(41);
    const color = new THREE.Color();
    for (let i = 0; i < confettiCount; i++) {
      confetti.setColorAt(i, color.set(CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)]));
    }
    card.dispose();
    flat.dispose();
    return {
      cards,
      ghosts,
      stamps,
      confetti,
      shadows: { mesh: shadows, opacity: shadowOpacity, soft: shadowSoft },
      materials: [cardMaterial, ghostMaterial, stampMaterial, confettiMaterial, shadowMaterial],
    };
  }, [uniforms, extras, trails, stampCapacity, confettiCount]);
  useEffect(
    () => () => {
      [meshes.cards.mesh, meshes.ghosts.mesh, meshes.stamps.mesh, meshes.shadows.mesh].forEach((mesh) => {
        mesh.geometry.dispose();
        mesh.dispose();
      });
      meshes.confetti.geometry.dispose();
      meshes.confetti.dispose();
      meshes.materials.forEach((material) => material.dispose());
    },
    [meshes],
  );

  // État des cartes (hors React)
  const cards = useMemo(() => {
    const random = seededRandom(7);
    const list: Card[] = [];
    for (let i = 0; i < LETTERS + extras; i++) {
      const letter = i < LETTERS ? i : -1;
      // Ordre des tirages inchangé (faces, graines, taille)
      const cell = letter >= 0 ? letter : extraCell(Math.floor(random() * EXTRA_COUNT));
      const seeds = Array.from({ length: 8 }, () => random());
      list.push({
        letter,
        cell,
        seeds,
        size: letter >= 0 ? 1 : 0.42 + random() * 0.3,
        orbit: seeds[1] * Math.PI * 2,
        turn: new THREE.Vector3(seeds[0] * 6, seeds[1] * 6, seeds[2] * 6),
        pose: createPose(),
        history: Array.from({ length: Math.max(trails, 1) * TRAIL_STEP + 2 }, () => ({
          pos: new THREE.Vector3(),
          quat: new THREE.Quaternion(),
          width: 0,
          time: 0,
        })),
        hover: 0,
        aligned: 0,
        flipAt: -1,
        arrived: false,
        dealt: false,
        offset: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        sep: new THREE.Vector3(),
        mobility: 1,
        prevMobility: 1,
        base: new THREE.Vector3(),
        axisU: new THREE.Vector3(),
        axisV: new THREE.Vector3(),
        normal: new THREE.Vector3(),
      });
    }
    meshes.cards.attributes.cell.array.set(list.map((card) => card.cell));
    meshes.cards.attributes.phase.array.set(list.map((card) => card.seeds[7]));
    for (let k = 0; k < trails; k++) {
      list.forEach((card, i) => {
        meshes.ghosts.attributes.cell.array[k * list.length + i] = card.cell;
        meshes.ghosts.attributes.phase.array[k * list.length + i] = card.seeds[7];
      });
    }
    meshes.cards.attributes.cell.needsUpdate = true;
    meshes.ghosts.attributes.cell.needsUpdate = true;
    return list;
  }, [extras, trails, meshes]);

  /** Empreintes de la cascade (tampon circulaire). */
  const stamps = useMemo(
    () => ({
      pos: new Float32Array(stampCapacity * 3),
      quat: new Float32Array(stampCapacity * 4),
      width: new Float32Array(stampCapacity),
      born: new Float32Array(stampCapacity).fill(-100),
      next: 0,
    }),
    [stampCapacity],
  );

  const sim = useRef({
    time: 0,
    phase: 'idle' as Phase,
    introAt: -1,
    /** T3 : les cartes jaillissent du ballon éclaté (sinon, saut : elles montent du bas). */
    viaTunnel: false,
    /** Ballon reformé en remontant : les cartes y retournent, puis tout se réinitialise. */
    outroAt: -1,
    from: new THREE.Vector3(),
    fromR: 0.5,
    lastP: 0,
    /** Progression lissée suivie par les cartes, et sa valeur à l'image précédente. */
    scrub: 0,
    lastScrub: 0,
    restK: 0,
    revealedByUs: false,
    hoverIndex: -1,
    pointer: { x: -1, y: -1 },
    dragIndex: -1,
    dragging: false,
    dragFrom: { x: 0, y: 0 },
    dragWorld: new THREE.Vector3(),
    suppressClick: false,
    waveAt: -10,
    shuffleAt: -1,
    shufflePerm: [0, 1, 2, 3, 4, 5, 6],
    riffled: false,
    cascadeAt: -1,
    falling: CARD_LETTERS.map((): Falling => ({ launched: false, done: false, x: 0, y: 0, vx: 0, vy: 0, lastStamp: 0 })),
    returnAt: -1,
    stampFadeAt: -1,
    historyAt: 0,
    historyIndex: 0,
  });

  // Le curseur annonce le geste : « Retourner » au survol d'une carte lettre, main fermée en la tirant
  const setCursor = (value: 'hover' | 'drag' | null) => {
    const cursor = useCursor.getState();
    cursor.setGrip(value === 'drag' ? 'card' : cursor.grip === 'card' ? null : cursor.grip);
    if (value === 'hover') cursor.setTarget('card');
    else if (cursor.target === 'card') cursor.setTarget(null);
  };

  const reset = () => {
    const s = sim.current;
    s.phase = 'idle';
    s.introAt = -1;
    s.outroAt = -1;
    s.restK = 0;
    s.revealedByUs = false;
    s.hoverIndex = -1;
    s.dragIndex = -1;
    s.dragging = false;
    s.shuffleAt = -1;
    s.cascadeAt = -1;
    s.returnAt = -1;
    s.stampFadeAt = -1;
    s.waveAt = -10;
    stamps.born.fill(-100);
    cards.forEach((card) => {
      card.hover = 0;
      card.aligned = 0;
      card.flipAt = -1;
      card.arrived = false;
      card.offset.set(0, 0, 0);
      card.velocity.set(0, 0, 0);
      card.sep.set(0, 0, 0);
    });
    resetCardsRuntime();
    setCursor(null);
  };

  useEffect(
    () => () => {
      resetCardsRuntime();
      const cursor = useCursor.getState();
      if (cursor.target === 'card') cursor.setTarget(null);
      if (cursor.grip === 'card') cursor.setGrip(null);
    },
    [],
  );

  // Formulaire : focus = vague, envoi réussi = cascade du Solitaire
  useEffect(
    () =>
      events.subscribe((event) => {
        const s = sim.current;
        if (useLab.getState().reducedMotion) return;
        if (event.type === 'focus' && s.time - s.waveAt > 0.7) s.waveAt = s.time;
        if (event.type === 'submitSuccess' && s.cascadeAt < 0) {
          s.cascadeAt = s.time;
          s.returnAt = -1;
          s.stampFadeAt = -1;
          s.falling.forEach((falling) => {
            falling.launched = false;
            falling.done = false;
          });
          playWhee();
        }
      }),
    [events],
  );

  /** Point du plan z = `z` sous le pointeur (px CSS). */
  const pointerToWorld = (clientX: number, clientY: number, z: number, target: THREE.Vector3) => {
    const cam = cameraRef.current;
    const { width, height } = sizeRef.current;
    ndc.set((clientX / width) * 2 - 1, 1 - (clientY / height) * 2, 0.5).unproject(cam);
    tmpVec2.copy(ndc).sub(cam.position).normalize();
    const t = (z - cam.position.z) / tmpVec2.z;
    return target.copy(tmpVec2).multiplyScalar(t).add(cam.position);
  };

  /** Carte lettre sous le pointeur (px CSS), ou -1. */
  const hitCard = (x: number, y: number) => {
    let found = -1;
    let best = Infinity;
    cardsRuntime.cards.forEach((card, i) => {
      if (!card.visible) return;
      const dx = x - card.x;
      const dy = y - card.y;
      const cos = Math.cos(-card.angle);
      const sin = Math.sin(-card.angle);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      if (Math.abs(lx) <= card.hw && Math.abs(ly) <= card.hh) {
        const distance = dx * dx + dy * dy;
        if (distance < best) {
          best = distance;
          found = i;
        }
      }
    });
    return found;
  };

  /** Le mot existe (rassemblé ou rangé) et rien d'autre ne le pilote. */
  const interactive = () => {
    const s = sim.current;
    const t = useTuning.getState().cards;
    return (
      s.phase === 'live' &&
      !useLab.getState().reducedMotion &&
      s.cascadeAt < 0 &&
      (stageProgress.cards.current >= t.gatherEnd || s.restK > 0.5)
    );
  };

  // Survol, clic (tour de magie), glisser (ressort), double-clic (battage)
  useEffect(() => {
    const s = sim.current;
    const onMove = (event: PointerEvent) => {
      s.pointer.x = event.clientX;
      s.pointer.y = event.clientY;
      if (s.dragIndex >= 0) {
        if (!s.dragging && Math.hypot(event.clientX - s.dragFrom.x, event.clientY - s.dragFrom.y) > 6) {
          s.dragging = true;
          s.suppressClick = true;
          setCursor('drag');
        }
        if (s.dragging) pointerToWorld(event.clientX, event.clientY, 0.4, s.dragWorld);
        return;
      }
      if (event.pointerType === 'touch') return;
      const index = interactive() && !overInterface(event.target) ? hitCard(event.clientX, event.clientY) : -1;
      if (index !== s.hoverIndex) {
        s.hoverIndex = index;
        setCursor(index >= 0 ? 'hover' : null);
      }
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType === 'touch' || overInterface(event.target) || !interactive()) return;
      const index = hitCard(event.clientX, event.clientY);
      if (index < 0) return;
      event.preventDefault();
      s.dragIndex = index;
      s.dragging = false;
      s.dragFrom.x = event.clientX;
      s.dragFrom.y = event.clientY;
    };
    const onUp = () => {
      if (s.dragIndex < 0) return;
      s.dragIndex = -1;
      s.dragging = false;
      setCursor(s.hoverIndex >= 0 ? 'hover' : null);
    };
    const onClick = (event: MouseEvent) => {
      if (s.suppressClick) {
        s.suppressClick = false;
        return;
      }
      if (overInterface(event.target) || !interactive() || s.shuffleAt >= 0) return;
      const index = hitCard(event.clientX, event.clientY);
      if (index < 0 || cards[index].flipAt >= 0) return;
      cards[index].flipAt = s.time;
      playFlick(1.3);
    };
    const onDouble = (event: MouseEvent) => {
      if (overInterface(event.target) || !interactive() || s.shuffleAt >= 0) return;
      if (hitCard(event.clientX, event.clientY) < 0) return;
      // Battage : les tours lancés par les deux clics s'effacent, l'ordre du paquet est tiré au sort
      cards.forEach((card) => (card.flipAt = -1));
      s.shuffleAt = s.time;
      s.riffled = false;
      cards.forEach((card) => (card.dealt = false));
      const random = seededRandom(Math.floor(s.time * 1000));
      s.shufflePerm = [0, 1, 2, 3, 4, 5, 6].sort(() => random() - 0.5);
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('click', onClick);
    window.addEventListener('dblclick', onDouble);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('click', onClick);
      window.removeEventListener('dblclick', onDouble);
    };
    // pointerToWorld, hitCard, interactive : lisent des refs
  }, [cards]);

  useFrame((state, delta) => {
    const g = root.current;
    if (!g) return;
    const s = sim.current;
    const t = useTuning.getState().cards;
    const reduced = useLab.getState().reducedMotion;
    const u = universeRuntime;
    const p = stageProgress.cards.current;

    const dt = Math.min(delta, 1 / 30);
    s.time += dt;
    const time = s.time;
    // Ballon reformé (on remonte avant l'explosion) : les cartes y retournent, puis tout se réinitialise
    if (s.phase === 'live' && !u.popped && s.outroAt < 0) s.outroAt = time;
    if (s.outroAt >= 0 && u.popped) {
      s.outroAt = -1;
      s.introAt = time;
    }
    if (s.outroAt >= 0 && time - s.outroAt > OUTRO_DURATION) reset();
    g.visible = s.phase !== 'idle' || u.popped;
    if (!g.visible) {
      cardsRuntime.cards.forEach((card) => (card.visible = false));
      return;
    }

    uniforms.uTime.value = reduced ? 0 : time;
    uniforms.uTheme.value = flaskRuntime.theme;
    uniforms.uThick.value = t.thickness;
    uniforms.uLinen.value = t.linen;
    uniforms.uLinenScale.value = t.linenScale;
    uniforms.uPaperRough.value = t.paperRough;
    uniforms.uInkRough.value = t.inkRough;
    uniforms.uVarnish.value = t.varnish;
    uniforms.uSelfLight.value = t.selfLight;
    uniforms.uBackRelief.value = t.backRelief;
    uniforms.uEdgeColor.value.set(t.edge);

    const { aspect, tanHalfFov, distance, targetY } = viewRuntime;
    const halfH = distance * tanHalfFov;
    const halfW = halfH * aspect;
    const pxPerUnit = state.size.height / (2 * halfH);
    const narrow = aspect < 0.95;

    // T3 : l'explosion du ballon projette les cartes (saut : elles montent du bas)
    if (s.phase === 'idle' && u.popped) {
      s.phase = 'live';
      s.introAt = time;
      s.outroAt = -1;
      s.viaTunnel = !reduced && !u.burst.instant;
      s.from.set(u.burst.x, u.burst.y, u.burst.z);
      s.fromR = u.burst.radius;
      s.lastP = p;
      cards.forEach((card) => (card.arrived = p >= t.gatherEnd));
    }
    const burstIn = s.viaTunnel;
    const introK = s.introAt < 0 ? 0 : clamp01((time - s.introAt) / (reduced ? 0.6 : burstIn ? BURST_DURATION : 1.35));
    // Jaillissement : ralenti au départ (prise de vue à haute vitesse), puis vol jusqu'au tourbillon
    const outro = s.outroAt < 0 ? 1 : 1 - easeInCubic(clamp01((time - s.outroAt) / OUTRO_DURATION));
    const introE = (burstIn ? easeInOutCubic(introK) : easeOutCubic(introK)) * outro;
    // Opacité : d'emblée au jaillissement (les cartes sortent du ballon), en fondu sinon
    const appear = (burstIn ? clamp01(introK * 6) : easeOutCubic(introK)) * (burstIn ? Math.min(1, outro * 3) : outro);

    // Progression lissée pour la chorégraphie : un saut (lien, clavier) passe tel quel
    if (s.phase !== 'live' || reduced || Math.abs(p - s.scrub) > 0.12) s.scrub = p;
    else s.scrub += (p - s.scrub) * (1 - Math.exp(-dt * t.scrub));
    const ps = s.scrub;

    // Formulaire : sous le mot une fois l'alignement fini (mouvement réduit compris : le mot y est
    // déjà formé) ; en remontant, il se cache (sauf focus)
    const contact = useContactForm.getState();
    if (s.phase === 'live') {
      if (!contact.formRevealed && p >= t.formAt) {
        s.revealedByUs = true;
        revealForm();
      } else if (contact.formRevealed && s.revealedByUs && p < t.formAt - 0.06) {
        const focused = document.activeElement?.closest('.contact-panel');
        if (!focused) {
          s.revealedByUs = false;
          contact.hideForm();
        }
      }
    }
    const restTarget = useContactForm.getState().formRevealed ? 1 : 0;
    s.restK = reduced ? restTarget : s.restK + (restTarget - s.restK) * (1 - Math.exp(-dt * 3.2));
    const restE = easeInOutCubic(clamp01(s.restK));

    // Mise en page du mot : une ligne (CON / TACT sur écran étroit), diagonale montante puis alignée
    const lines = narrow ? 2 : 1;
    const perLine = narrow ? 4 : LETTERS;
    // Largeur du mot formé (arc à cartes chevauchées, inclinées) : elle borne la taille des cartes
    const maxWidth = (t.wordWidth * 2 * halfW) / ((perLine - 1) * (1 - t.overlap) + 1.1);
    const maxHeight = (t.wordHeight * (narrow ? 1.45 : 1) * 2 * halfH * CARD_ASPECT) / (lines === 2 ? 2.2 : 1);
    const cardW = Math.min(maxWidth, maxHeight);
    const cardH = cardW / CARD_ASPECT;
    const pitch = cardW * (1 + t.gap);
    const wordY = targetY + halfH * (narrow ? 0.06 : 0.04);

    // Rangement (formulaire affiché) : position fournie par le DOM
    const rest = cardsRuntime.rest;
    const restMode = rest.cardHeight > 0 ? rest.mode : 'away';
    let restX = 0;
    let restY = targetY + halfH + cardH * 1.4;
    let restW = cardW;
    if (restMode !== 'away') {
      // Au-delà du cran du contact, le mot monte avec le panneau
      const scrolled = Math.max(0, scrollRuntime.contact - 1) * state.size.height;
      pointerToWorld(rest.x, rest.y - scrolled, 0, tmpVec);
      restX = tmpVec.x;
      restY = tmpVec.y;
      restW = (rest.cardHeight * CARD_ASPECT) / pxPerUnit;
    }
    const restPitch = restW * (1 + t.gap);

    const gatherAll = reduced ? 1 : smoothstep(ps, t.chaosEnd, t.gatherEnd);
    const gatherSpan = (t.gatherEnd - t.chaosEnd) * t.gatherSpan;
    const alignSpan = (t.alignEnd - t.gatherEnd) * 0.7;
    const jumped = Math.abs(p - s.lastP) > 0.1;
    let allAligned = true;
    let wordCenterX = 0;
    let wordCenterY = 0;

    // Échos : un échantillon toutes les 35 ms
    const sampleHistory = time - s.historyAt > TRAIL_SAMPLE;
    if (sampleHistory) {
      s.historyAt = time;
      s.historyIndex = (s.historyIndex + 1) % cards[0].history.length;
    }

    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const pose = card.pose;
      const seeds = card.seeds;
      const isLetter = card.letter >= 0;

      // 1. Tourbillon (bruit en couches) : orbite, tangage, flexion. Angles intégrés image par image :
      // `time × vitesse` ferait bondir les figurantes dès que leur vitesse change au défilement
      const speed = t.vortexSpeed * (0.7 + seeds[0] * 0.6) * (isLetter ? 1 : mix(1, 0.4, gatherAll));
      card.orbit += dt * speed;
      const theta = card.orbit;
      const spread = isLetter ? 1 : mix(1, 1.45, gatherAll);
      const radius =
        t.vortex * halfH * (0.28 + seeds[2] * 0.72) * spread * (1 + 0.14 * Math.sin(time * 0.9 + seeds[3] * 6));
      const stretch = Math.min(Math.max(aspect, 0.8), 1.7);
      let cx = Math.cos(theta) * radius * stretch + organicNoise(time * 0.45, seeds[4] * 10) * 0.08 * halfW;
      let cy = wordY + Math.sin(theta) * radius * 0.7 + organicNoise(time * 0.5, seeds[5] * 10) * 0.07 * halfH;
      let cz = Math.sin(theta * 1.3 + seeds[6] * 6) * radius * 0.35 - (isLetter ? 0 : gatherAll * 0.8);
      // Jaillissement : les cartes tournoient fort, puis se calment dans le tourbillon
      const spin = t.spin * (isLetter ? 1 : mix(1, 0.45, gatherAll)) * (burstIn ? 1 + 2.6 * (1 - introE) : 1);
      card.turn.x += dt * spin * (seeds[3] - 0.5) * 2;
      card.turn.y += dt * spin * (seeds[4] - 0.3) * 1.6;
      card.turn.z += dt * spin * (seeds[5] - 0.5) * 0.8;
      quatFromEuler(tmpQuat, card.turn.x, card.turn.y, card.turn.z);
      let chaosWidth = cardW * (isLetter ? 0.9 : card.size);
      // Arrivée : du centre, au loin (le ballon), ou du bas
      if (!reduced && introE < 1) {
        if (burstIn) {
          // Du ballon éclaté vers la caméra (vol en cloche), puis dans le tourbillon
          const k = introE;
          cx = mix(s.from.x + (seeds[0] - 0.5) * s.fromR * 0.7, cx, k);
          cy = mix(s.from.y + (seeds[1] - 0.5) * s.fromR * 0.7, cy, k);
          cz = mix(s.from.z, cz, k) + Math.sin(Math.PI * k) * (0.9 + seeds[2] * 1.7);
          chaosWidth *= mix(0.32, 1, Math.min(1, k * 1.5));
        } else {
          cy -= (1 - introE) * halfH * 1.9;
        }
      }
      const chaosBend = t.flex * Math.sin(time * 2.6 + seeds[6] * 6);

      if (!isLetter) {
        // Figurantes : toujours en vol, elles s'écartent quand le mot se forme
        card.mobility = 1;
        pose.pos.set(cx, cy, cz);
        pose.quat.copy(tmpQuat);
        pose.width = chaosWidth;
        pose.bend = reduced ? 0 : chaosBend * 0.8;
        pose.flutter = reduced ? 0 : 0.5;
        pose.peel = 0;
        // Formulaire affiché : elles reculent et s'estompent derrière lui
        pose.pos.z -= restE * 1.2;
        pose.alpha = (reduced ? 0.9 : 1) * appear * mix(1, 0.5, restE);
        if (reduced) {
          // Mouvement réduit : posées autour du mot, immobiles (chacune à sa profondeur)
          const a = seeds[1] * Math.PI * 2;
          pose.pos.set(Math.cos(a) * halfW * 0.82, wordY + Math.sin(a) * halfH * 0.72, -0.8 - i * 0.03);
          quatFromEuler(pose.quat, 0, 0, (seeds[2] - 0.5) * 0.8);
        }
      } else {
        const index = card.letter;
        const line = narrow ? (index < CARD_BREAK ? 0 : 1) : 0;
        const inLine = narrow ? (line === 0 ? index : index - CARD_BREAK) : index;
        const count = narrow ? (line === 0 ? CARD_BREAK : LETTERS - CARD_BREAK) : LETTERS;
        const centered = inLine - (count - 1) / 2;
        const lineOffset = lines === 2 ? (line === 0 ? 0.6 : -0.6) * cardH * 1.08 : 0;
        const lineX = centered * pitch;
        const jitter = (seeds[5] - 0.5) * 0.06;

        // 2. Diagonale montante (cartes inclinées), puis 3. arc léger qui flotte en vague : il monte
        // vers la droite et se bombe, chaque carte garde son inclinaison, la suivante chevauche un peu
        // la précédente (posée devant elle)
        const diagX = lineX * 0.94;
        const diagY = wordY + lineOffset + centered * pitch * t.rise * (narrow ? 0.6 : 1) + jitter * cardH;
        const diagRot = t.tilt + jitter;
        const wave = reduced ? 0 : Math.sin(time * t.waveSpeed - index * 0.7);
        const span = count > 1 ? centered / ((count - 1) / 2) : 0;
        const arcPitch = cardW * (1 - t.overlap);
        const alignX = centered * arcPitch;
        const alignY =
          wordY + lineOffset + (span * 0.5 * t.arcRise + (1 - span * span) * t.arcBow + wave * t.wave) * cardH;
        // Pente de l'arc à cet endroit (inclinaison qui suit la courbe) + inclinaison propre à la carte
        const slope = ((t.arcRise / Math.max(count - 1, 1) - (4 * span * t.arcBow) / Math.max(count - 1, 1)) * cardH) / arcPitch;
        const alignRot =
          Math.atan(slope) * 0.4 +
          (seeds[6] - 0.5) * 2 * t.arcTilt +
          (reduced ? 0 : Math.sin(time * t.waveSpeed * 0.8 - index * 0.7 + 1) * 0.02);
        const alignZ = index * cardW * 0.014;

        const gStart = t.chaosEnd + (t.gatherEnd - t.chaosEnd - gatherSpan) * (index / (LETTERS - 1));
        const kg = reduced ? 1 : clamp01((ps - gStart) / gatherSpan);
        const aStart = t.gatherEnd + (t.alignEnd - t.gatherEnd - alignSpan) * (index / (LETTERS - 1));
        const ka = reduced ? 1 : clamp01((ps - aStart) / alignSpan);
        if (ka < 0.999) allAligned = false;

        // Traits d'impact à l'arrivée dans la diagonale (en avançant seulement)
        if (!reduced && kg >= 1 && !card.arrived && ps > s.lastScrub && !jumped && s.phase === 'live') {
          cardsRuntime.arrivals[index] += 1;
          playFlick(0.85 + index * 0.06);
        }
        card.arrived = kg >= 1 ? true : kg < 0.9 ? false : card.arrived;

        // Départ et arrivée à vitesse nulle (le dépassement reste) : plus d'arrachement au tourbillon ni
        // d'arrêt sec en profondeur
        const sg = smooth(kg);
        const eg = easeOutBack(sg, 1.5);
        card.mobility = 1 - sg;
        pose.pos.set(mix(cx, diagX, eg), mix(cy, diagY, eg), mix(cz, 0, sg) + Math.sin(Math.PI * sg) * cardH * 0.9);
        quatFromEuler(tmpQuat2, 0, 0, diagRot);
        pose.quat.copy(tmpQuat).slerp(tmpQuat2, sg);
        pose.width = mix(chaosWidth, cardW, sg);
        pose.bend = chaosBend * (1 - sg);
        pose.flutter = 0.6 * (1 - sg);

        const ea = easeInOutCubic(ka);
        pose.pos.x = mix(pose.pos.x, alignX, ea);
        pose.pos.y = mix(pose.pos.y, alignY, ea);
        pose.pos.z = mix(pose.pos.z, alignZ, ea);
        quatFromEuler(tmpQuat2, 0, 0, alignRot);
        pose.quat.slerp(tmpQuat2, ea);
        card.aligned = ea;

        // 4. Rangé au-dessus du formulaire (ou dans l'en-tête), ou parti vers le haut
        if (restE > 0) {
          const restWave = reduced ? 0 : Math.sin(time * t.waveSpeed - index * 0.7) * restW * 0.04;
          const tx = restMode === 'away' ? lineX : restX + (index - (LETTERS - 1) / 2) * restPitch;
          const ty = restMode === 'away' ? restY + lineOffset : restY + restWave;
          pose.pos.x = mix(pose.pos.x, tx, restE);
          pose.pos.y = mix(pose.pos.y, ty, restE);
          pose.pos.z = mix(pose.pos.z, 0, restE);
          pose.width = mix(pose.width, restMode === 'away' ? cardW : restW, restE);
        }
        pose.peel = 0;
        pose.alpha = reduced ? appear : Math.min(1, appear * 1.4) * (restMode === 'away' ? 1 - restE : 1);
        wordCenterX += pose.pos.x / LETTERS;
        wordCenterY += pose.pos.y / LETTERS;

        // Vague au focus d'un champ
        const lt = time - s.waveAt - index * 0.06;
        if (lt > 0 && lt < 0.5) {
          const bump = Math.sin((lt / 0.5) * Math.PI);
          pose.pos.y += bump * pose.width * 0.32;
          pose.quat.multiply(tmpQuat2.setFromAxisAngle(AXIS_Z, bump * 0.12));
        }

        // Glisser : ressort vers la main, puis retour à la place
        const target = s.dragging && s.dragIndex === i ? tmpVec2.copy(s.dragWorld).sub(pose.pos) : tmpVec2.set(0, 0, 0);
        card.velocity.addScaledVector(tmpVec.copy(target).sub(card.offset), t.stiffness * dt);
        card.velocity.multiplyScalar(Math.max(0, 1 - t.damping * dt));
        card.offset.addScaledVector(card.velocity, dt);
        if (reduced) card.offset.set(0, 0, 0);
        pose.pos.add(card.offset);
        if (card.offset.lengthSq() > 1e-6) {
          pose.quat.multiply(tmpQuat2.setFromAxisAngle(AXIS_Z, THREE.MathUtils.clamp(-card.velocity.x * 0.04, -0.5, 0.5)));
        }

        // Survol : soulevée, inclinée vers le curseur, coin corné
        const hovered = s.hoverIndex === index && !s.dragging;
        card.hover += ((hovered ? 1 : 0) - card.hover) * (1 - Math.exp(-dt * 9));
        if (card.hover > 0.001) {
          const screen = cardsRuntime.cards[index];
          const nx = screen.hw > 0 ? THREE.MathUtils.clamp((s.pointer.x - screen.x) / screen.hw, -1, 1) : 0;
          const ny = screen.hh > 0 ? THREE.MathUtils.clamp((s.pointer.y - screen.y) / screen.hh, -1, 1) : 0;
          pose.pos.z += t.hoverLift * cardH * card.hover;
          pose.width *= 1 + 0.06 * card.hover;
          quatFromEuler(tmpQuat2, ny * t.hoverTilt * 0.5 * card.hover, nx * t.hoverTilt * 0.6 * card.hover, 0);
          pose.quat.multiply(tmpQuat2);
          pose.peel = t.peel * card.hover;
        }

        // Clic : un tour complet façon tour de magie (petit saut)
        if (card.flipAt >= 0) {
          const k = clamp01((time - card.flipAt) / FLIP_TIME);
          pose.quat.multiply(tmpQuat2.setFromAxisAngle(AXIS_Y, Math.PI * 2 * easeInOutCubic(k)));
          pose.pos.z += Math.sin(Math.PI * k) * cardH * 0.7;
          pose.pos.y += Math.sin(Math.PI * k) * cardH * 0.12;
          if (k >= 1) card.flipAt = -1;
        }
      }
    }

    // Battage (double-clic) : paquet face cachée, deux moitiés qui se mêlent, puis la donne
    if (s.shuffleAt >= 0) {
      const k = (time - s.shuffleAt) / t.shuffle;
      if (k >= 1) s.shuffleAt = -1;
      else {
        if (k > 0.22 && !s.riffled) {
          s.riffled = true;
          playRiffle(0.55);
        }
        const deckX = wordCenterX;
        const deckY = wordCenterY;
        for (let i = 0; i < LETTERS; i++) {
          const card = cards[i];
          const pose = card.pose;
          const order = s.shufflePerm.indexOf(i);
          const slotPos = tmpVec.copy(pose.pos);
          tmpQuat2.copy(pose.quat);
          const slotWidth = pose.width;
          const deckZ = slotWidth * 0.6 + order * slotWidth * 0.012;
          quatFromEuler(tmpQuat, 0, Math.PI, (order - 3) * 0.02);
          if (k < 0.22) {
            const e = easeInOutCubic(k / 0.22);
            pose.pos.set(mix(slotPos.x, deckX, e), mix(slotPos.y, deckY, e), mix(slotPos.z, deckZ, e));
            pose.quat.copy(tmpQuat2).slerp(tmpQuat, e);
          } else if (k < 0.62) {
            const v = (k - 0.22) / 0.4;
            const side = order % 2 ? 1 : -1;
            const split = easeInOutCubic(clamp01(v / 0.35));
            const back = easeInOutCubic(clamp01((v - 0.42 - (order / LETTERS) * 0.4) / 0.12));
            const out = split * (1 - back);
            pose.pos.set(deckX + side * slotWidth * 0.7 * out, deckY - slotWidth * 0.08 * out, deckZ);
            pose.quat.copy(tmpQuat).multiply(tmpQuat2.setFromAxisAngle(AXIS_Z, -side * 0.2 * out));
            pose.bend = 0.55 * out * Math.sin(Math.PI * clamp01(v * 1.6));
          } else {
            const w = (k - 0.62) / 0.38;
            const kk = clamp01((w - (i / LETTERS) * 0.55) / 0.4);
            const e = easeInOutCubic(kk);
            pose.pos.set(
              mix(deckX, slotPos.x, e),
              mix(deckY, slotPos.y, e),
              mix(deckZ, slotPos.z, e) + Math.sin(Math.PI * kk) * slotWidth * 0.8,
            );
            pose.quat.copy(tmpQuat).slerp(tmpQuat2, e);
            if (kk >= 0.95 && !card.dealt) {
              card.dealt = true;
              playFlick(1.1 + i * 0.04);
            }
          }
        }
      }
    }

    // Cascade de victoire du Solitaire : les cartes partent une à une, rebondissent, laissent leur trace
    if (s.cascadeAt >= 0) {
      const floorBase = targetY - halfH * 0.985;
      let finished = true;
      for (let i = 0; i < LETTERS; i++) {
        const card = cards[i];
        const pose = card.pose;
        const falling = s.falling[i];
        const launchAt = s.cascadeAt + (LETTERS - 1 - i) * 0.42;
        if (!falling.launched) {
          if (time >= launchAt) {
            falling.launched = true;
            falling.x = pose.pos.x;
            falling.y = restMode === 'away' ? targetY + halfH + pose.width : pose.pos.y;
            const direction = i % 2 ? -1 : 1;
            falling.vx = direction * (0.45 + card.seeds[0] * 0.4) * halfW;
            falling.vy = (0.15 + card.seeds[1] * 0.45) * halfH;
            falling.lastStamp = -1;
          } else {
            finished = false;
            continue;
          }
        }
        if (falling.done) {
          // Sortie de l'écran : invisible à sa place jusqu'au retour
          pose.alpha = 0;
          continue;
        }
        {
          finished = false;
          const h = pose.width / CARD_ASPECT;
          const floor = floorBase + h / 2;
          falling.vy -= t.cascadeGravity * halfH * dt;
          falling.x += falling.vx * dt;
          falling.y += falling.vy * dt;
          if (falling.y < floor) {
            falling.y = floor;
            falling.vy = Math.abs(falling.vy) * t.cascadeBounce;
          }
          if (Math.abs(falling.x) > halfW * 1.05 + pose.width) falling.done = true;
          if (time - falling.lastStamp > 0.045) {
            falling.lastStamp = time;
            const n = stamps.next;
            stamps.pos.set([falling.x, falling.y, 0.15], n * 3);
            stamps.quat.set([0, 0, 0, 1], n * 4);
            stamps.width[n] = pose.width;
            stamps.born[n] = time;
            meshes.stamps.attributes.cell.array[n] = card.cell;
            stamps.next = (n + 1) % stampCapacity;
          }
        }
        pose.pos.set(falling.x, falling.y, 0.2);
        pose.quat.copy(IDENTITY);
        pose.bend = 0;
        pose.peel = 0;
        pose.alpha = 1;
      }
      if ((finished || time - s.cascadeAt > 8) && s.returnAt < 0) {
        s.returnAt = time;
        s.stampFadeAt = time;
      }
      if (s.returnAt >= 0) {
        // Les cartes reviennent à leur place (fondu, petit zoom)
        const k = clamp01((time - s.returnAt - 0.4) / 0.6);
        for (let i = 0; i < LETTERS; i++) {
          const pose = cards[i].pose;
          if (!s.falling[i].done) continue;
          pose.alpha = easeOutCubic(k) * (restMode === 'away' ? 1 - restE : 1);
          pose.width *= mix(0.6, 1, easeOutCubic(k));
        }
        if (k >= 1) s.cascadeAt = -1;
      }
      if (s.cascadeAt < 0) {
        // Poses recalculées à l'image suivante
        s.returnAt = -1;
      }
    }

    // Les cartes ne se traversent pas : écart le long de l'axe de plus petit recouvrement (centres,
    // normales, côtés), chacune selon sa mobilité (une lettre posée ne bouge plus, les figurantes
    // l'évitent). L'écart est gardé d'une image à l'autre et se relâche lentement : mouvement continu.
    separate(cards, reduced ? 1 : introE, reduced ? 1 : Math.exp(-dt * 0.6));

    // Écriture des instances : cartes, échos, empreintes
    const cardAttributes = meshes.cards.attributes;
    const ghostAttributes = meshes.ghosts.attributes;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const pose = card.pose;
      tmpScale.setScalar(pose.width);
      tmpMatrix.compose(pose.pos, pose.quat, tmpScale);
      meshes.cards.mesh.setMatrixAt(i, tmpMatrix);
      cardAttributes.bend.array[i] = pose.bend;
      cardAttributes.peel.array[i] = pose.peel;
      cardAttributes.flutter.array[i] = pose.flutter;
      cardAttributes.alpha.array[i] = pose.alpha;

      // Échos : poses récentes, visibles seulement quand la carte file
      if (sampleHistory) {
        const slot = card.history[s.historyIndex];
        slot.pos.copy(pose.pos);
        slot.quat.copy(pose.quat);
        slot.width = pose.width;
        slot.time = time;
      }
      for (let k = 0; k < trails; k++) {
        const past = pastPose(card.history, s.historyIndex, pose, time, time - (k + 1) * TRAIL_STEP * TRAIL_SAMPLE);
        // Déplacement et rotation depuis l'écho : une carte qui tourne sur place laisse aussi une trace
        const travel =
          past.width > 0 ? past.pos.distanceTo(pose.pos) / (pose.width * 0.6) + past.quat.angleTo(pose.quat) * 0.35 : 0;
        const index = k * cards.length + i;
        tmpScale.setScalar(past.width || pose.width);
        tmpMatrix.compose(past.pos, past.quat, tmpScale);
        meshes.ghosts.mesh.setMatrixAt(index, tmpMatrix);
        ghostAttributes.alpha.array[index] =
          reduced ? 0 : t.trail * clamp01(travel - 0.15) * (k === 0 ? 0.38 : 0.2) * pose.alpha;
        ghostAttributes.bend.array[index] = pose.bend;
        ghostAttributes.flutter.array[index] = pose.flutter;
        ghostAttributes.peel.array[index] = 0;
      }

      // Cartes lettres à l'écran (survol, traits d'impact, note)
      if (card.letter >= 0) {
        const screen = cardsRuntime.cards[card.letter];
        tmpVec.copy(pose.pos).project(state.camera);
        screen.x = (tmpVec.x * 0.5 + 0.5) * state.size.width;
        screen.y = (0.5 - tmpVec.y * 0.5) * state.size.height;
        tmpVec2.set(pose.width * HALF_W, 0, 0).applyQuaternion(pose.quat).add(pose.pos).project(state.camera);
        const rx = (tmpVec2.x * 0.5 + 0.5) * state.size.width - screen.x;
        const ry = (0.5 - tmpVec2.y * 0.5) * state.size.height - screen.y;
        screen.hw = Math.hypot(rx, ry);
        screen.angle = Math.atan2(ry, rx);
        tmpVec2.set(0, pose.width * HALF_H, 0).applyQuaternion(pose.quat).add(pose.pos).project(state.camera);
        screen.hh = Math.hypot(
          (tmpVec2.x * 0.5 + 0.5) * state.size.width - screen.x,
          (0.5 - tmpVec2.y * 0.5) * state.size.height - screen.y,
        );
        screen.visible = pose.alpha > 0.5;
        if (screen.visible) {
          const extent = Math.max(screen.hw, screen.hh);
          left = Math.min(left, screen.x - extent);
          right = Math.max(right, screen.x + extent);
          top = Math.min(top, screen.y - extent);
          bottom = Math.max(bottom, screen.y + extent);
        }
      }
    }
    meshes.cards.mesh.instanceMatrix.needsUpdate = true;
    flagUpdate(cardAttributes);
    if (trails > 0) {
      meshes.ghosts.mesh.instanceMatrix.needsUpdate = true;
      flagUpdate(ghostAttributes);
    }
    // Ombres douces des lettres : portée sur la carte d'à côté (lumière en haut à gauche ; une carte
    // soulevée au survol l'éloigne et l'étale), et tache au sol sous le mot formé
    const shadowMesh = meshes.shadows;
    const floorY = wordY + (narrow ? -0.6 * cardH * 1.08 : 0) - cardH * (0.8 + 0.5 * t.arcRise);
    for (let i = 0; i < LETTERS; i++) {
      const card = cards[i];
      const pose = card.pose;
      const lift = card.hover;
      const k = card.aligned * pose.alpha * (1 - restE * 0.7) * (s.cascadeAt >= 0 ? 0 : 1);
      const w = pose.width;
      const soft = w * (0.05 + lift * 0.05);
      tmpVec.set(w * (0.025 + lift * 0.03), -w * (0.045 + lift * 0.05), -w * 0.007 - lift * w * 0.2);
      tmpVec.applyQuaternion(pose.quat).add(pose.pos);
      tmpScale.set(w + soft * 2, w / CARD_ASPECT + soft * 2, 1);
      tmpMatrix.compose(tmpVec, pose.quat, tmpScale);
      shadowMesh.mesh.setMatrixAt(i, tmpMatrix);
      shadowMesh.opacity.array[i] = t.shadow * k * (1 - lift * 0.35);
      shadowMesh.soft.array[i] = soft;
      // Tache au sol (rangée du bas seulement sur écran étroit)
      const lower = !narrow || i >= CARD_BREAK;
      const g = LETTERS + i;
      const gs = w * 0.3;
      tmpVec.set(pose.pos.x + w * 0.05, floorY, -0.6);
      tmpScale.set(w * 0.85 + gs * 2, w * 0.22 + gs * 2, 1);
      tmpMatrix.compose(tmpVec, IDENTITY, tmpScale);
      shadowMesh.mesh.setMatrixAt(g, tmpMatrix);
      shadowMesh.opacity.array[g] = lower ? t.groundShadow * k * (1 - restE) * (1 - lift * 0.3) : 0;
      shadowMesh.soft.array[g] = gs;
    }
    shadowMesh.mesh.instanceMatrix.needsUpdate = true;
    shadowMesh.opacity.needsUpdate = true;
    shadowMesh.soft.needsUpdate = true;

    cardsRuntime.word.left = left;
    cardsRuntime.word.right = right;
    cardsRuntime.word.top = top;
    cardsRuntime.word.bottom = bottom;
    cardsRuntime.aligned = allAligned && s.restK < 0.05 && s.shuffleAt < 0 && s.cascadeAt < 0 && s.phase === 'live';

    // Empreintes : opaques, puis s'effacent au retour des cartes (ou après 6 s)
    const stampAttributes = meshes.stamps.attributes;
    const fadeFrom = s.stampFadeAt >= 0 ? s.stampFadeAt : Infinity;
    for (let n = 0; n < stampCapacity; n++) {
      const born = stamps.born[n];
      const alive = born > 0 && time - born < 9;
      let alpha = 0;
      if (alive) {
        alpha = 1 - smoothstep(time, Math.min(fadeFrom, born + 5), Math.min(fadeFrom, born + 5) + 1.2);
        tmpVec.fromArray(stamps.pos, n * 3);
        tmpQuat.fromArray(stamps.quat, n * 4);
        tmpScale.setScalar(stamps.width[n]);
        tmpMatrix.compose(tmpVec, tmpQuat, tmpScale);
      } else {
        tmpMatrix.makeScale(0, 0, 0);
      }
      meshes.stamps.mesh.setMatrixAt(n, tmpMatrix);
      stampAttributes.alpha.array[n] = alpha;
    }
    meshes.stamps.mesh.instanceMatrix.needsUpdate = true;
    stampAttributes.alpha.needsUpdate = true;
    stampAttributes.cell.needsUpdate = true;

    // Confettis : losanges de papier qui tombent en papillonnant
    const confettiMesh = meshes.confetti;
    const random = seededRandom(97);
    const span = 2.3 * halfH;
    const ct = reduced ? 0 : time;
    for (let n = 0; n < confettiCount; n++) {
      const r1 = random();
      const r2 = random();
      const r3 = random();
      const r4 = random();
      const fall = (0.05 + 0.07 * r2) * halfH;
      const x = (r1 * 2 - 1) * halfW * 1.1 + Math.sin(ct * 0.7 + r3 * 6) * 0.05 * halfW;
      const y = targetY + halfH * 1.15 - (((ct * fall + r2 * span) % span) + span) % span;
      const z = (r4 - 0.5) * 1.4 - 0.3;
      tmpVec.set(x, y, z);
      quatFromEuler(tmpQuat, ct * (1 + r3) * 2 + r1 * 6, ct * 1.3 * r4 + r2 * 6, r3 * 6);
      tmpScale.setScalar((0.016 + 0.014 * r3) * 2 * halfH);
      tmpMatrix.compose(tmpVec, tmpQuat, tmpScale);
      confettiMesh.setMatrixAt(n, tmpMatrix);
    }
    confettiMesh.instanceMatrix.needsUpdate = true;
    (confettiMesh.material as THREE.ShaderMaterial).uniforms.uAlpha.value = appear * introE * mix(0.95, 0.45, restE);

    s.lastP = p;
    s.lastScrub = ps;
  }, -1);

  return (
    <group ref={root} visible={false} userData={{ precompile: true }}>
      <primitive object={meshes.stamps.mesh} />
      <primitive object={meshes.ghosts.mesh} visible={trails > 0} />
      <primitive object={meshes.confetti} />
      <primitive object={meshes.cards.mesh} />
      <primitive object={meshes.shadows.mesh} />
    </group>
  );
}
