import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { seededRandom } from '@/lib/math';
import type { BizarreTuning } from '../config';
import { NECK_GAP, pathPoint, type TunnelTuning } from './path';
import {
  BLACKHOLE_FS,
  BLACKHOLE_VS,
  COMET_FS,
  COMET_VS,
  CRAFT_FS,
  CRAFT_VS,
  PLANET_FS,
  PLANET_VS,
  RING_PLANET_FS,
  RING_PLANET_VS,
  ROCK_FS,
  ROCK_VS,
  SHELL_FS,
  SHELL_VS,
  ENGINE_GLOW_FS,
  ENGINE_GLOW_VS,
  STARSHIP_FS,
  STARSHIP_VS,
} from './spaceShaders';
import { STARSHIP_MODEL } from './starship.constants';

// Objets de l'espace qui défilent autour de la caméra du tunnel de la fin (2026-12-25, demandé : « des
// éléments de l'espace qui passent tout autour de nous au fur et à mesure du scroll ») : géante gazeuse à
// anneau (elle grandit à droite jusqu'au bout), monde océanique et ses nuages, monde de lave, lune
// cratérisée, deux satellites, une sonde, une station en anneau aux hublots allumés, un amas d'astéroïdes,
// une comète au loin. Posés le long de la trajectoire (`pathPoint`, écart en unités dans le repère de la
// marche : droite, haut), hors des anneaux ; en portrait, écarts horizontaux resserrés, verticaux élargis,
// tailles réduites. Tout est procédural (shaders `spaceShaders.ts`), rien n'est téléchargé. Solides :
// mélange normal, écrivent la profondeur (anneaux et poussière du tunnel testés contre elle) ; ordre de
// rendu après les étoiles et la lumière du bout (ils les cachent), avant les anneaux. Rotations sur une
// horloge propre (vitesse réglable, intégrée), arrêtées au gel et en mouvement réduit.

export type SpaceTuning = BizarreTuning['space'];

const UP = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const WHITE_LIGHT = new THREE.Color(1, 0.97, 0.96);
// Planètes, puis leurs halos et l'anneau, puis engins et astéroïdes (fondus par-dessus l'anneau), puis comète
const ORDER_SOLID = -700;
const ORDER_GLOW = -650;
const ORDER_RING = -640;
const ORDER_SMALL = -600;
const ORDER_COMET = -590;

type PlanetSpec = {
  /** 0 géante gazeuse, 1 monde océanique, 2 lune cratérisée, 3 monde désertique (type Mars). */
  kind: 0 | 1 | 2 | 3;
  /** Profondeur sur la trajectoire, écart (droite, haut), rayon (unités). */
  s: number;
  x: number;
  y: number;
  radius: number;
  /** Axe penché vers la caméra puis tourné dans le plan de l'écran (°). */
  tilt: [number, number];
  /** Rotation propre (rad/s), nuages (rad/s, monde océanique). */
  spin: number;
  clouds?: number;
  colors: [string, string, string];
  /** Atmosphère : couleur, intensité ; rayon du halo en rayons (0 : sans halo). */
  atmo: [string, number];
  shell: number;
  seed: number;
  /** Distance (unités) où elle est pleine, où elle n'est pas encore là : elle sort du lointain. */
  fade: [number, number];
  ring?: { inner: number; outer: number; opacity: number; a: string; b: string };
};

// Caméra du tunnel : de -3,5 (début du zoom) à 26 (bas de la page). Un objet d'écart (x, y) sort du cadre
// (paysage) vers min(|x| / 0,48, |y| / 0,27) unités devant elle : les engins et la lune passent tour à tour,
// la géante (au fond, en bas à droite) et le monde océanique (en haut à gauche) grandissent jusqu'au bout.
const PLANETS: PlanetSpec[] = [
  {
    kind: 0,
    s: 62,
    x: 13,
    y: -5.5,
    radius: 5.5,
    tilt: [22, 28],
    spin: 0.05,
    colors: ['#e2d2b2', '#a9865f', '#efe3cb'],
    atmo: ['#e9d8b8', 0.18],
    shell: 1.05,
    seed: 3.7,
    ring: { inner: 1.25, outer: 2.3, opacity: 1, a: '#cdbfa5', b: '#7f786d' },
    fade: [74, 96],
  },
  {
    kind: 1,
    s: 46,
    x: -9,
    y: 4.4,
    radius: 2.8,
    tilt: [18, 20],
    spin: 0.04,
    clouds: 0.015,
    colors: ['#071a3a', '#2e3b22', '#b38d5f'],
    atmo: ['#5f9ff0', 0.85],
    shell: 1.06,
    seed: 11.2,
    fade: [40, 54],
  },
  { kind: 3, s: 31, x: 5, y: 3.2, radius: 0.95, tilt: [10, 30], spin: 0.07, colors: ['#93502e', '#4f3526', '#c98f5f'], atmo: ['#d8a07a', 0.3], shell: 1.04, seed: 23.5, fade: [26, 36] },
  { kind: 2, s: 13, x: -2.8, y: 1.6, radius: 0.45, tilt: [0, 12], spin: 0.03, colors: ['#8e8b86', '#4e4c48', '#000000'], atmo: ['#000000', 0], shell: 0, seed: 5.1, fade: [20, 28] },
];

/**
 * Décor du demi-tour (2026-12-25, demandé : « quand on tourne la caméra dans le tunnel ça fait trop vide,
 * ajoute des éléments de l'espace dans le fond, des planètes ou un trou noir, mais réaliste ») : posés dans
 * le repère de la caméra au bout du tunnel, en lacet `yaw` (part de π : 0 devant, 1 derrière, du côté où elle
 * pivote), hauteur `pitch` (°), à `distance` unités ; paraissent pendant le pivot (`look`). Une géante de
 * glace à anneau mince passe au milieu du demi-tour ; le trou noir (rayon de Schwarzschild `rs`, disque
 * incliné de `tilt`° vers l'objectif et tourné de `roll`° dans l'écran) arrive ensuite et reste dans le
 * champ, à droite, une fois retournée (portrait : plus près de l'axe, `yawPortrait`).
 */
const HOLE = { yaw: 0.925, yawPortrait: 0.985, pitch: 2, distance: 96, rs: 1.95, tilt: 10, roll: -17 };
const GIANT = { yaw: 0.5, yawPortrait: 0.5, pitch: -8, distance: 44 };
/**
 * Vaisseau du demi-tour (2026-12-26, demandé : « à la place du vaisseau à gauche du trou noir… lointain vers
 * le trou noir mais pour remplir la gauche de l'écran » ; modèle fourni, `STARSHIP_MODEL`) : croiseur de
 * `length` unités, loin (`distance`, le trou noir est à 96) à gauche une fois retournée (lacet au-delà de π),
 * un peu sous le regard (on voit son pont) ; nez vers la droite de la caméra retournée et vers le fond
 * (`heading`° : il file vers le trou noir), un peu relevé (`climb`°), roulis `roll`° (pont tourné vers nous) ;
 * portrait : plus court (champ étroit), sous le trou noir.
 */
const SHIP = {
  yaw: 1.098,
  yawPortrait: 1.022,
  pitch: -7,
  pitchPortrait: -8.5,
  distance: 80,
  distancePortrait: 80,
  length: 34,
  lengthPortrait: 16,
  heading: 32,
  climb: 3,
  roll: 18,
};
/** Tuyères du croiseur (repère du modèle : 1 unité de long, nez vers +x) : centres (y, z), rayon, plan arrière. */
const SHIP_ENGINES = { y: -0.052, z: 0.115, radius: 0.03, back: -0.4965, glow: 0.075 };
/**
 * Lumière du vaisseau : le soleil est presque derrière la caméra retournée (éclairé de face, il paraissait
 * plat) ; la lumière principale vient du disque du trou noir, à droite, en hauteur et un peu derrière lui
 * (`key` : droite, haut, fond de l'écran ; chaude, teintée par le jour au travers du latex comme le disque),
 * le soleil n'est qu'un appoint (`fill`, par le terme de contre-jour), ciel atténué (ombres profondes).
 */
const SHIP_LIGHT = { key: [0.8, 0.5, 0.3] as const, disk: 1.7, fill: 1.2, ambient: 0.2 };
const GIANT_SPEC: PlanetSpec = {
  kind: 0,
  s: 0,
  x: 0,
  y: 0,
  radius: 7.2,
  tilt: [14, -24],
  spin: 0.03,
  colors: ['#a3c9df', '#86b0cc', '#c9e2ee'],
  atmo: ['#a8d4f2', 0.55],
  shell: 1.05,
  seed: 41.3,
  ring: { inner: 1.55, outer: 2.05, opacity: 0.4, a: '#9aa5b0', b: '#454b52' },
  fade: [1e4, 2e4],
};

/** Engins et astéroïdes : pleins à 20 unités, pas encore là à 28. */
const SMALL_FADE: [number, number] = [20, 28];

type CraftKind = 'satellite' | 'probe' | 'station';
type CraftSpec = {
  kind: CraftKind;
  s: number;
  x: number;
  y: number;
  scale: number;
  /** Orientation de départ (°, dans le repère de la marche), axe de rotation propre et vitesse (rad/s). */
  euler: [number, number, number];
  axis: [number, number, number];
  speed: number;
};

const CRAFTS: CraftSpec[] = [
  { kind: 'satellite', s: 7, x: 2.4, y: -1.2, scale: 0.62, euler: [20, -35, 10], axis: [0.2, 1, 0.1], speed: 0.12 },
  { kind: 'probe', s: 18, x: -2.6, y: -1.5, scale: 0.75, euler: [-25, 40, -15], axis: [1, 0.3, 0.2], speed: 0.08 },
  { kind: 'satellite', s: 24, x: 2.8, y: 1.8, scale: 0.6, euler: [-10, 60, 25], axis: [0.3, 0.2, 1], speed: 0.1 },
  { kind: 'station', s: 33, x: -3.8, y: -2.2, scale: 1, euler: [55, 0, 20], axis: [0, 1, 0], speed: 0.15 },
];

/** Comète : départ (profondeur, écart), sens de la course (droite, haut, arrière), course, vitesse, queue. */
const COMET = { s: 46, x: 10, y: 7.5, dir: [-0.78, -0.3, 0.2] as const, travel: 10, speed: 0.11, tail: [0.72, 0.55, -0.2] as const, tailLength: 6, coma: 0.07, width: 0.55 };

/** Parties des engins (attribut `aPart`, lu par `CRAFT_FS`). */
const FOIL = 0;
const CELLS = 1;
const METAL = 2;
const WHITE = 3;
const LAMP = 4;
const HABITAT = 5;

function tag(geometry: THREE.BufferGeometry, part: number | ((index: number) => number)) {
  const count = geometry.getAttribute('position').count;
  const parts = new Float32Array(count);
  for (let i = 0; i < count; i++) parts[i] = typeof part === 'number' ? part : part(i);
  geometry.setAttribute('aPart', new THREE.BufferAttribute(parts, 1));
  return geometry;
}

const transform = new THREE.Matrix4();
const euler = new THREE.Euler();
function at(geometry: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
  return geometry.applyMatrix4(transform.makeRotationFromEuler(euler.set(rx, ry, rz, 'XYZ')).setPosition(x, y, z));
}

/** Panneau solaire à plat (cellules dessus, dos blanc dessous, tranche en métal). */
function panel(width: number, depth: number) {
  // Faces de BoxGeometry dans l'ordre +x, -x, +y, -y, +z, -z (4 sommets chacune)
  return tag(new THREE.BoxGeometry(width, 0.01, depth), (i) => (i >= 8 && i < 12 ? CELLS : i >= 12 && i < 16 ? WHITE : METAL));
}

const rod = (radius: number, length: number) => tag(new THREE.CylinderGeometry(radius, radius, length, 8), METAL);
const lamp = (size: number) => tag(new THREE.BoxGeometry(size, size, size), LAMP);

function merge(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts) ?? parts[0];
  for (const part of parts) if (part !== merged) part.dispose();
  return merged;
}

/** Satellite : corps en feuille d'or, antenne parabolique dessous, deux ailes de panneaux, feux au bout. */
function createSatellite() {
  return merge([
    tag(new THREE.BoxGeometry(0.26, 0.3, 0.26), FOIL),
    at(tag(new THREE.BoxGeometry(0.18, 0.06, 0.18), METAL), 0, 0.18, 0),
    at(tag(new THREE.CylinderGeometry(0.14, 0.02, 0.05, 28, 1, true), WHITE), 0, -0.18, 0, Math.PI),
    at(rod(0.008, 0.12), 0, -0.24, 0),
    at(rod(0.005, 0.26), 0.08, 0.33, 0.05),
    at(rod(0.012, 0.16), -0.21, 0, 0, 0, 0, Math.PI / 2),
    at(rod(0.012, 0.16), 0.21, 0, 0, 0, 0, Math.PI / 2),
    at(panel(0.5, 0.2), -0.54, 0, 0),
    at(panel(0.5, 0.2), 0.54, 0, 0),
    at(lamp(0.03), -0.81, 0, 0),
    at(lamp(0.03), 0.81, 0, 0),
  ]);
}

/** Sonde : corps hexagonal, grande parabole, perche à instruments, générateur, petits panneaux. */
function createProbe() {
  return merge([
    tag(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 6), FOIL),
    at(tag(new THREE.CylinderGeometry(0.44, 0.05, 0.11, 40, 1, true), WHITE), 0, 0.16, 0),
    at(tag(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 16), WHITE), 0, 0.105, 0),
    at(rod(0.01, 0.34), 0, 0.33, 0),
    at(tag(new THREE.BoxGeometry(0.05, 0.05, 0.05), METAL), 0, 0.5, 0),
    at(rod(0.007, 0.95), 0.62, -0.02, 0, 0, 0, Math.PI / 2),
    at(tag(new THREE.BoxGeometry(0.06, 0.04, 0.04), METAL), 1.1, -0.02, 0),
    at(rod(0.035, 0.24), -0.36, -0.05, 0.08, 0, 0, Math.PI / 2 - 0.3),
    at(panel(0.2, 0.46), 0, -0.13, 0.4),
    at(panel(0.2, 0.46), 0, -0.13, -0.4),
    at(lamp(0.025), 1.14, 0.02, 0),
  ]);
}

/** Station : anneau habité (hublots), trois rayons, moyeu, mât et ses panneaux, feux de position. */
function createStation() {
  const parts = [
    at(tag(new THREE.TorusGeometry(1, 0.085, 16, 120), HABITAT), 0, 0, 0, Math.PI / 2),
    tag(new THREE.CylinderGeometry(0.13, 0.13, 0.42, 20), METAL),
    at(tag(new THREE.CylinderGeometry(0.09, 0.13, 0.06, 20), WHITE), 0, 0.24, 0),
    at(tag(new THREE.CylinderGeometry(0.13, 0.09, 0.06, 20), WHITE), 0, -0.24, 0),
    rod(0.02, 1.3),
    at(panel(0.62, 0.2), 0.42, 0.62, 0),
    at(panel(0.62, 0.2), -0.42, 0.62, 0),
    at(panel(0.62, 0.2), 0.42, -0.62, 0),
    at(panel(0.62, 0.2), -0.42, -0.62, 0),
    at(lamp(0.04), -1.09, 0, 0),
    at(lamp(0.04), 1.09, 0, 0),
  ];
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    // Cylindre vertical couché (axe -x) puis tourné autour du moyeu
    parts.push(at(rod(0.022, 0.8), -Math.cos(a) * 0.52, 0, Math.sin(a) * 0.52, 0, a, Math.PI / 2));
  }
  return merge(parts);
}

/** Repère de la marche à la profondeur `s` : point, droite et haut de l'écran. */
const ahead = new THREE.Vector3();
const behind = new THREE.Vector3();
const tangent = new THREE.Vector3();
function pathFrame(s: number, t: TunnelTuning, point: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3) {
  pathPoint(s, t, point);
  pathPoint(s + 0.05, t, ahead);
  pathPoint(s - 0.05, t, behind);
  tangent.subVectors(ahead, behind).normalize();
  right.crossVectors(tangent, UP).normalize();
  up.crossVectors(right, tangent).normalize();
  return tangent;
}

const basis = new THREE.Matrix4();
const frameQuat = new THREE.Quaternion();
const localQuat = new THREE.Quaternion();
const backward = new THREE.Vector3();
/** Orientation dans le repère de la marche (droite, haut, arrière) puis rotation locale (°). */
function frameOrientation(right: THREE.Vector3, up: THREE.Vector3, forward: THREE.Vector3, deg: [number, number, number], target: THREE.Quaternion, order: THREE.EulerOrder = 'XYZ') {
  basis.makeBasis(right, up, backward.copy(forward).negate());
  frameQuat.setFromRotationMatrix(basis);
  const r = THREE.MathUtils.degToRad;
  localQuat.setFromEuler(euler.set(r(deg[0]), r(deg[1]), r(deg[2]), order));
  return target.copy(frameQuat).multiply(localQuat);
}

function shader(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: true,
    depthTest: true,
    toneMapped: false,
    ...extra,
  });
}

const additive = { depthWrite: false, blending: THREE.AdditiveBlending } as const;

/** Sphère des astéroïdes : icosaèdre fin, sommets partagés (normales lisses calculées dans le vertex shader). */
function rockGeometry() {
  const ico = new THREE.IcosahedronGeometry(1, 4);
  ico.deleteAttribute('normal');
  ico.deleteAttribute('uv');
  const merged = mergeVertices(ico);
  ico.dispose();
  return merged;
}
const rotation = new THREE.Matrix4();

type Planet = {
  spec: PlanetSpec;
  group: THREE.Group;
  body: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  shell: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> | null;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.ShaderMaterial> | null;
};

type Craft = { spec: CraftSpec; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; base: THREE.Quaternion; axis: THREE.Vector3 };

export interface SpaceFrame {
  delta: number;
  still: boolean;
  /** Apparition (étoiles allumées), arrivée au bout, teinte de la formule. */
  reveal: number;
  arrival: number;
  formula: THREE.Color;
  /**
   * Sortie : galaxie rosie (0 → 1) par le jour qui passe la membrane (sa teinte, linéaire) ; portée des
   * fondus (× : la caméra retournée revoit le chemin de l'aller, plus loin).
   */
  rose: number;
  membrane: THREE.Color;
  reach: number;
  /** Part du pivot (0 → 1) : le décor du demi-tour paraît. */
  look: number;
}

export class SpaceObjects {
  readonly group = new THREE.Group();
  /** Maillages liés pendant le rendu à vide (`TunnelWorld.warm`). */
  readonly meshes: THREE.Mesh[] = [];
  private key = '';
  /** Horloge des rotations (s × `spin`), arrêtée au gel et en mouvement réduit. */
  private clock = 0;
  private readonly shared = {
    uSunDir: { value: new THREE.Vector3(-0.85, 0.4, -0.35).normalize() },
    uSunColor: { value: new THREE.Color() },
    uAmbient: { value: new THREE.Color() },
    uEndPos: { value: new THREE.Vector3() },
    uEndColor: { value: new THREE.Color() },
    uReveal: { value: 0 },
    uTime: { value: 0 },
  };
  private readonly smallFade = { value: new THREE.Vector2(...SMALL_FADE) };
  /** Apparition du décor du demi-tour (étoiles × pivot). */
  private readonly backReveal = { value: 0 };
  private readonly hole: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private giant: Planet | null = null;
  private readonly sphere = new THREE.SphereGeometry(1, 96, 64);
  private readonly planets: Planet[] = [];
  private readonly crafts: Craft[] = [];
  private readonly craftGeometries: Record<CraftKind, THREE.BufferGeometry>;
  private readonly ship = new THREE.Group();
  private readonly shipLight = {
    uSunDir: { value: new THREE.Vector3() },
    uSunColor: { value: new THREE.Color() },
    uAmbient: { value: new THREE.Color() },
    uEndPos: { value: new THREE.Vector3() },
    uEndColor: { value: new THREE.Color() },
  };
  private readonly shipBase = new THREE.Quaternion();
  /**
   * Croiseur (GLB) : chargé après l'arrivée (`loadShip`), compilé pour la cible du tunnel, textures envoyées,
   * puis montré (`TunnelWorld.prepareShip`). États : `idle` → `loading` → `loaded` → `compiling` → `compiled`
   * → `ready` (ou `failed` : rien à la place).
   */
  shipState: 'idle' | 'loading' | 'loaded' | 'compiling' | 'compiled' | 'ready' | 'failed' = 'idle';
  shipModel: THREE.Object3D | null = null;
  readonly shipTextures: THREE.Texture[] = [];
  /** Pièces du croiseur (coque, lueur des tuyères), rendues à vide une à une avant qu'il paraisse. */
  readonly shipMeshes: THREE.Mesh[] = [];
  private disposed = false;
  private readonly rocks: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly rockShape = rockGeometry();
  private readonly comet: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly cometStart = new THREE.Vector3();
  private readonly cometDir = new THREE.Vector3();
  private readonly scratch = { point: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), color: new THREE.Color(), tint: new THREE.Color() };

  constructor() {
    const s = this.shared;
    for (const spec of [...PLANETS, GIANT_SPEC]) {
      const back = spec === GIANT_SPEC;
      const group = new THREE.Group();
      const ringOn = !!spec.ring;
      const body = new THREE.Mesh(
        this.sphere,
        shader(PLANET_VS, PLANET_FS, {
          ...s,
          uReveal: back ? this.backReveal : s.uReveal,
          uColA: { value: new THREE.Color(spec.colors[0]) },
          uColB: { value: new THREE.Color(spec.colors[1]) },
          uColC: { value: new THREE.Color(spec.colors[2]) },
          uAtmo: { value: new THREE.Vector4() },
          uSeed: { value: spec.seed },
          uCenter: { value: new THREE.Vector3() },
          uRadius: { value: 1 },
          uAxis: { value: new THREE.Vector3(0, 1, 0) },
          uRing: { value: new THREE.Vector4(spec.ring?.inner ?? 1, spec.ring?.outer ?? 2, spec.ring?.opacity ?? 0, ringOn ? 1 : 0) },
          uCloudTurn: { value: 0 },
          uRot: { value: new THREE.Matrix3() },
          uFade: { value: new THREE.Vector2(...spec.fade) },
        }),
      );
      body.material.defines = { KIND: spec.kind };
      const atmo = new THREE.Color(spec.atmo[0]);
      body.material.uniforms.uAtmo.value.set(atmo.r, atmo.g, atmo.b, spec.atmo[1]);
      body.renderOrder = ORDER_SOLID;
      group.add(body);
      let shell: Planet['shell'] = null;
      if (spec.shell > 1) {
        shell = new THREE.Mesh(
          this.sphere,
          shader(
            SHELL_VS,
            SHELL_FS,
            {
              ...s,
              uReveal: body.material.uniforms.uReveal,
              uCenter: body.material.uniforms.uCenter,
              uRadius: body.material.uniforms.uRadius,
              uOuter: { value: spec.shell },
              uAtmo: body.material.uniforms.uAtmo,
              uFade: body.material.uniforms.uFade,
            },
            { ...additive, side: THREE.BackSide },
          ),
        );
        shell.scale.setScalar(spec.shell);
        shell.renderOrder = ORDER_GLOW;
        group.add(shell);
      }
      let ring: Planet['ring'] = null;
      if (spec.ring) {
        ring = new THREE.Mesh(
          new THREE.RingGeometry(spec.ring.inner, spec.ring.outer, 192, 1),
          shader(
            RING_PLANET_VS,
            RING_PLANET_FS,
            {
              ...s,
              uReveal: body.material.uniforms.uReveal,
              uCenter: body.material.uniforms.uCenter,
              uRadius: body.material.uniforms.uRadius,
              uAxis: body.material.uniforms.uAxis,
              uRing: body.material.uniforms.uRing,
              uRingA: { value: new THREE.Color(spec.ring.a) },
              uRingB: { value: new THREE.Color(spec.ring.b) },
              uFade: body.material.uniforms.uFade,
            },
            { depthWrite: false, side: THREE.DoubleSide },
          ),
        );
        // Anneau dans le plan de l'équateur (normale = axe de la planète)
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = ORDER_RING;
        group.add(ring);
      }
      const planet = { spec, group, body, shell, ring };
      if (back) this.giant = planet;
      this.planets.push(planet);
      this.group.add(group);
      for (const mesh of [body, shell, ring]) if (mesh) this.meshes.push(mesh);
    }

    // Trou noir : quad face à la caméra, rayons courbés dans le shader ; avant les planètes (elles le cachent)
    this.hole = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      shader(
        BLACKHOLE_VS,
        BLACKHOLE_FS,
        {
          uCenter: { value: new THREE.Vector3() },
          uQuad: { value: 1 },
          uRs: { value: 1 },
          uDiskN: { value: new THREE.Vector3(0, 1, 0) },
          uDiskU: { value: new THREE.Vector3(1, 0, 0) },
          uShow: { value: 0 },
          uReveal: this.backReveal,
          uTime: { value: 0 },
          uSteps: { value: 120 },
          uTint: { value: new THREE.Color(1, 1, 1) },
          uRose: { value: 0 },
          uGain: { value: 1 },
        },
        { depthWrite: false, premultipliedAlpha: true, blending: THREE.NormalBlending },
      ),
    );
    this.hole.renderOrder = ORDER_SOLID - 20;
    this.group.add(this.hole);
    this.meshes.push(this.hole);

    this.craftGeometries = { satellite: createSatellite(), probe: createProbe(), station: createStation() };
    const craftMaterial = shader(CRAFT_VS, CRAFT_FS, { ...s, uFade: this.smallFade }, { side: THREE.DoubleSide });
    for (const spec of CRAFTS) {
      const mesh = new THREE.Mesh(this.craftGeometries[spec.kind], craftMaterial);
      mesh.renderOrder = ORDER_SMALL;
      this.crafts.push({ spec, mesh, base: new THREE.Quaternion(), axis: new THREE.Vector3(...spec.axis).normalize() });
      this.group.add(mesh);
      this.meshes.push(mesh);
    }

    // Croiseur du demi-tour : son groupe reçoit le modèle une fois chargé
    this.group.add(this.ship);

    this.rocks = new THREE.Mesh(new THREE.InstancedBufferGeometry(), shader(ROCK_VS, ROCK_FS, { ...s, uFade: this.smallFade }));
    this.rocks.renderOrder = ORDER_SMALL;
    this.group.add(this.rocks);
    this.meshes.push(this.rocks);

    // Ruban de la comète : x de -1 (devant la tête) à 1 (bout de la queue), y en travers
    const along = [-1, 0, 0.04, 0.1, 0.2, 0.35, 0.55, 0.8, 1];
    const quad: number[] = [];
    const index: number[] = [];
    along.forEach((x, i) => {
      quad.push(x, -1, x, 1);
      if (i < along.length - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    });
    const cometGeometry = new THREE.BufferGeometry();
    cometGeometry.setIndex(index);
    cometGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(along.length * 2 * 3), 3));
    cometGeometry.setAttribute('aQuad', new THREE.BufferAttribute(new Float32Array(quad), 2));
    this.comet = new THREE.Mesh(
      cometGeometry,
      shader(
        COMET_VS,
        COMET_FS,
        {
          ...s,
          uHead: { value: new THREE.Vector3() },
          uTail: { value: new THREE.Vector3() },
          uResolution: { value: new THREE.Vector2(1, 1) },
          uComa: { value: COMET.coma },
          uWidth: { value: COMET.width },
          uCycle: { value: 0 },
          uFade: { value: new THREE.Vector2(1e4, 2e4) },
        },
        { ...additive, side: THREE.DoubleSide },
      ),
    );
    this.comet.renderOrder = ORDER_COMET;
    this.group.add(this.comet);
    this.meshes.push(this.comet);

    for (const mesh of this.meshes) mesh.frustumCulled = false;
  }

  /** Places et astéroïdes pour ce tracé, ce nombre d'astéroïdes et ce format (refaits s'ils changent). */
  build(t: TunnelTuning, rocks: number, aspect: number, tuning: SpaceTuning, end: number, holeSteps: number) {
    this.hole.material.uniforms.uSteps.value = holeSteps;
    // Portrait : écarts horizontaux resserrés (champ étroit), verticaux élargis, tailles réduites
    const portrait = Math.round(THREE.MathUtils.smoothstep(1 - aspect, 0, 0.35) * 20) / 20;
    const key = JSON.stringify([t.helix, t.twist, t.twistPhase, t.lightAt, rocks, portrait, tuning.scale, tuning.spread, end]);
    if (key === this.key) return;
    this.key = key;
    const kx = THREE.MathUtils.lerp(1, 0.5, portrait) * tuning.spread;
    const ky = THREE.MathUtils.lerp(1, 1.2, portrait) * tuning.spread;
    const ks = THREE.MathUtils.lerp(1, 0.78, portrait) * tuning.scale;
    const { point, right, up } = this.scratch;
    const placed: { at: THREE.Vector3; radius: number }[] = [];

    for (const planet of this.planets) {
      const { spec, group, body } = planet;
      const back = planet === this.giant;
      const forward = pathFrame(back ? end : spec.s, t, point, right, up);
      // Géante du demi-tour : axe penché vers la caméra retournée (lacet de π / 2 : rotation autour de l'avant)
      if (back) this.backdrop(end, t, GIANT, portrait, group.position);
      else group.position.copy(point).addScaledVector(right, spec.x * kx).addScaledVector(up, spec.y * ky);
      // Axe penché vers la caméra, puis tourné dans le plan de l'écran
      frameOrientation(right, up, forward, [spec.tilt[0], 0, spec.tilt[1]], group.quaternion, 'ZYX');
      const radius = spec.radius * ks;
      body.scale.setScalar(radius);
      if (planet.ring) planet.ring.scale.setScalar(radius);
      if (planet.shell) planet.shell.scale.setScalar(radius * spec.shell);
      const u = body.material.uniforms;
      (u.uCenter.value as THREE.Vector3).copy(group.position);
      u.uRadius.value = radius;
      (u.uAxis.value as THREE.Vector3).set(0, 1, 0).applyQuaternion(group.quaternion);
      placed.push({ at: group.position, radius: radius * (spec.ring ? spec.ring.outer : spec.shell || 1) });
    }

    for (const craft of this.crafts) {
      const { spec, mesh } = craft;
      const forward = pathFrame(spec.s, t, point, right, up);
      mesh.position.copy(point).addScaledVector(right, spec.x * kx).addScaledVector(up, spec.y * ky);
      frameOrientation(right, up, forward, spec.euler, craft.base);
      mesh.quaternion.copy(craft.base);
      mesh.scale.setScalar(spec.scale * ks);
      placed.push({ at: mesh.position, radius: spec.scale * ks * 1.2 });
    }

    // Croiseur : nez vers la droite de la caméra retournée et vers le fond, un peu relevé, roulé
    const shipLength = THREE.MathUtils.lerp(SHIP.length, SHIP.lengthPortrait, portrait) * tuning.scale;
    {
      const ship = this.ship;
      this.backdrop(end, t, SHIP, portrait, ship.position);
      const forward = pathFrame(end, t, point, right, up);
      const r = THREE.MathUtils.degToRad;
      const nose = new THREE.Vector3()
        .copy(right)
        .multiplyScalar(-Math.cos(r(SHIP.heading)))
        .addScaledVector(forward, -Math.sin(r(SHIP.heading)))
        .addScaledVector(up, Math.sin(r(SHIP.climb)))
        .normalize();
      const side = new THREE.Vector3().crossVectors(nose, up).normalize();
      const top = new THREE.Vector3().crossVectors(side, nose);
      basis.makeBasis(nose, top, side);
      this.shipBase.setFromRotationMatrix(basis).multiply(localQuat.setFromAxisAngle(X_AXIS, r(SHIP.roll)));
      ship.quaternion.copy(this.shipBase);
      ship.scale.setScalar(shipLength);
      this.shipLight.uSunDir.value
        .copy(right)
        .multiplyScalar(-SHIP_LIGHT.key[0])
        .addScaledVector(up, SHIP_LIGHT.key[1])
        .addScaledVector(forward, -SHIP_LIGHT.key[2])
        .normalize();
      // Appoint du soleil : par le terme de contre-jour, depuis un point lointain dans sa direction
      this.shipLight.uEndPos.value.copy(ship.position).addScaledVector(this.shared.uSunDir.value, 1e3);
      placed.push({ at: ship.position, radius: shipLength * 0.5 });
    }

    // Pas d'astéroïde devant le croiseur, vu de la caméra (au bout du tunnel puis au col, où elle recule) :
    // cône du regard qui s'élargit jusqu'à sa demi-longueur
    const sight = [pathPoint(end, t, new THREE.Vector3()), pathPoint(t.lightAt - NECK_GAP, t, new THREE.Vector3())].map((from) => ({
      from,
      to: this.ship.position,
      radius: 0.3 * ks,
      far: shipLength * 0.55,
    }));
    this.layoutRocks(t, rocks, kx, ky, ks, placed, sight);

    // Trou noir : disque presque par la tranche (normale = haut de la marche, inclinée vers l'objectif de
    // `tilt`, tournée de `roll` autour du regard)
    const h = this.hole.material.uniforms;
    const center = this.backdrop(end, t, HOLE, portrait, h.uCenter.value as THREE.Vector3);
    const toward = new THREE.Vector3().subVectors(center, pathPoint(end, t, new THREE.Vector3())).normalize();
    pathFrame(end, t, point, right, up);
    const r = THREE.MathUtils.degToRad;
    const normal = (h.uDiskN.value as THREE.Vector3)
      .copy(up)
      .multiplyScalar(Math.cos(r(HOLE.tilt)))
      .addScaledVector(toward, -Math.sin(r(HOLE.tilt)))
      .applyAxisAngle(toward, r(HOLE.roll))
      .normalize();
    (h.uDiskU.value as THREE.Vector3).crossVectors(normal, toward).normalize();
    const rs = HOLE.rs * THREE.MathUtils.lerp(1, 0.8, portrait) * tuning.scale;
    h.uRs.value = rs;
    h.uQuad.value = rs * 15 * 1.04;

    const forward = pathFrame(COMET.s, t, point, right, up);
    this.cometStart.copy(point).addScaledVector(right, COMET.x * kx).addScaledVector(up, COMET.y * ky);
    this.cometDir
      .set(0, 0, 0)
      .addScaledVector(right, COMET.dir[0])
      .addScaledVector(up, COMET.dir[1])
      .addScaledVector(forward, -COMET.dir[2])
      .normalize();
    const tail = this.comet.material.uniforms.uTail.value as THREE.Vector3;
    tail
      .set(0, 0, 0)
      .addScaledVector(right, COMET.tail[0])
      .addScaledVector(up, COMET.tail[1])
      .addScaledVector(forward, -COMET.tail[2])
      .normalize()
      .multiplyScalar(COMET.tailLength * ks);
    this.comet.material.uniforms.uComa.value = COMET.coma * ks;
    this.comet.material.uniforms.uWidth.value = COMET.width * ks;
  }

  /** Place d'un objet du décor du demi-tour : autour de la caméra au bout du tunnel (profondeur `end`). */
  private backdrop(
    end: number,
    t: TunnelTuning,
    place: { yaw: number; yawPortrait: number; pitch: number; pitchPortrait?: number; distance: number; distancePortrait?: number },
    portrait: number,
    out: THREE.Vector3,
  ) {
    const { point, right, up } = this.scratch;
    const forward = pathFrame(end, t, point, right, up);
    const yaw = Math.PI * THREE.MathUtils.lerp(place.yaw, place.yawPortrait, portrait);
    const pitch = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(place.pitch, place.pitchPortrait ?? place.pitch, portrait));
    const distance = THREE.MathUtils.lerp(place.distance, place.distancePortrait ?? place.distance, portrait);
    // Le pivot tourne vers la gauche : lacet de l'avant (0) vers l'arrière (π) par la gauche
    const dir = new THREE.Vector3()
      .copy(forward)
      .multiplyScalar(Math.cos(yaw))
      .addScaledVector(right, -Math.sin(yaw))
      .multiplyScalar(Math.cos(pitch))
      .addScaledVector(up, Math.sin(pitch));
    return out.copy(point).addScaledVector(dir, distance);
  }

  /** Amas d'astéroïdes en bas à gauche au milieu du trajet, quelques-uns épars ; jamais sur un autre objet. */
  private layoutRocks(
    t: TunnelTuning,
    count: number,
    kx: number,
    ky: number,
    ks: number,
    placed: { at: THREE.Vector3; radius: number }[],
    sight: { from: THREE.Vector3; to: THREE.Vector3; radius: number; far: number }[],
  ) {
    const segment = new THREE.Line3();
    const closest = new THREE.Vector3();
    const random = seededRandom(73);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', this.rockShape.getAttribute('position'));
    geometry.setIndex(this.rockShape.getIndex());
    const pos = new Float32Array(count * 4);
    const axis = new Float32Array(count * 4);
    const shape = new Float32Array(count * 4);
    const { point, right, up } = this.scratch;
    const at = new THREE.Vector3();
    const a = new THREE.Vector3();
    let n = 0;
    for (let tries = 0; n < count && tries < count * 20; tries++) {
      const belt = random() < 0.7;
      const s = belt ? 18 + random() * 14 : 5 + random() * 40;
      const angle = belt ? THREE.MathUtils.degToRad(-150 + (random() * 2 - 1) * 38) : random() * Math.PI * 2;
      const distance = belt ? 2.8 + Math.pow(random(), 0.7) * 4.6 : 3.2 + random() * 6;
      const size = (0.04 + Math.pow(random(), 3) * 0.3) * ks;
      pathFrame(s, t, point, right, up);
      at.copy(point)
        .addScaledVector(right, Math.cos(angle) * distance * kx)
        .addScaledVector(up, Math.sin(angle) * distance * ky);
      if (placed.some((p) => p.at.distanceTo(at) < p.radius + size + 0.4)) continue;
      if (
        sight.some((v) => {
          const k = segment.set(v.from, v.to).closestPointToPointParameter(at, true);
          return segment.at(k, closest).distanceTo(at) < v.radius + (v.far - v.radius) * k + size;
        })
      )
        continue;
      a.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize();
      pos.set([at.x, at.y, at.z, size], n * 4);
      axis.set([a.x, a.y, a.z, (0.1 + random() * 0.5) * (random() < 0.5 ? -1 : 1)], n * 4);
      shape.set([1, 0.6 + random() * 0.4, 0.5 + random() * 0.4, random()], n * 4);
      n++;
    }
    geometry.setAttribute('iPos', new THREE.InstancedBufferAttribute(pos, 4));
    geometry.setAttribute('iAxis', new THREE.InstancedBufferAttribute(axis, 4));
    geometry.setAttribute('iShape', new THREE.InstancedBufferAttribute(shape, 4));
    geometry.instanceCount = n;
    this.rocks.geometry.dispose();
    this.rocks.geometry = geometry;
  }

  /** Rotations, comète et lumières de l'image. */
  update(f: SpaceFrame, t: TunnelTuning, tuning: SpaceTuning, width: number, height: number) {
    this.group.visible = tuning.objects > 0;
    if (!this.group.visible) return;
    const dt = f.still ? 0 : Math.min(f.delta, 1 / 30);
    this.clock += dt * tuning.spin;
    const clock = this.clock;
    const s = this.shared;
    s.uTime.value = clock;
    s.uReveal.value = f.reveal * Math.min(tuning.objects, 1);
    // Dans le ballon : soleil et ciel teintés par le latex, contre-jour de la teinte de la membrane
    const m = f.membrane;
    const tint = this.scratch.tint.copy(m).multiplyScalar(1 / Math.max(m.r, m.g, m.b, 1e-3));
    const rose = f.rose;
    s.uSunColor.value
      .setRGB(1, 0.95, 0.88)
      .lerp(this.scratch.color.setRGB(1, 0.95, 0.88).multiply(tint).lerp(WHITE_LIGHT, 0.45), rose)
      .multiplyScalar(tuning.sun);
    s.uAmbient.value
      .setRGB(0.1, 0.13, 0.22)
      .multiplyScalar(tuning.ambient)
      .lerp(this.scratch.color.copy(m).multiplyScalar(0.07), rose);
    pathPoint(t.lightAt, t, s.uEndPos.value);
    s.uEndColor.value
      .setRGB(0.7, 0.82, 1)
      .lerp(f.formula, 0.5)
      .lerp(tint, rose * 0.8)
      .multiplyScalar(tuning.rim * (0.6 + 0.6 * f.arrival) * (1 + rose));
    // Portée des fondus (la caméra retournée voit plus loin derrière elle)
    const reach = Math.max(f.reach, 1);
    for (const { spec, body } of this.planets) (body.material.uniforms.uFade.value as THREE.Vector2).set(spec.fade[0] * reach, spec.fade[1] * reach);
    // Décor du demi-tour : paraît pendant le pivot ; le trou noir prend la teinte du jour au travers du latex
    this.backReveal.value = f.reveal * Math.min(tuning.objects, 1) * THREE.MathUtils.smoothstep(f.look, 0.12, 0.45);
    const h = this.hole.material.uniforms;
    // Le trou noir s'efface plus tôt que le reste derrière la membrane (pas de fantôme du disque dans le rose)
    h.uShow.value = this.backReveal.value;
    h.uTime.value = clock;
    (h.uTint.value as THREE.Color).copy(tint);
    h.uRose.value = rose;
    this.smallFade.value.set(SMALL_FADE[0] * reach, SMALL_FADE[1] * reach);

    for (const { spec, group, body } of this.planets) {
      body.rotation.y = clock * spec.spin;
      if (spec.clouds) body.material.uniforms.uCloudTurn.value = clock * spec.clouds;
      // Repère de la planète vers le monde (relief de la lune, calculé dans le repère de la planète)
      localQuat.copy(group.quaternion).multiply(body.quaternion);
      (body.material.uniforms.uRot.value as THREE.Matrix3).setFromMatrix4(rotation.makeRotationFromQuaternion(localQuat));
    }
    for (const craft of this.crafts) {
      craft.mesh.quaternion.copy(craft.base).multiply(localQuat.setFromAxisAngle(craft.axis, clock * craft.spec.speed));
    }
    // Vaisseau : éclairé par le disque du trou noir, le soleil en appoint
    this.shipLight.uSunColor.value
      .setRGB(1, 0.9, 0.78)
      .lerp(tint, 0.3 * rose)
      .multiplyScalar(SHIP_LIGHT.disk * tuning.sun);
    this.shipLight.uAmbient.value.copy(s.uAmbient.value).multiplyScalar(SHIP_LIGHT.ambient);
    this.shipLight.uEndColor.value.copy(s.uSunColor.value).multiplyScalar(SHIP_LIGHT.fill);
    // Croiseur : tenu en attitude, il roule à peine (corrections) ; pas dessiné tant qu'il est invisible
    this.ship.quaternion.copy(this.shipBase).multiply(localQuat.setFromAxisAngle(X_AXIS, Math.sin(clock * 0.05) * 0.02));
    if (this.shipModel && this.shipState === 'ready') this.shipModel.visible = this.backReveal.value > 0.004;

    // Comète : traverse sa course, paraît puis s'efface, recommence (posée au tiers à l'arrêt)
    const phase = (((0.35 + (clock * COMET.speed) / COMET.travel) % 1) + 1) % 1;
    const c = this.comet.material.uniforms;
    (c.uHead.value as THREE.Vector3).copy(this.cometStart).addScaledVector(this.cometDir, (phase - 0.5) * COMET.travel);
    c.uCycle.value = Math.pow(Math.sin(Math.PI * phase), 0.6) * tuning.comet;
    (c.uResolution.value as THREE.Vector2).set(width, height);
  }

  /** Charge le croiseur, une fois (après l'arrivée : 0,7 Mo) ; échec : rien à la place. */
  loadShip(anisotropy: number) {
    if (this.shipState !== 'idle') return;
    this.shipState = 'loading';
    void (async () => {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import('three/examples/jsm/loaders/GLTFLoader.js'),
        import('three/examples/jsm/libs/meshopt_decoder.module.js'),
      ]);
      const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(STARSHIP_MODEL.url);
      this.attachShip(gltf.scene, anisotropy);
    })().catch(() => {
      this.shipState = 'failed';
    });
  }

  /** Matériaux du croiseur : facettes, textures du modèle, lumière du disque (`shipLight`) ; caché jusqu'à `showShip`. */
  private attachShip(model: THREE.Object3D, anisotropy: number) {
    const meshes: THREE.Mesh[] = [];
    model.updateMatrixWorld(true);
    model.traverse((object) => {
      if (object instanceof THREE.Mesh) meshes.push(object);
    });
    const sources = new Set<THREE.Material>();
    for (const mesh of meshes) {
      floatAttributes(mesh.geometry);
      const source = mesh.material as THREE.MeshPhysicalMaterial;
      sources.add(source);
      const map = source.map ?? null;
      const spec = source.specularColorMap ?? null;
      const glow = source.emissiveMap ?? null;
      for (const texture of [map, spec, glow]) {
        if (!texture || this.shipTextures.includes(texture)) continue;
        texture.anisotropy = Math.min(anisotropy, 8);
        this.shipTextures.push(texture);
      }
      const uv = STARSHIP_MODEL.uv[source.name] ?? [0, 0, 1, 1];
      mesh.material = shader(
        STARSHIP_VS,
        STARSHIP_FS,
        {
          ...this.shared,
          ...this.shipLight,
          uReveal: this.backReveal,
          uFade: { value: new THREE.Vector2(1e4, 2e4) },
          // Repère du modèle (1 unité de long), quantification comprise
          uLocal: { value: mesh.matrixWorld.clone() },
          uUv: { value: new THREE.Vector4(...uv) },
          uMap: { value: map },
          uSpec: { value: spec },
          uGlow: { value: glow },
          uTextured: { value: map ? 1 : 0 },
          uGloss: { value: 1 - source.roughness },
          uEngine: { value: new THREE.Vector4(SHIP_ENGINES.y, SHIP_ENGINES.z, SHIP_ENGINES.radius, SHIP_ENGINES.back) },
        },
        { side: THREE.DoubleSide },
      );
      mesh.renderOrder = ORDER_SMALL;
      mesh.frustumCulled = false;
    }
    for (const source of sources) source.dispose();
    // Lueur des trois tuyères (additive, cachée par la coque devant elle)
    const center: number[] = [];
    const corner: number[] = [];
    const index: number[] = [];
    for (const z of [-SHIP_ENGINES.z, 0, SHIP_ENGINES.z]) {
      const base = center.length / 3;
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        center.push(SHIP_ENGINES.back - 0.004, SHIP_ENGINES.y, z);
        corner.push(cx, cy);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const glowGeometry = new THREE.BufferGeometry();
    glowGeometry.setIndex(index);
    glowGeometry.setAttribute('position', new THREE.Float32BufferAttribute(center, 3));
    glowGeometry.setAttribute('aCenter', new THREE.Float32BufferAttribute(center, 3));
    glowGeometry.setAttribute('aCorner', new THREE.Float32BufferAttribute(corner, 2));
    const glow = new THREE.Mesh(
      glowGeometry,
      shader(
        ENGINE_GLOW_VS,
        ENGINE_GLOW_FS,
        { ...this.shared, uReveal: this.backReveal, uFade: { value: new THREE.Vector2(1e4, 2e4) }, uSize: { value: SHIP_ENGINES.glow } },
        { ...additive, side: THREE.DoubleSide },
      ),
    );
    glow.renderOrder = ORDER_COMET;
    glow.frustumCulled = false;
    model.add(glow);
    meshes.push(glow);
    if (this.disposed) {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
      }
      for (const texture of this.shipTextures) texture.dispose();
      return;
    }
    model.visible = false;
    this.ship.add(model);
    this.shipModel = model;
    this.meshes.push(...meshes);
    this.shipMeshes.push(...meshes);
    this.shipState = 'loaded';
  }

  /** Croiseur compilé et ses textures envoyées : il peut être dessiné. */
  showShip() {
    if (!this.shipModel) return;
    this.shipModel.visible = true;
    this.shipState = 'ready';
  }

  dispose() {
    this.disposed = true;
    this.sphere.dispose();
    this.rockShape.dispose();
    for (const geometry of Object.values(this.craftGeometries)) geometry.dispose();
    for (const texture of this.shipTextures) texture.dispose();
    const materials = new Set<THREE.Material>();
    for (const mesh of this.meshes) {
      materials.add(mesh.material as THREE.Material);
      if (mesh.geometry !== this.sphere && !Object.values(this.craftGeometries).includes(mesh.geometry)) mesh.geometry.dispose();
    }
    for (const material of materials) material.dispose();
  }
}

/**
 * Attributs quantifiés du GLB (positions en entiers 16 bits normalisés sur trois composantes, UV en 16 bits)
 * passés en flottants : D3D11 n'a pas de format 16 bits à trois composantes, ANGLE convertissait le tampon au
 * premier vrai tracé (80 ms d'image figée quand le croiseur paraissait).
 */
function floatAttributes(geometry: THREE.BufferGeometry) {
  for (const name of Object.keys(geometry.attributes)) {
    const attribute = geometry.getAttribute(name);
    if (attribute instanceof THREE.BufferAttribute && attribute.array instanceof Float32Array) continue;
    const size = attribute.itemSize;
    const out = new Float32Array(attribute.count * size);
    for (let i = 0; i < attribute.count; i++) {
      out[i * size] = attribute.getX(i);
      if (size > 1) out[i * size + 1] = attribute.getY(i);
      if (size > 2) out[i * size + 2] = attribute.getZ(i);
      if (size > 3) out[i * size + 3] = attribute.getW(i);
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
}
