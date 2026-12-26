import * as THREE from 'three';
import { seededRandom } from '@/lib/math';
import type { BizarreTuning } from '../config';
import { LETTER_CARDS } from './deck';
import type { CardRig } from './motion';

// Château de cartes (`canvas/Cards.tsx`, chronologie `castle.ts`) : étages de tipis (deux cartes penchées
// l'une contre l'autre, appuyées par leur bord haut, faces vers dehors), une carte à plat sur deux tipis
// voisins (le plancher de l'étage suivant) ; places calculées dans le repère du château (x à droite, y en haut,
// z vers la caméra ; origine au sol, au milieu), dans l'ordre de construction (de bas en haut, de gauche à
// droite). Le château est posé dans le repère de la caméra du ballon : plongée, lacet (il tourne un peu pendant
// qu'il se monte), centre et hauteur à l'écran. Carte du formulaire : face à nous, à une distance telle que sa
// hauteur à l'écran soit celle voulue (px entiers : le formulaire HTML s'y pose au pixel près). Tas de
// l'effondrement (clic sur le château) : une pose par place (et la couronne), tirée une fois par disposition.

type Castle = BizarreTuning['castle'];

/** Cartes d'un château de n étages : tipis n(n+1)/2 × 2, planchers n(n-1)/2. */
export function castleCards(levels: number) {
  return levels * (levels + 1) + (levels * (levels - 1)) / 2;
}

/** Penchée (pied au sol ou sur un plancher), à plat (plancher), couronne. */
export const KIND_LEAN = 0;
export const KIND_FLAT = 1;

interface LocalSlot {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  kind: number;
  /** Étage (0 : au sol). */
  level: number;
}

export interface CastleSlot {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  kind: number;
  level: number;
}

interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

const basis = new THREE.Matrix4();
const ax = new THREE.Vector3();
const ay = new THREE.Vector3();
const az = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

function quatFrom(out: THREE.Quaternion, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3) {
  basis.makeBasis(x, y, z);
  return out.setFromRotationMatrix(basis);
}

export class CastleRig {
  levels = 0;
  /** Places (monde) dans l'ordre de construction. */
  readonly slots: CastleSlot[] = [];
  /** Couronne : la carte du formulaire envoyée, debout sur le faîte du sommet, le dos vers nous (monde). */
  readonly crown = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  /** Carte du formulaire posée (monde), sa taille à l'écran (px entiers) et son coin haut gauche (px). */
  readonly form = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), depth: 1, width: 0, height: 0, left: 0, top: 0 };
  /** Départ de la carte du formulaire (sous l'écran, à droite). */
  readonly formStart = new THREE.Vector3();
  /** Repère du château (monde) : origine au sol, orientation ; distance de son centre ; hauteur, demi-largeur. */
  readonly origin = new THREE.Vector3();
  readonly quat = new THREE.Quaternion();
  depth = 4;
  height = 1;
  halfWidth = 1;
  /** Pieds au sol (x du repère du château) : ombre de contact. */
  readonly feet: number[] = [];
  /**
   * Tas de l'effondrement (monde) : une pose par place, puis la couronne (dernière) ; cartes en vrac au sol,
   * face ou dos, tournées au hasard, penchées les unes sur les autres (on les lit malgré la plongée faible),
   * étalées autour du pied et vers l'objectif. Demi-étendues (repère du château) : ombre au sol.
   */
  readonly heap: Pose[] = [];
  heapHalfX = 1;
  heapHalfZ = 1;
  private heapLocal: Pose[] = [];
  private local: LocalSlot[] = [];
  /** Hauteur du faîte du sommet (repère du château). */
  private apex = 0;
  /** Hauteur de la carte de la couronne. */
  crownHeight = 0;
  private key = '';
  private readonly v1 = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly q3 = new THREE.Quaternion();

  /** Places dans le repère du château (refaites si les étages, la taille des cartes ou les réglages changent). */
  private layout(levels: number, w: number, h: number, t: number, c: Castle) {
    const key = `${levels}|${w.toFixed(5)}|${h.toFixed(5)}|${c.lean}|${c.gap}`;
    if (key === this.key) return;
    this.key = key;
    this.levels = levels;
    const lean = THREE.MathUtils.degToRad(Math.min(Math.max(c.lean, 5), 35));
    const s = Math.sin(lean);
    const co = Math.cos(lean);
    // Écart des faîtes : base d'un tipi plus l'écart ; un plancher (long de h) doit porter sur deux faîtes
    const spacing = Math.min(2 * s + Math.max(c.gap, 0), 0.98) * h;
    const step = h * co + t;
    const local: LocalSlot[] = [];
    this.feet.length = 0;
    for (let k = 0; k < levels; k++) {
      const n = levels - k;
      const y0 = k * step;
      for (let i = 0; i < n; i++) {
        const cx = (i - (n - 1) / 2) * spacing;
        // Gauche : largeur le long de z, hauteur vers le faîte, face vers dehors (à gauche, vers le haut)
        ax.copy(Z);
        ay.set(s, co, 0);
        az.set(-co, s, 0);
        local.push({ pos: new THREE.Vector3(cx - (h / 2) * s - (t / 2) * co, y0 + (h / 2) * co + (t / 2) * s, 0), quat: quatFrom(new THREE.Quaternion(), ax, ay, az), kind: KIND_LEAN, level: k });
        // Droite : face tournée vers dedans (vue par l'ouverture du tipi : toutes les faces vues sont des
        // figures, aucun dos)
        ax.copy(Z);
        ay.set(-s, co, 0);
        az.set(-co, -s, 0);
        local.push({ pos: new THREE.Vector3(cx + (h / 2) * s + (t / 2) * co, y0 + (h / 2) * co + (t / 2) * s, 0), quat: quatFrom(new THREE.Quaternion(), ax, ay, az), kind: KIND_LEAN, level: k });
        if (k === 0) this.feet.push(cx - h * s, cx + h * s);
      }
      // Planchers : à plat sur deux faîtes voisins (longueur le long de x)
      if (k < levels - 1) {
        for (let i = 0; i < n - 1; i++) {
          const cx = (i - (n - 2) / 2) * spacing;
          local.push({ pos: new THREE.Vector3(cx, y0 + h * co + t / 2, 0), quat: quatFrom(new THREE.Quaternion(), Z, X, Y), kind: KIND_FLAT, level: k });
        }
      }
    }
    this.local = local;
    this.apex = (levels - 1) * step + h * co + t / 2;
    this.height = levels * step + t;
    this.halfWidth = ((levels - 1) * spacing) / 2 + h * s + t;
    while (this.slots.length < local.length) this.slots.push({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), kind: 0, level: 0 });
    this.slots.length = local.length;
    this.layoutHeap(levels, w, h, t);
  }

  /** Poses du tas (repère du château), tirées une fois pour cette disposition. */
  private layoutHeap(levels: number, w: number, h: number, t: number) {
    const random = seededRandom(levels * 131 + 7);
    const heap: Pose[] = [];
    const deg = THREE.MathUtils.degToRad;
    const corner = new THREE.Vector3();
    const tilt = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    let halfX = 0;
    let halfZ = 0;
    for (let j = 0; j <= this.local.length; j++) {
      const crown = j === this.local.length;
      const from = crown ? 0 : this.local[j].pos.x;
      const level = crown ? levels : this.local[j].level;
      // Étalé autour du pied (un peu plus large que lui), surtout en arrière : vers l'objectif, le tas
      // sortirait du cadre ; les cartes du haut tombent plus près du milieu
      const x = from * 1.05 + (random() - 0.5) * 0.5 * h * (1 - (0.4 * level) / Math.max(levels, 1));
      const z = (random() * 0.8 - 0.5) * h;
      const quat = new THREE.Quaternion();
      // Lettres du mot (les premières places) : face en l'air, à peu près droites (CONTACT se relit dans le
      // tas) ; les autres au hasard, face ou dos
      const letter = j < LETTER_CARDS.length && !crown;
      if (letter || random() < 0.55) quatFrom(quat, X, ay.copy(Z).negate(), Y);
      else quatFrom(quat, X, Z, az.copy(Y).negate());
      quat.premultiply(this.q1.setFromAxisAngle(Y, letter ? (random() - 0.5) * deg(60) : random() * Math.PI * 2));
      // Penchée vers l'objectif (appuyée sur une voisine), autour d'un axe presque horizontal le long de x :
      // la plongée de la caméra (11°) écraserait une carte à plat
      axis.set(1, 0, 0).applyAxisAngle(Y, (random() - 0.5) * deg(70));
      quat.premultiply(tilt.setFromAxisAngle(axis, deg((letter ? 22 : 12) + random() * 26)));
      // Coin le plus bas au sol, plus haut pour celles qui tombent d'en haut (elles finissent dessus)
      let low = Infinity;
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) low = Math.min(low, corner.set((cx * w) / 2, (cy * h) / 2, 0).applyQuaternion(quat).y);
      const y = -low + t / 2 + level * 0.035 * h * random();
      heap.push({ pos: new THREE.Vector3(x, y, z), quat });
      halfX = Math.max(halfX, Math.abs(x) + h / 2);
      halfZ = Math.max(halfZ, Math.abs(z) + h / 2);
    }
    this.heapLocal = heap;
    this.heapHalfX = halfX;
    this.heapHalfZ = halfZ;
    while (this.heap.length < heap.length) this.heap.push({ pos: new THREE.Vector3(), quat: new THREE.Quaternion() });
    this.heap.length = heap.length;
  }

  /**
   * Pose le château et la carte du formulaire pour cette image : `rig` (caméra, taille des cartes), `levels`
   * étages, `build` (0 → 1 : lacet), écran W × H (px CSS) ; `lock` : cadre du formulaire gardé (saisie en cours).
   */
  frame(rig: CardRig, levels: number, build: number, W: number, H: number, c: Castle, thickness: number, lock = false) {
    const w = rig.width;
    const h = rig.height;
    this.layout(levels, w, h, thickness, c);
    const tan = rig.tanHalf;
    const aspect = rig.viewAspect;
    const portrait = aspect <= 1.2;
    // Cadre du formulaire d'abord (gardé tel quel pendant la saisie : `lock`) : en portrait, le château se
    // place au-dessus de lui
    if (!lock) this.formRect(W, H, portrait, c, w / h);
    let size = Math.max(c.size, 0.05);
    let sx = c.x;
    let sy = c.y;
    if (portrait) {
      // Entre la phrase (sous l'en-tête : `portraitTop` px) et le haut de la carte du formulaire (un peu
      // derrière elle : `portraitOverlap`) ; au moins `portraitMin` de l'écran (téléphone court : il passe
      // derrière la carte). Place de la couronne comprise (une carte debout sur le faîte).
      const crownShare = h / (this.height + h);
      const bottom = this.form.top + c.portraitOverlap * H;
      const total = Math.max(bottom - c.portraitTop, c.portraitMin * H);
      const castlePx = total * (1 - crownShare);
      size = Math.max(castlePx / H, 0.05);
      sx = 0;
      sy = 1 - (2 * (c.portraitTop + total - castlePx / 2)) / H;
    }
    const yaw = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(c.yawFrom, c.yawTo, build));
    this.quat
      .copy(rig.cameraQuat)
      .multiply(this.q1.setFromAxisAngle(X, THREE.MathUtils.degToRad(c.pitch)))
      .multiply(this.q2.setFromAxisAngle(Y, yaw));
    // Distance : le château fait `size` de la hauteur de l'écran ; son centre à la place voulue
    const d = this.height / (2 * tan * size);
    this.depth = d;
    const hh = d * tan;
    this.origin
      .copy(rig.eye)
      .addScaledVector(rig.forward, d)
      .addScaledVector(rig.right, sx * hh * aspect)
      .addScaledVector(rig.up, sy * hh)
      .sub(this.v1.set(0, this.height / 2, 0).applyQuaternion(this.quat));
    for (let i = 0; i < this.local.length; i++) {
      const l = this.local[i];
      const slot = this.slots[i];
      slot.pos.copy(l.pos).applyQuaternion(this.quat).add(this.origin);
      slot.quat.copy(this.quat).multiply(l.quat);
      slot.kind = l.kind;
      slot.level = l.level;
    }
    for (let i = 0; i < this.heapLocal.length; i++) {
      this.heap[i].pos.copy(this.heapLocal[i].pos).applyQuaternion(this.quat).add(this.origin);
      this.heap[i].quat.copy(this.quat).multiply(this.heapLocal[i].quat);
    }
    // Couronne : debout en équilibre sur le faîte (bord bas sur l'arête), un peu penchée, tournée vers l'objectif
    // dans le plan du sol (le lacet du château défait) : on voit le dos (médaillon B), la carte s'est retournée
    const sy2 = Math.sin(yaw);
    const cy2 = Math.cos(yaw);
    quatFrom(this.q3, ax.set(-cy2, 0, -sy2), Y, az.set(sy2, 0, -cy2));
    this.q3.multiply(this.q1.setFromAxisAngle(Z, THREE.MathUtils.degToRad(-4)));
    this.crownHeight = h;
    this.crown.pos.set(0, h / 2, 0).applyQuaternion(this.q3).add(this.v1.set(0, this.apex, 0));
    this.crown.pos.applyQuaternion(this.quat).add(this.origin);
    this.crown.quat.copy(this.quat).multiply(this.q3);

    // Carte du formulaire posée dans son cadre
    this.placeForm(rig, W, H);
  }

  /**
   * Cadre de la carte du formulaire (px entiers : le formulaire HTML s'y pose au pixel près) : paysage, part
   * de la hauteur, à droite ; portrait, part de la largeur, en bas.
   */
  private formRect(W: number, H: number, portrait: boolean, c: Castle, aspectCard: number) {
    let height = portrait ? (c.portraitForm * W) / aspectCard : c.formHeight * H;
    height = Math.round(Math.min(height, H * 0.96));
    const width = Math.round(height * aspectCard);
    const cx = portrait ? W / 2 : W / 2 + (c.formX * W) / 2;
    const cy = portrait ? H - Math.max(H * 0.015, 8) - height / 2 : H / 2 - (c.formY * H) / 2;
    const f = this.form;
    f.width = width;
    f.height = height;
    f.left = Math.round(cx - width / 2);
    f.top = Math.round(cy - height / 2);
  }

  /** Carte du formulaire face à nous, à la distance où sa hauteur couvre son cadre ; départ sous l'écran. */
  private placeForm(rig: CardRig, W: number, H: number) {
    const f = this.form;
    const pxScale = H / 2 / rig.tanHalf;
    f.depth = (rig.height * pxScale) / Math.max(f.height, 1);
    this.screenPoint(f.pos, rig, f.left + f.width / 2, f.top + f.height / 2, f.depth, W, H);
    f.quat.copy(rig.cameraQuat);
    // Départ : sous l'écran à droite, un peu plus loin
    this.screenPoint(this.formStart, rig, W * (rig.viewAspect <= 1.2 ? 0.9 : 1.02), H + f.height * 0.75, f.depth * 1.15, W, H);
  }

  /** Point (monde) à l'écran (px CSS) et à la distance d le long du regard. */
  private screenPoint(out: THREE.Vector3, rig: CardRig, x: number, y: number, d: number, W: number, H: number) {
    const hh = d * rig.tanHalf;
    const nx = (x / W) * 2 - 1;
    const ny = 1 - (y / H) * 2;
    return out
      .copy(rig.eye)
      .addScaledVector(rig.forward, d)
      .addScaledVector(rig.right, nx * hh * rig.viewAspect)
      .addScaledVector(rig.up, ny * hh);
  }

  /** Point (monde) du repère du château. */
  toWorld(out: THREE.Vector3, x: number, y: number, z: number) {
    return out.set(x, y, z).applyQuaternion(this.quat).add(this.origin);
  }
}
