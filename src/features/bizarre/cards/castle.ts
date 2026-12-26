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
  /** Cadrage du portrait (`fitPortrait`) et temporaires de sa mesure. */
  private readonly fit = { key: '', size: 0.5, sx: 0, sy: 0 };
  private readonly box = { minX: 0, maxX: 0, minY: 0, maxY: 0, crown: 0 };
  private readonly mq = new THREE.Quaternion();
  private readonly mc = new THREE.Quaternion();
  private readonly mo = new THREE.Vector3();
  private readonly mp = new THREE.Vector3();
  private readonly mk = new THREE.Vector3();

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
   * étages, `build` (0 → 1 : lacet), canvas W × H (px CSS) ; `lock` : cadre du formulaire gardé (saisie en cours) ;
   * `visible` : hauteur vue (composition en 100svh : sur téléphone, le canvas en 100lvh passe sous la barre du
   * navigateur), même origine en haut.
   */
  frame(rig: CardRig, levels: number, build: number, W: number, H: number, c: Castle, thickness: number, lock = false, visible = H) {
    const HV = Math.min(Math.max(visible, 1), H);
    const w = rig.width;
    const h = rig.height;
    this.layout(levels, w, h, thickness, c);
    const tan = rig.tanHalf;
    const aspect = rig.viewAspect;
    const portrait = aspect <= 1.2;
    // Cadre du formulaire (gardé tel quel pendant la saisie : `lock`)
    if (!lock) this.formRect(W, HV, portrait, c, w / h);
    let size = Math.max(c.size, 0.05);
    let sx = c.x;
    let sy = c.y;
    if (portrait) {
      const fit = this.fitPortrait(rig, W, H, HV, w, h, c);
      size = fit.size;
      sx = fit.sx;
      sy = fit.sy;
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
    this.crownHeight = h;
    this.crownLocal(yaw, h, this.crown.pos, this.q3);
    this.crown.pos.applyQuaternion(this.quat).add(this.origin);
    this.crown.quat.copy(this.quat).multiply(this.q3);

    // Carte du formulaire posée dans son cadre
    this.placeForm(rig, W, H);
  }

  /**
   * Couronne (repère du château) : debout en équilibre sur le faîte (bord bas sur l'arête), un peu penchée,
   * tournée vers l'objectif dans le plan du sol (le lacet `yaw` du château défait) : on voit le dos (médaillon B).
   */
  private crownLocal(yaw: number, h: number, pos: THREE.Vector3, quat: THREE.Quaternion) {
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    quatFrom(quat, ax.set(-cy, 0, -sy), Y, az.set(sy, 0, -cy));
    quat.multiply(this.q1.setFromAxisAngle(Z, THREE.MathUtils.degToRad(-4)));
    return pos.set(0, h / 2, 0).applyQuaternion(quat).add(this.v1.set(0, this.apex, 0));
  }

  /**
   * Portrait : château entier à l'écran, centré, le plus grand possible (2026-12-26, demandé : il était serré
   * au-dessus de la carte du formulaire, loin et en partie derrière elle ; la carte vient ensuite par-dessus).
   * Silhouette mesurée (coins de toutes les cartes projetés, couronne comprise, aux deux lacets de la
   * construction : de biais et vu d'un peu haut, la perspective élargit et abaisse le premier plan) : sur
   * `portraitWidth` de la largeur au plus, entre la phrase (sous l'en-tête : `portraitTop` px) et le bas de
   * l'écran (`portraitBottom` px) ; le château lui-même centré, la couronne au-dessus sans passer sur la phrase.
   * Dans le repère de la caméra (indépendant de sa pose) : calculé une fois par disposition.
   */
  private fitPortrait(rig: CardRig, W: number, H: number, HV: number, w: number, h: number, c: Castle) {
    const tan = rig.tanHalf;
    const aspect = rig.viewAspect;
    const key = `${this.key}|${W}|${H}|${HV}|${tan.toFixed(5)}|${aspect.toFixed(5)}|${c.pitch}|${c.yawFrom}|${c.yawTo}|${c.portraitTop}|${c.portraitBottom}|${c.portraitWidth}`;
    const fit = this.fit;
    if (fit.key === key) return fit;
    fit.key = key;
    const top = c.portraitTop;
    const bottom = HV - c.portraitBottom;
    const avail = Math.max(bottom - top, 0.2 * HV);
    const maxW = W * Math.min(Math.max(c.portraitWidth, 0.3), 1);
    // Première estimation : hauteur seule, couronne comprise
    let size = Math.max(((avail * this.height) / (this.height + h)) / H, 0.05);
    let sx = 0;
    let sy = 0;
    const box = this.box;
    for (let iter = 0; iter < 4; iter++) {
      this.measure(box, size, sx, sy, w, h, tan, aspect, W, H, c);
      const k = Math.min(maxW / Math.max(box.maxX - box.minX, 1), avail / Math.max(box.maxY - box.crown, 1));
      size = Math.max(size * k, 0.05);
      this.measure(box, size, sx, sy, w, h, tan, aspect, W, H, c);
      // Centre : milieu de la silhouette au milieu de l'écran, château centré dans la place (couronne dessous
      // la phrase, pied au-dessus de la marge)
      sx += (W / 2 - (box.minX + box.maxX) / 2) / (W / 2);
      let dy = top + avail / 2 - (box.minY + box.maxY) / 2;
      dy = Math.max(dy, top - box.crown);
      dy = Math.min(dy, bottom - box.maxY);
      sy -= (2 * dy) / H;
    }
    fit.size = size;
    fit.sx = sx;
    fit.sy = sy;
    return fit;
  }

  /** Silhouette à l'écran (px) des cartes du château (et haut de la couronne) pour cette pose, aux deux lacets. */
  private measure(box: { minX: number; maxX: number; minY: number; maxY: number; crown: number }, size: number, sx: number, sy: number, w: number, h: number, tan: number, aspect: number, W: number, H: number, c: Castle) {
    box.minX = Infinity;
    box.maxX = -Infinity;
    box.minY = Infinity;
    box.maxY = -Infinity;
    box.crown = Infinity;
    const d = this.height / (2 * tan * size);
    const hh = d * tan;
    const q = this.mq;
    const o = this.mo;
    const p = this.mp;
    const cq = this.mc;
    const point = (crown: boolean) => {
      // Caméra : x à droite, y en haut, regard vers -z
      const z = -p.z;
      if (z <= 1e-4) return;
      const x = ((p.x / (z * tan * aspect)) * 0.5 + 0.5) * W;
      const y = (0.5 - (p.y / (z * tan)) * 0.5) * H;
      if (crown) {
        box.crown = Math.min(box.crown, y);
        return;
      }
      box.minX = Math.min(box.minX, x);
      box.maxX = Math.max(box.maxX, x);
      box.minY = Math.min(box.minY, y);
      box.maxY = Math.max(box.maxY, y);
    };
    const corners = (pos: THREE.Vector3, quat: THREE.Quaternion, crown: boolean) => {
      for (const cx of [-w / 2, w / 2]) {
        for (const cy of [-h / 2, h / 2]) {
          p.set(cx, cy, 0).applyQuaternion(quat).add(pos).applyQuaternion(q).add(o);
          point(crown);
        }
      }
    };
    for (const deg of [c.yawFrom, c.yawTo]) {
      const yaw = THREE.MathUtils.degToRad(deg);
      q.setFromAxisAngle(X, THREE.MathUtils.degToRad(c.pitch)).multiply(this.q2.setFromAxisAngle(Y, yaw));
      o.set(sx * hh * aspect, sy * hh, -d).sub(this.v1.set(0, this.height / 2, 0).applyQuaternion(q));
      for (const l of this.local) corners(l.pos, l.quat, false);
      corners(this.crownLocal(yaw, h, this.mk, cq), cq, true);
    }
  }

  /**
   * Cadre de la carte du formulaire (px entiers : le formulaire HTML s'y pose au pixel près) dans la hauteur
   * vue `H` (100svh : collée au bas du canvas, 100lvh, elle passait sous la barre de Safari ; 2026-12-26, demandé :
   * « trop bas ») : paysage, part de la hauteur, à droite ; portrait, part de la largeur (`portraitForm`), centrée
   * entre la phrase (`portraitTop`) et le bas. Téléphone court : réduite pour tenir sous la phrase, pas sous
   * `portraitFormMin` px (le formulaire n'y tiendrait plus) ; sinon elle passe sur la phrase (cachée tant que la
   * carte est devant : `writeCastle`), jamais sur le logo (`portraitHead`).
   */
  private formRect(W: number, H: number, portrait: boolean, c: Castle, aspectCard: number) {
    let height = Math.round(Math.min(c.formHeight * H, H * 0.96));
    let top = H / 2 - (c.formY * H) / 2 - height / 2;
    const cx = portrait ? W / 2 : W / 2 + (c.formX * W) / 2;
    if (portrait) {
      const margin = Math.max(H * 0.02, 12);
      const room = H - margin - c.portraitTop;
      height = Math.round((c.portraitForm * W) / aspectCard);
      if (height <= room) top = c.portraitTop + (room - height) / 2;
      else if (room >= c.portraitFormMin) {
        height = Math.floor(room);
        top = c.portraitTop;
      } else {
        height = Math.min(height, Math.floor(Math.max(c.portraitFormMin, H - margin - c.portraitHead)));
        top = H - margin - height;
      }
    }
    const f = this.form;
    f.height = height;
    f.width = Math.round(height * aspectCard);
    f.left = Math.round(cx - f.width / 2);
    f.top = Math.round(top);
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
