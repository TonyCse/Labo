import * as THREE from 'three';
import type { BizarreTuning } from '../config';
import { CARD_ASPECT, LETTER_CARDS } from './deck';

// Chorégraphie des cartes du contact (fonction du temps de la scène depuis le perçage, `s`, et d'une horloge
// libre pour la dérive : réversible au défilement). Les cartes sont dans le ballon, en coquilles le long de
// la paroi (le latex les a plaquées), chacune libérée quand la déchirure la passe ; l'éclatement les projette
// au ralenti vers leur place (traînée de l'air : vitesse e^(-k s), trajectoire courbe, tournoiement qui
// s'amortit, flottement de feuille). Les sept cartes du mot sont « attrapées » une à une : courbe de Bézier
// depuis leur vol (vitesse continue) jusqu'à leur place sur l'écran, arrivée par l'arrière (elles viennent
// vers nous), un dernier tour sur elles-mêmes qui ralentit, posées un peu de biais puis bercées à plat, la
// carte ondule au contact. Les autres flottent ensuite derrière (dérive lente bornée : lacets, roulis) ;
// quelques-unes passent devant, tout près de l'objectif (floues). Places en repère de la caméra : la mise en
// page suit l'écran (paysage : CONTACT sur une ligne qui monte un peu vers la droite ; portrait : CON / TACT).

type Cards = BizarreTuning['cards'];

export interface CardPose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  bendX: number;
  bendY: number;
  /** Posée (mot) : 0 en vol, 1 posée et calmée. */
  landed: number;
  /** Libérée par la déchirure (avant : cachée dans le ballon). */
  shown: boolean;
}

interface Seed {
  letter: number;
  cell: number;
  front: boolean;
  dir: THREE.Vector3;
  shell: number;
  q0: THREE.Quaternion;
  /** Temps de la scène où la déchirure la libère (s). */
  release: number;
  /** Place d'arrivée de l'éclatement : écran (-1 → 1, part de la demi-largeur / hauteur), distance (part de D). */
  hx: number;
  hy: number;
  hz: number;
  k: number;
  swirl: number;
  spinAxis: THREE.Vector3;
  spin0: number;
  spinK: number;
  spinRate: number;
  flutterA: number;
  flutterF: number;
  flutterP: number;
  drift: number[];
  driftAxisA: THREE.Vector3;
  driftAxisB: THREE.Vector3;
  bendP: number;
  /** Mot : axe du biais à l'arrivée (repère de la carte), tours en vol. */
  impAxis: THREE.Vector3;
  flips: number;
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Biais (°) et décalage vertical (part de la hauteur de carte) de chaque lettre posée. */
const TILT = [-5.5, 2.5, -1.8, 3.6, -2.6, 2.2, 5];
const JITTER = [0, 0.03, -0.022, 0.018, -0.03, 0.02, -0.005];
/** Inclinaison hors du plan (°) : chaque carte prend la lumière un peu autrement. */
const PITCH = [1.3, -0.9, 0.7, -1.4, 1.1, -0.6, 1.5];
const YAW = [-1.5, 1, -0.5, 1.3, -1.1, 1.6, -0.8];
/**
 * Écart entre deux cartes du mot qui se recouvrent (part de la largeur) : venues de l'arrière, elles butent
 * contre l'écran, la suivante s'arrête derrière la précédente (son ombre tombe dessus, en bas à droite).
 */
const STACK = 0.05;

const Y = new THREE.Vector3(0, 1, 0);

export class CardRig {
  readonly seeds: Seed[];
  readonly count: number;
  /** Largeur d'une carte (unités), d'après la mise en page du mot. */
  width = 0.5;
  height = 0.5 / CARD_ASPECT;
  /** Distance du plan du mot à la caméra. */
  plane = 4;
  // Caméra : position, axes (droite, haut, avant), demi-champ à distance 1
  private readonly C = new THREE.Vector3();
  private readonly R = new THREE.Vector3();
  private readonly U = new THREE.Vector3();
  private readonly F = new THREE.Vector3();
  private readonly camQ = new THREE.Quaternion();
  private tanY = 0.27;
  private aspect = 1;
  private D = 6;
  private readonly center = new THREE.Vector3();
  private radius = 1;
  private readonly slots: { pos: THREE.Vector3; quat: THREE.Quaternion }[];
  // Temporaires
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly v4 = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly q3 = new THREE.Quaternion();
  private readonly e1 = new THREE.Euler();

  constructor(floating: number, foreground: number) {
    const rand = mulberry(20261225);
    const n = LETTER_CARDS.length + floating;
    this.count = n;
    // Directions de départ : sphère de Fibonacci, un peu dérangée ; les lettres prennent celles qui font face
    // à la caméra (elles sortent vers nous), les cartes du premier plan les suivantes
    const dirs: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996 + 0.3;
      dirs.push(new THREE.Vector3(Math.cos(a) * r + (rand() - 0.5) * 0.15, y + (rand() - 0.5) * 0.15, Math.sin(a) * r + (rand() - 0.5) * 0.15).normalize());
    }
    const order = dirs.map((d, i) => ({ d, i, z: d.z })).sort((a, b) => b.z - a.z);
    const letterDirs = order.slice(0, LETTER_CARDS.length).sort((a, b) => a.d.x - b.d.x);
    const rest = order.slice(LETTER_CARDS.length);
    this.seeds = [];
    const make = (d: THREE.Vector3, letter: number, cell: number, front: boolean, layer: number): Seed => {
      // Carte plaquée contre la paroi : tangente à la coquille, face vers dehors ou dedans, tournée au hasard
      const normal = d.clone().multiplyScalar(rand() < 0.5 ? 1 : -1);
      const q0 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
      q0.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rand() * Math.PI * 2));
      // Écran : direction de la carte à l'écran (vers dehors), rayon et distance tirés
      let sx = d.x;
      let sy = d.y;
      const len = Math.hypot(sx, sy);
      if (len < 0.2) {
        const a = rand() * Math.PI * 2;
        sx = Math.cos(a);
        sy = Math.sin(a);
      } else {
        sx /= len;
        sy /= len;
      }
      // Premier plan : dans les coins, à moitié hors du cadre (le mot reste lisible)
      if (front) {
        sx = Math.sign(sx || 1) * (1.05 + 0.2 * rand());
        sy = Math.sign(sy || 1) * (0.8 + 0.25 * rand());
      }
      const radius = front ? 1 : letter >= 0 ? 0.35 + 0.25 * rand() : 0.25 + 0.78 * Math.sqrt(rand());
      const hz = front ? 0.32 + 0.08 * rand() : letter >= 0 ? 0.92 + 0.1 * rand() : 0.95 + 0.75 * rand();
      const spinAxis = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      return {
        letter,
        cell,
        front,
        dir: d,
        shell: [0.8, 0.66, 0.52][layer % 3],
        q0,
        release: 0,
        hx: sx * radius,
        hy: sy * radius * (front ? 1 : 0.92),
        hz,
        k: 2.6 + 1.6 * rand(),
        swirl: (rand() - 0.5) * 0.7,
        spinAxis,
        spin0: (5 + 9 * rand()) * (rand() < 0.5 ? -1 : 1),
        spinK: 2 + 1.5 * rand(),
        spinRate: (0.15 + 0.4 * rand()) * (rand() < 0.5 ? -1 : 1),
        flutterA: 0.35 + 0.5 * rand(),
        flutterF: 5 + 5 * rand(),
        flutterP: rand() * Math.PI * 2,
        drift: Array.from({ length: 12 }, () => rand()),
        driftAxisA: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
        driftAxisB: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
        bendP: 0.6 + 0.8 * rand(),
        impAxis: new THREE.Vector3(Math.cos(0.4 + rand()), Math.sin(0.4 + rand()) * 0.4, 0).normalize(),
        flips: letter >= 0 ? (letter % 3 === 1 ? 2 : 1) : 0,
      };
    };
    letterDirs.forEach((o, i) => this.seeds.push(make(o.d, i, i, false, i)));
    rest.forEach((o, j) => this.seeds.push(make(o.d, -1, j, j < foreground, j + 1)));
    this.slots = LETTER_CARDS.map(() => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion() }));
  }

  /** Caméra et ballon de l'image (repère monde), mise en page du mot. */
  frame(camera: THREE.PerspectiveCamera, distance: number, center: THREE.Vector3, radius: number, c: Cards, tearTime: number, tearMax: number) {
    camera.getWorldPosition(this.C);
    camera.getWorldQuaternion(this.camQ);
    this.R.set(1, 0, 0).applyQuaternion(this.camQ);
    this.U.set(0, 1, 0).applyQuaternion(this.camQ);
    this.F.set(0, 0, -1).applyQuaternion(this.camQ);
    this.tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    this.aspect = camera.aspect;
    this.D = distance;
    this.center.copy(center);
    this.radius = radius;
    // Libération : quand le front de la déchirure (angle depuis le pôle) passe la carte
    for (const seed of this.seeds) {
      const th = Math.acos(Math.min(1, Math.max(-1, seed.dir.y)));
      const k = Math.min(1, th / tearMax);
      seed.release = tearTime * (1 - Math.sqrt(Math.max(0, 1 - k)));
    }
    // Mise en page du mot : ligne (paysage) ou deux rangées CON / TACT (portrait)
    const dC = Math.max(0.3, c.plane) * distance;
    this.plane = dC;
    const hh = dC * this.tanY;
    const hw = hh * this.aspect;
    const overlap = c.overlap;
    const portrait = this.aspect <= 1.2;
    const w = portrait
      ? Math.min((2 * hw * c.wordWidth) / (3 * overlap + 1), (2 * hh * 0.4) * CARD_ASPECT)
      : Math.min((2 * hw * c.wordWidth) / (6 * overlap + 1), 2 * hh * c.cardHeight * CARD_ASPECT);
    this.width = w;
    this.height = w / CARD_ASPECT;
    const h = this.height;
    const y0 = c.wordY * hh;
    for (let i = 0; i < this.slots.length; i++) {
      let x: number;
      let y: number;
      if (portrait) {
        const top = i < 3;
        const j = top ? i : i - 3;
        const n = top ? 3 : 4;
        x = (j - (n - 1) / 2) * overlap * w;
        y = y0 + (top ? 0.56 : -0.52) * h + JITTER[i] * h + (j - (n - 1) / 2) * c.rise * h;
      } else {
        x = (i - 3) * overlap * w;
        y = y0 + (i - 3) * c.rise * h + JITTER[i] * h;
      }
      const slot = this.slots[i];
      slot.pos
        .copy(this.C)
        .addScaledVector(this.F, dC + i * STACK * w)
        .addScaledVector(this.R, x)
        .addScaledVector(this.U, y);
      this.e1.set(THREE.MathUtils.degToRad(PITCH[i]), THREE.MathUtils.degToRad(YAW[i]), THREE.MathUtils.degToRad(TILT[i]), 'ZXY');
      slot.quat.copy(this.camQ).multiply(this.q1.setFromEuler(this.e1));
    }
  }

  /** Point monde d'une place à l'écran (x, y : parts de la demi-largeur / hauteur) à la distance d. */
  private screenPoint(out: THREE.Vector3, x: number, y: number, d: number) {
    const hh = d * this.tanY;
    return out
      .copy(this.C)
      .addScaledVector(this.F, d)
      .addScaledVector(this.R, x * hh * this.aspect)
      .addScaledVector(this.U, y * hh);
  }

  /** Vol libre (éclatement puis dérive) : position, vitesse, orientation au temps s. */
  private free(seed: Seed, s: number, tf: number, c: Cards, pos: THREE.Vector3, vel: THREE.Vector3 | null, quat: THREE.Quaternion) {
    const p0 = this.v1.copy(seed.dir).multiplyScalar(seed.shell * this.radius).add(this.center);
    const home = this.screenPoint(this.v2, seed.hx, seed.hy, seed.hz * this.D);
    const delta = this.v3.subVectors(home, p0);
    const sp = Math.max(0, s - seed.release);
    const k = seed.k * c.burst;
    const decay = Math.exp(-k * sp);
    const e = 1 - decay;
    // Trajectoire courbe : écart perpendiculaire (dans le plan de l'écran) qui naît et s'efface
    const side = this.v4.crossVectors(this.F, delta).multiplyScalar(seed.swirl);
    pos.copy(p0).addScaledVector(delta, e).addScaledVector(side, Math.sin(Math.PI * e));
    if (vel) vel.copy(delta).multiplyScalar(k * decay).addScaledVector(side, Math.PI * Math.cos(Math.PI * e) * k * decay);
    // Dérive lente après l'éclatement (bornée : rien ne s'éloigne) ; pas pour les lettres (attrapées)
    const w = seed.letter >= 0 ? 0 : smooth(0.4, 2.2, s) * c.drift;
    const d = seed.drift;
    if (w > 0) {
      const amp = seed.hz * this.D * this.tanY * (seed.front ? 0.05 : 0.11) * w;
      const t = tf * c.driftSpeed;
      pos
        .addScaledVector(this.R, amp * (Math.sin(t * (0.11 + 0.1 * d[0]) + 6.3 * d[1]) + 0.4 * Math.sin(t * (0.27 + 0.1 * d[2]) + 6.3 * d[3])))
        .addScaledVector(this.U, amp * 0.8 * (Math.sin(t * (0.13 + 0.1 * d[4]) + 6.3 * d[5]) + 0.35 * Math.sin(t * (0.31 + 0.1 * d[6]) + 6.3 * d[7])))
        .addScaledVector(this.F, amp * 0.6 * Math.sin(t * (0.09 + 0.06 * d[8]) + 6.3 * d[9]));
    }
    // Orientation : tournoiement qui s'amortit, flottement de feuille autour de la longueur, roulis de dérive
    const theta = (seed.spin0 * (1 - Math.exp(-seed.spinK * sp))) / seed.spinK + seed.spinRate * sp;
    const flutter = seed.flutterA * Math.exp(-sp / 1.5) * Math.sin(seed.flutterF * sp + seed.flutterP) * smooth(0, 0.05, sp);
    quat.setFromAxisAngle(seed.spinAxis, theta).multiply(seed.q0).multiply(this.q1.setFromAxisAngle(Y, flutter));
    if (w > 0) {
      const t = tf * c.driftSpeed;
      const a = w * 0.9 * Math.sin(t * (0.12 + 0.1 * d[10]) + 6.3 * d[11]);
      const b = w * 0.7 * Math.sin(t * (0.09 + 0.08 * d[1]) + 6.3 * d[4]);
      quat.premultiply(this.q1.setFromAxisAngle(seed.driftAxisA, a)).premultiply(this.q1.setFromAxisAngle(seed.driftAxisB, b));
    }
    this.speed = vel ? vel.length() : 0;
    this.sp = sp;
  }

  /**
   * Pose de la carte i au temps de la scène s (depuis le perçage) ; `tf` : horloge libre (dérive). Rend
   * aussi la courbure (pliure en vol, ondulation au contact).
   */
  pose(i: number, s: number, tf: number, c: Cards, out: CardPose) {
    const seed = this.seeds[i];
    const w = this.width;
    out.landed = 0;
    out.shown = s > seed.release;
    if (seed.letter < 0) {
      this.free(seed, s, tf, c, out.pos, this.tmpVel, out.quat);
      const speed = this.speed;
      const sp = this.sp;
      const air = Math.tanh(speed / 6) * 0.07 * seed.bendP;
      const breathe = 0.012 * Math.sin(tf * 0.9 + 6.3 * seed.drift[2]) * smooth(0.4, 2.2, s);
      out.bendX = (8 * (air * Math.sin(seed.flutterF * 0.7 * sp + seed.flutterP) + breathe)) / w;
      out.bendY = out.bendX * 0.25;
      return;
    }
    const L = seed.letter;
    const ts = c.letterAt + L * c.letterGap;
    const T = Math.max(c.flight, 0.2);
    const slot = this.slots[L];
    const imp = THREE.MathUtils.degToRad(c.landTilt) * (L % 2 === 0 ? 1 : -1);
    if (s <= ts) {
      this.free(seed, s, tf, c, out.pos, this.tmpVel, out.quat);
      out.bendX = (8 * Math.tanh(this.speed / 6) * 0.06 * Math.sin(seed.flutterF * 0.7 * this.sp + seed.flutterP)) / w;
      out.bendY = out.bendX * 0.25;
      return;
    }
    if (s < ts + T) {
      const u = (s - ts) / T;
      // Départ : état du vol libre à ts (position, vitesse, orientation)
      const p0 = this.tmpP0;
      const v0 = this.tmpV0;
      const q0 = this.tmpQ0;
      this.free(seed, ts, 0, c, p0, v0, q0);
      const bend0 = (8 * Math.tanh(this.speed / 6) * 0.06 * Math.sin(seed.flutterF * 0.7 * this.sp + seed.flutterP)) / w;
      // Bézier : vitesse continue au départ, arrivée par l'arrière (vers nous), sans vitesse
      const fu = u + u * u - u * u * u;
      const p1 = this.v1.copy(p0).addScaledVector(v0, T / 3);
      const p2 = this.v2.copy(slot.pos).addScaledVector(this.F, c.approach * w * 2);
      const a = 1 - fu;
      out.pos
        .copy(p0)
        .multiplyScalar(a * a * a)
        .addScaledVector(p1, 3 * a * a * fu)
        .addScaledVector(p2, 3 * a * fu * fu)
        .addScaledVector(slot.pos, fu * fu * fu);
      // Orientation : la place, un dernier tour sur elle-même qui ralentit, le biais d'arrivée ; l'écart à
      // l'orientation du vol se résorbe
      const g = 1 - Math.pow(1 - u, 3);
      const target = this.targetQuat(this.q2, slot.quat, seed, imp * smooth(0.55, 1, u), 2 * Math.PI * seed.flips * (1 - g));
      const start = this.targetQuat(this.q3, slot.quat, seed, 0, 2 * Math.PI * seed.flips);
      const delta = start.invert().multiply(q0);
      if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
      delta.slerp(this.qI, smooth(0, 0.8, u));
      out.quat.copy(target).multiply(delta);
      out.bendX = THREE.MathUtils.lerp(bend0, (8 * c.landBend) / w, smooth(0.45, 1, u));
      out.bendY = out.bendX * 0.3;
      return;
    }
    // Posée : bercée à plat, ondulation de la carte qui s'éteint
    const v = s - ts - T;
    const rockT = Math.max(c.rock, 0.02);
    out.pos.copy(slot.pos);
    const rock = imp * Math.exp(-v / rockT) * Math.cos((v * 2 * Math.PI) / (rockT * 1.9));
    this.targetQuat(out.quat, slot.quat, seed, rock, 0);
    out.bendX = ((8 * c.landBend) / w) * Math.exp(-v / 0.07) * Math.cos((v * 2 * Math.PI) / 0.11);
    out.bendY = out.bendX * 0.3;
    out.landed = smooth(0, rockT * 3, v);
  }

  /** Place, tour sur la longueur (angle), biais d'arrivée (angle autour de l'axe de la carte). */
  private targetQuat(out: THREE.Quaternion, slot: THREE.Quaternion, seed: Seed, tilt: number, spin: number) {
    out.copy(slot).multiply(this.qa.setFromAxisAngle(Y, spin)).multiply(this.qb.setFromAxisAngle(seed.impAxis, tilt));
    return out;
  }

  /** Place de la lettre i (monde) : pour les ombres et le survol. */
  slot(i: number) {
    return this.slots[i];
  }

  /** Distance d'un point à la caméra le long du regard. */
  depth(p: THREE.Vector3) {
    return this.v1.subVectors(p, this.C).dot(this.F);
  }

  /** Axes de la caméra (monde). */
  get forward() {
    return this.F;
  }
  get up() {
    return this.U;
  }
  /** Position de la caméra (monde), demi-champ vertical à distance 1, rapport largeur / hauteur. */
  get eye() {
    return this.C;
  }
  get tanHalf() {
    return this.tanY;
  }
  get viewAspect() {
    return this.aspect;
  }
  get right() {
    return this.R;
  }
  get cameraQuat() {
    return this.camQ;
  }

  private speed = 0;
  private sp = 0;
  private readonly tmpP0 = new THREE.Vector3();
  private readonly tmpV0 = new THREE.Vector3();
  private readonly tmpQ0 = new THREE.Quaternion();
  private readonly tmpVel = new THREE.Vector3();
  private readonly qI = new THREE.Quaternion();
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
}
