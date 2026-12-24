import type { WordMask } from './wordTexture';

// Liquide de l'éclatement (fin de /bizarre), sans three. Tout est déterministe et précalculé, puis
// rejoué selon le temps de l'éclatement (réversible quand on remonte) :
// - plan des gouttes : la masse liquide du ballon part en gerbe. Ligaments (chapelets de gouttes dont
//   la tête va plus vite : ils s'étirent, perlent puis se séparent) lancés vers les lettres invisibles
//   du mot (cibles réparties sur toute sa largeur, en haut des traits), embruns qui retombent au sol,
//   gros paquets qui tombent sous la fiole. Balistique avec traînée (les petites gouttes freinent plus) ;
// - film sur les lettres (grille sur le masque du mot) : chaque goutte qui touche une lettre s'y écrase
//   (tache étirée dans le sens de l'impact, gouttelettes satellites) ; le film coule vers le bas
//   (débit en épaisseur³, rigoles par une mobilité bruitée, front qui s'accroche sur le sec), laisse
//   derrière lui une pellicule mouillée, s'étale un peu de côté, glisse le long des bords en biais,
//   s'accumule en bourrelet sous les traits et y forme des gouttes qui pendent, s'étirent, se
//   détachent et tombent (sur un trait plus bas ou au sol) ; au pied des lettres, il gagne le sol ;
// - flaque au sol (grille x × profondeur, vue écrasée par la perspective) : elle reçoit les gouttes et
//   les coulures, et s'étale.
// Le film et la flaque sont enregistrés à `FPS` images par seconde (octets, racine de l'épaisseur).
// Unités : px d'écran pour les positions ; épaisseurs et réglages du film en px de référence (mot de la
// maquette), `lu` px d'écran par px de référence.

export interface LiquidTuning {
  duration: number;
  /** Pesanteur (rayons du ballon / s²). */
  gravity: number;
  /** Ligaments vers les lettres, embruns, paquets qui tombent sous la fiole (× qualité). */
  chains: number;
  spray: number;
  pour: number;
  /** Taille des gouttes (×), vitesse des embruns (rayons / s). */
  dropSize: number;
  sprayDepth: number;
  /** Film : débit (px³ → px / s), pellicule laissée (px), accroche sur le sec (part), étalement latéral. */
  flow: number;
  residual: number;
  pin: number;
  spread: number;
  /** Goutte qui pend sous un trait : épaisseur du bourrelet (px), tenue avant de se détacher (s). */
  drip: number;
  dripHold: number;
  /** Sol : écrasement de la perspective (part), profondeur de la flaque (rayons), étalement. */
  squash: number;
  floorDepth: number;
  floorSpread: number;
}

export interface LiquidSetup {
  /** Ballon au repos (px), sol (ligne de base du mot, px). */
  cx: number;
  cy: number;
  R: number;
  baseline: number;
  mask: WordMask;
  /** px d'écran par px de référence ; part de la qualité (nombre de gouttes). */
  lu: number;
  share: number;
  tuning: LiquidTuning;
}

/** Goutte en vol (px, px / s) : départ, vitesse, traînée (1 / s), rayon (px), fin (impact ou sol). */
export interface Drop {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  k: number;
  r: number;
  t0: number;
  tEnd: number;
  wobble: number;
  freq: number;
  phase: number;
  /** Ligament : goutte précédente du chapelet (-1 : aucune) et instant où le col qui les relie se rompt. */
  link: number;
  pinch: number;
}

/** Goutte qui pend sous un trait : naissance, bord (px), rayon (px), détachement, chute, impact. */
export interface Drip {
  t0: number;
  x: number;
  y: number;
  r: number;
  grow: number;
  tp: number;
  sag: number;
  tl: number;
}

interface Deposit {
  t: number;
  film: boolean;
  /** Film : px d'écran ; sol : x (px), profondeur (px avant écrasement). */
  x: number;
  y: number;
  /** Rayon de la goutte (px de référence), direction de l'impact (écran). */
  r: number;
  dx: number;
  dy: number;
  seed: number;
}

/** Images enregistrées par seconde. */
export const FPS = 30;
/** Épaisseur codée au plus (px de référence) : octet = 255 × √(h / H_MAX). */
export const H_MAX = 16;
/** Taille d'une case (px de référence). */
const CELL_REF = 3.5;
/** Pas de la simulation (s), sous-pas par image enregistrée. */
const DT = 1 / 120;
const SUBSTEPS = Math.round(1 / (DT * FPS));
/** Petites pièces du mot (part de ses cases) et écart des gouttes qui les visent (px de référence). */
const SMALL_PART = 0.04;
const PART_STEP = 12;
/** Les huit voisines d'une case. */
const NEIGHBOURS = [
  [0, -1],
  [0, 1],
  [-1, 0],
  [1, 0],
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x: number, y: number, seed: number) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Bruit de valeur 2D (0 → 1). */
function noise2(x: number, y: number, seed: number) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Position et vitesse d'une goutte (traînée linéaire, pesanteur g vers le bas de l'écran). */
export function dropAt(d: Drop, t: number, g: number, out: { x: number; y: number; vx: number; vy: number }) {
  const te = Math.max(t - d.t0, 0);
  const e = Math.exp(-d.k * te);
  const f = (1 - e) / d.k;
  const vt = g / d.k;
  out.x = d.x0 + d.vx * f;
  out.y = d.y0 + (d.vy - vt) * f + vt * te;
  out.vx = d.vx * e;
  out.vy = (d.vy - vt) * e + vt;
  return out;
}

/** Vitesse de départ pour aller de (x0, y0) à (x1, y1) en T s, avec traînée k. */
function aim(x0: number, y0: number, x1: number, y1: number, T: number, k: number, g: number) {
  const f = (1 - Math.exp(-k * T)) / k;
  const vt = g / k;
  return { vx: (x1 - x0) / f, vy: (y1 - y0 - vt * T) / f + vt };
}

/** Premier instant (après `from`) où la goutte descend sous y (bissection), ou -1. */
function timeToY(d: Drop, y: number, g: number, from: number, until: number) {
  const p = { x: 0, y: 0, vx: 0, vy: 0 };
  let lo = from;
  let hi = from;
  const step = 0.02;
  while (hi < until) {
    hi += step;
    if (dropAt(d, hi, g, p).y >= y && p.vy > 0) break;
    lo = hi;
  }
  if (hi >= until) return -1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (dropAt(d, mid, g, p).y >= y) hi = mid;
    else lo = mid;
  }
  return hi;
}

export class LiquidSim {
  readonly drops: Drop[] = [];
  readonly drips: Drip[] = [];
  /** Pesanteur (px / s²). */
  readonly g: number;
  /** Film : grille (cases), taille d'une case et coin (px d'écran). */
  readonly W: number;
  readonly H: number;
  readonly cell: number;
  readonly left: number;
  readonly top: number;
  /** Sol : grille x × profondeur, coin (px d'écran ; profondeur avant écrasement). */
  readonly FW: number;
  readonly FH: number;
  readonly floorLeft: number;
  readonly frames: number;
  /** Images enregistrées (octets), film puis sol. */
  readonly filmFrames: Uint8Array;
  readonly floorFrames: Uint8Array;
  recorded = 0;
  time = 0;

  private readonly setup: LiquidSetup;
  private readonly inside: Uint8Array;
  private readonly h: Float32Array;
  private readonly delta: Float32Array;
  private readonly mob: Float32Array;
  private active = new Int32Array(0);
  /** 0 coule droit, 1 en biais à gauche, 2 à droite, 3 des deux côtés, 4 bloqué (dessous d'un trait), 5 pied (sol). */
  private readonly kind: Uint8Array;
  private lateral = new Int32Array(0);
  private bottoms = new Int32Array(0);
  private readonly cooldown: Float32Array;
  private border = new Int32Array(0);
  private readonly fh: Float32Array;
  private readonly fdelta: Float32Array;
  private readonly fmob: Float32Array;
  private readonly events: Deposit[] = [];
  private nextEvent = 0;
  private steps = 0;
  private readonly random = rng(91);
  private builder: Generator<void, void, void> | null;
  /** Sous-pas faits dans l'image en cours. */
  private sub = 0;

  constructor(setup: LiquidSetup) {
    this.setup = setup;
    const { mask, lu, tuning, R } = setup;
    this.g = tuning.gravity * R;
    this.cell = CELL_REF * lu;
    this.left = mask.left;
    this.top = mask.top;
    this.W = Math.ceil(mask.cssWidth / this.cell);
    this.H = Math.ceil(mask.cssHeight / this.cell);
    const { W, H } = this;
    const n = W * H;
    this.inside = new Uint8Array(n);
    this.h = new Float32Array(n);
    this.delta = new Float32Array(n);
    this.mob = new Float32Array(n);
    this.cooldown = new Float32Array(n);
    this.kind = new Uint8Array(n);

    // Sol : toute la largeur du mot et un peu plus, profondeur `floorDepth` rayons
    const pad = Math.ceil((0.6 * R) / this.cell);
    this.floorLeft = this.left - pad * this.cell;
    this.FW = W + 2 * pad;
    this.FH = Math.max(4, Math.ceil((tuning.floorDepth * R) / this.cell));
    const fn = this.FW * this.FH;
    this.fh = new Float32Array(fn);
    this.fdelta = new Float32Array(fn);
    this.fmob = new Float32Array(fn);

    this.frames = Math.ceil(tuning.duration * FPS) + 2;
    this.filmFrames = new Uint8Array(this.frames * n);
    this.floorFrames = new Uint8Array(this.frames * fn);
    // Le reste (masque, rigoles, plan des gouttes) en tranches : `work`, `advanceTo`
    this.builder = this.build();
  }

  /** Mise en place découpée : quelques rangées de cases par tranche, puis le plan des gouttes. */
  private *build(): Generator<void, void, void> {
    const { mask } = this.setup;
    const { W, H } = this;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const tx = Math.min(mask.width - 1, Math.floor((x + 0.5) * this.cell * mask.res));
        const ty = Math.min(mask.height - 1, Math.floor((y + 0.5) * this.cell * mask.res));
        this.inside[y * W + x] = mask.alpha[ty * mask.width + tx] > 127 ? 1 : 0;
      }
      if (y % 16 === 15) yield;
    }
    // Listes de cases en tableaux typés (pas de tableaux JS qui vieilliraient en déchets)
    const active = new Int32Array(W * H);
    const lateral = new Int32Array(W * H);
    const bottoms = new Int32Array(W * H);
    const border = new Int32Array(3 * W * H);
    let na = 0;
    let nl = 0;
    let nb = 0;
    let nr = 0;
    const baseRow = (this.setup.baseline - this.top) / this.cell;
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && this.inside[y * W + x] === 1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!this.inside[i]) {
          // Bord extérieur : recopie d'une case voisine à l'enregistrement (lecture interpolée nette)
          let first = -1;
          let second = -1;
          for (const [dx, dy] of NEIGHBOURS) {
            if (!inside(x + dx, y + dy)) continue;
            if (first < 0) first = (y + dy) * W + x + dx;
            else if (second < 0) second = (y + dy) * W + x + dx;
          }
          if (first >= 0) {
            border[nr++] = i;
            border[nr++] = first;
            border[nr++] = second >= 0 ? second : first;
          }
          continue;
        }
        active[na++] = i;
        // Rigoles : mobilité étirée à la verticale (les coulures suivent les mêmes chemins)
        const xr = x * CELL_REF;
        const yr = y * CELL_REF;
        this.mob[i] = 0.35 + 1.3 * (0.65 * noise2(xr / 14, yr / 90, 3) + 0.35 * noise2(xr / 5, yr / 40, 4));
        if (inside(x + 1, y)) lateral[nl++] = i;
        if (inside(x, y + 1)) this.kind[i] = 0;
        else {
          const l = inside(x - 1, y + 1);
          const r = inside(x + 1, y + 1);
          if (l && r) this.kind[i] = 3;
          else if (l) this.kind[i] = 1;
          else if (r) this.kind[i] = 2;
          else if (y + 1 >= baseRow - 0.6) this.kind[i] = 5;
          else {
            this.kind[i] = 4;
            bottoms[nb++] = i;
          }
        }
      }
      if (y % 3 === 2) yield;
    }
    this.active = active.slice(0, na);
    this.lateral = lateral.slice(0, nl);
    this.bottoms = bottoms.slice(0, nb);
    this.border = border.slice(0, nr);
    yield;
    for (let y = 0; y < this.FH; y++) {
      for (let x = 0; x < this.FW; x++) this.fmob[y * this.FW + x] = 0.4 + 1.2 * noise2((x * CELL_REF) / 18, (y * CELL_REF) / 18, 7);
      if (y % 4 === 3) yield;
    }
    yield* this.plan();
    this.record();
  }

  /** Toutes les images enregistrées. */
  get done() {
    return this.recorded >= this.frames;
  }

  /** Une tranche de calcul (mise en place, puis un sous-pas) ; `false` une fois tout enregistré. */
  work() {
    if (this.builder) {
      if (this.builder.next().done) this.builder = null;
      return true;
    }
    if (this.done) return false;
    this.substep();
    return !this.done;
  }

  private finishBuild() {
    while (this.builder) if (this.builder.next().done) this.builder = null;
  }

  // Plan des gouttes ----------------------------------------------------------------------------------

  private *plan(): Generator<void, void, void> {
    const { cx, cy, R, baseline, lu, share, tuning } = this.setup;
    const random = rng(7);
    const g = this.g;
    const size = tuning.dropSize * lu;
    const squash = tuning.squash;
    const depthMax = tuning.floorDepth * R;
    // Départ dans le liquide du ballon : demi-disque bas (le niveau est au centre)
    const start = () => {
      const a = Math.PI * (0.05 + 0.9 * random());
      const rho = 0.88 * R * Math.sqrt(random());
      return { x: cx + Math.cos(a) * rho * (random() < 0.5 ? -1 : 1), y: cy + Math.sin(a) * rho * 0.95 + 0.02 * R };
    };
    const drag = (r: number) => Math.max(0.08, 3 / Math.max(r / lu, 0.5));
    const toFloor = (d: Drop, depth: number) => {
      const yl = baseline + depth * squash;
      const tl = timeToY(d, yl, g, d.t0 + 0.01, tuning.duration + 2);
      d.tEnd = tl < 0 ? tuning.duration + 2 : tl;
      if (tl < 0) return;
      const p = dropAt(d, tl, g, { x: 0, y: 0, vx: 0, vy: 0 });
      const sp = Math.hypot(p.vx, p.vy) || 1;
      this.events.push({ t: tl, film: false, x: p.x, y: depth, r: d.r / lu, dx: p.vx / sp, dy: p.vy / sp, seed: random() * 1e4 });
    };
    const wob = (d: Drop) => {
      const big = Math.min(1, d.r / (10 * lu));
      d.wobble = 0.22 * big * (0.5 + 0.5 * random());
      d.freq = 14 - 6 * big;
      d.phase = random() * Math.PI * 2;
    };

    // Ligaments vers les lettres : une cible par bande verticale du mot, en haut d'un trait
    const runs = this.runs();
    // Tous les jets vers les lettres quelle que soit la qualité : le mot doit se révéler pareil
    const chains = Math.round(tuning.chains);
    if (runs.length) {
      const minX = runs[0].x;
      const maxX = runs[runs.length - 1].x;
      for (let c = 0; c < chains; c++) {
        const bandX = minX + ((c + random()) / chains) * (maxX - minX);
        let best = runs[0];
        for (const run of runs) if (Math.abs(run.x - bandX) < Math.abs(best.x - bandX)) best = run;
        const column = runs.filter((run) => run.x === best.x);
        const run = column[Math.floor(random() * column.length)];
        const tx = this.left + (run.x + 0.5) * this.cell;
        const ty = this.top + (run.y0 + Math.min(run.length * (0.06 + 0.16 * random()), 22 / CELL_REF)) * this.cell;
        const s = start();
        const dist = Math.hypot(tx - s.x, ty - s.y) / R;
        const T = 0.13 + 0.085 * dist + 0.05 * random();
        const head = (8 + 6 * random()) * size;
        const beads = 2 + Math.floor(random() * 3);
        for (let b = 0; b <= beads; b++) {
          const r = b === 0 ? head : head * (0.45 + 0.35 * random());
          const k = drag(r);
          const v = aim(s.x, s.y, tx, ty, T, k, g);
          const f = b === 0 ? 1 : 1 - (0.012 + 0.02 * random()) * b;
          const lag = 0.02 * b * random();
          const d: Drop = { x0: s.x - v.vx * lag, y0: s.y - v.vy * lag, vx: v.vx * f, vy: v.vy * f, k, r, t0: 0, tEnd: 0, wobble: 0, freq: 0, phase: 0, link: -1, pinch: 0 };
          wob(d);
          if (b > 0) {
            d.link = this.drops.length - 1;
            d.pinch = 0.05 + 0.05 * b + 0.06 * random();
          }
          const Th = T / f + lag;
          const p = dropAt(d, Th, g, { x: 0, y: 0, vx: 0, vy: 0 });
          if (this.insideAt(p.x, p.y)) {
            d.tEnd = Th;
            const sp = Math.hypot(p.vx, p.vy) || 1;
            this.events.push({ t: Th, film: true, x: p.x, y: p.y, r: r / lu, dx: p.vx / sp, dy: p.vy / sp, seed: random() * 1e4 });
          } else {
            toFloor(d, (0.02 + 0.06 * random()) * depthMax);
          }
          this.drops.push(d);
        }
        yield;
      }
    }

    // Petites pièces du mot (l'accent) : gouttes visées sur toute leur surface (les jets vers le haut des
    // traits ne les mouillaient qu'en partie : accent rongé)
    const targets: { x: number; y: number }[] = [];
    yield* this.partTargets(random, targets);
    for (const target of targets) {
      const s = start();
      const r = (5.5 + 3 * random()) * size;
      const k = drag(r);
      const dist = Math.hypot(target.x - s.x, target.y - s.y) / R;
      const T = 0.15 + 0.085 * dist + 0.1 * random();
      const v = aim(s.x, s.y, target.x, target.y, T, k, g);
      const d: Drop = { x0: s.x, y0: s.y, vx: v.vx, vy: v.vy, k, r, t0: 0, tEnd: 0, wobble: 0, freq: 0, phase: 0, link: -1, pinch: 0 };
      wob(d);
      const p = dropAt(d, T, g, { x: 0, y: 0, vx: 0, vy: 0 });
      if (this.insideAt(p.x, p.y)) {
        d.tEnd = T;
        const sp = Math.hypot(p.vx, p.vy) || 1;
        this.events.push({ t: T, film: true, x: p.x, y: p.y, r: r / lu, dx: p.vx / sp, dy: p.vy / sp, seed: random() * 1e4 });
      } else {
        toFloor(d, (0.02 + 0.06 * random()) * depthMax);
      }
      this.drops.push(d);
    }
    yield;

    // Embruns : petites gouttes vives dans toutes les directions (vers le haut surtout), au sol
    const spray = Math.round(tuning.spray * share);
    for (let i = 0; i < spray; i++) {
      const s = start();
      const r = (1.4 + 3.6 * random() ** 2) * size;
      const a = -Math.PI / 2 + (random() - 0.5) * Math.PI * 1.5;
      const sp = (2.5 + 5 * random()) * R;
      const d: Drop = { x0: s.x, y0: s.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, k: drag(r), r, t0: 0, tEnd: 0, wobble: 0, freq: 0, phase: 0, link: -1, pinch: 0 };
      wob(d);
      toFloor(d, (0.1 + 0.9 * random() ** 0.7) * depthMax * tuning.sprayDepth);
      this.drops.push(d);
      if (i % 16 === 15) yield;
    }

    // Gros paquets : la moitié basse du liquide tombe sous la fiole et s'y étale
    const pour = Math.round(tuning.pour * share);
    for (let i = 0; i < pour; i++) {
      const s = start();
      const r = (9 + 9 * random()) * size;
      const a = Math.PI * (0.15 + 0.7 * random());
      const sp = (0.3 + 1.6 * random()) * R;
      const d: Drop = { x0: s.x, y0: s.y, vx: Math.cos(a) * sp * 1.6, vy: Math.sin(a) * sp, k: drag(r), r, t0: 0, tEnd: 0, wobble: 0, freq: 0, phase: 0, link: -1, pinch: 0 };
      wob(d);
      toFloor(d, (0.05 + 0.4 * random()) * depthMax);
      this.drops.push(d);
      if (i % 4 === 3) yield;
    }
    this.events.sort((a, b) => a.t - b.t);
    yield;
  }

  /**
   * Cibles des petites pièces du mot (moins de `SMALL_PART` de ses cases, d'un seul tenant : l'accent) :
   * une case tous les `PART_STEP` px de référence sur toute leur surface, un peu décalées. En tranches
   * (toutes les 8 rangées parcourues).
   */
  private *partTargets(random: () => number, targets: { x: number; y: number }[]): Generator<void, void, void> {
    const { W, H, inside } = this;
    const label = new Int32Array(W * H).fill(-1);
    const parts: number[][] = [];
    let total = 0;
    const stack: number[] = [];
    for (let i = 0; i < W * H; i++) {
      if (i % (8 * W) === 0) yield;
      if (!inside[i] || label[i] >= 0) continue;
      const cells: number[] = [];
      label[i] = parts.length;
      stack.push(i);
      while (stack.length) {
        const c = stack.pop() as number;
        cells.push(c);
        const x = c % W;
        const y = (c - x) / W;
        for (const [dx, dy] of NEIGHBOURS) {
          if (dx !== 0 && dy !== 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const j = ny * W + nx;
          if (inside[j] && label[j] < 0) {
            label[j] = parts.length;
            stack.push(j);
          }
        }
      }
      parts.push(cells);
      total += cells.length;
    }
    const step = Math.max(1, Math.round(PART_STEP / CELL_REF));
    for (const cells of parts) {
      if (cells.length >= SMALL_PART * total) continue;
      for (const c of cells) {
        const x = c % W;
        const y = (c - x) / W;
        if (x % step !== 0 || y % step !== 0) continue;
        targets.push({ x: this.left + (x + 0.5 + (random() - 0.5) * 0.6 * step) * this.cell, y: this.top + (y + 0.5 + (random() - 0.5) * 0.6 * step) * this.cell });
      }
    }
  }

  /** Traits du mot : colonnes de cases intérieures, par tronçon vertical (haut, longueur). */
  private runs() {
    const runs: { x: number; y0: number; length: number }[] = [];
    for (let x = 0; x < this.W; x++) {
      let y = 0;
      while (y < this.H) {
        if (!this.inside[y * this.W + x]) {
          y++;
          continue;
        }
        const y0 = y;
        while (y < this.H && this.inside[y * this.W + x]) y++;
        if (y - y0 >= 3) runs.push({ x, y0, length: y - y0 });
      }
    }
    return runs;
  }

  private insideAt(px: number, py: number) {
    const x = Math.floor((px - this.left) / this.cell);
    const y = Math.floor((py - this.top) / this.cell);
    return x >= 0 && y >= 0 && x < this.W && y < this.H && this.inside[y * this.W + x] === 1;
  }

  // Simulation ----------------------------------------------------------------------------------------

  /** Avance jusqu'à l'instant `t` (enregistrement compris). */
  advanceTo(t: number) {
    this.finishBuild();
    const last = Math.min(this.frames - 1, Math.ceil(t * FPS) + 1);
    while (this.recorded <= last) this.substep();
  }

  /** Un sous-pas ; l'image est enregistrée au dernier sous-pas de chacune. */
  private substep() {
    this.step();
    if (++this.sub >= SUBSTEPS) {
      this.sub = 0;
      this.record();
    }
  }

  private step() {
    const { tuning } = this.setup;
    this.time += DT;
    while (this.nextEvent < this.events.length && this.events[this.nextEvent].t <= this.time) {
      const e = this.events[this.nextEvent++];
      if (e.film) this.depositFilm(e);
      else this.depositFloor(e.x, e.y, e.r, e.dx, e.seed);
    }
    const { W, h, delta, mob, kind } = this;
    const hres = tuning.residual;
    const K = tuning.flow;
    const pin = tuning.pin;
    const foot = 1.5 * DT;
    // Écoulement vers le bas (débit en épaisseur³ au-dessus de la pellicule)
    for (let a = 0; a < this.active.length; a++) {
      const i = this.active[a];
      const ex = h[i] - hres;
      if (ex <= 0.001) continue;
      let q = (K * ex * ex * ex * mob[i] * DT) / CELL_REF;
      if (q > 0.45 * ex) q = 0.45 * ex;
      const k = kind[i];
      if (k === 4) continue;
      if (k === 5) {
        // Pied de la lettre : le liquide s'y accumule en bourrelet, le trop-plein gagne le sol
        const take = ex * Math.min(1, foot * ex);
        delta[i] -= take;
        const x = (i % W) + (this.FW - W) / 2;
        this.fdelta[x] += take;
        continue;
      }
      if (k === 0) {
        const j = i + W;
        if (h[j] < hres * 0.5) q *= pin;
        delta[i] -= q;
        delta[j] += q;
      } else {
        q *= 0.6;
        const l = k === 1 || k === 3;
        const r = k === 2 || k === 3;
        const share = l && r ? 0.5 : 1;
        if (l) {
          delta[i] -= q * share;
          delta[i + W - 1] += q * share;
        }
        if (r) {
          delta[i] -= q * share;
          delta[i + W + 1] += q * share;
        }
      }
    }
    // Étalement latéral (sur l'excès seulement : la pellicule reste)
    const D = tuning.spread;
    for (let a = 0; a < this.lateral.length; a++) {
      const i = this.lateral[a];
      const ei = h[i] - hres;
      const ej = h[i + 1] - hres;
      if (ei <= 0 && ej <= 0) continue;
      const m = (ei + ej) * 0.5;
      const flux = D * Math.min(1, m * m * 0.15 + 0.03) * (ei - ej);
      let f = ei > ej ? Math.min(flux, 0.2 * Math.max(ei, 0)) : Math.max(flux, -0.2 * Math.max(ej, 0));
      // Le front s'accroche sur le sec
      if (h[f > 0 ? i + 1 : i] < hres * 0.5) f *= pin;
      delta[i] -= f;
      delta[i + 1] += f;
    }
    for (let a = 0; a < this.active.length; a++) {
      const i = this.active[a];
      h[i] = Math.max(0, h[i] + delta[i]);
      delta[i] = 0;
    }
    // Gouttes sous les traits
    if (++this.steps % 4 === 0) this.drips_();
    if (this.steps % 2 === 0) this.stepFloor(DT * 2);
  }

  private drips_() {
    const { tuning, lu, R } = this.setup;
    const { W, h } = this;
    const hres = tuning.residual;
    for (let a = 0; a < this.bottoms.length; a++) {
      const i = this.bottoms[a];
      if (h[i] < tuning.drip || this.cooldown[i] > this.time) continue;
      let volume = 0;
      for (let dx = -2; dx <= 2; dx++) {
        for (const j of [i + dx, i + dx - W]) {
          if (j < 0 || !this.inside[j]) continue;
          const take = Math.max(0, h[j] - hres) * 0.85;
          h[j] -= take;
          volume += take * CELL_REF * CELL_REF;
        }
      }
      for (let dx = -3; dx <= 3; dx++) if (i + dx >= 0) this.cooldown[i + dx] = this.time + 0.5;
      const rRef = Math.min(Math.cbrt((3 * volume) / (4 * Math.PI)), 9);
      const col = i % W;
      const row = Math.floor(i / W);
      const x = this.left + (col + 0.5) * this.cell;
      const y = this.top + (row + 1) * this.cell;
      const r = rRef * lu;
      const grow = 0.12 + 0.012 * rRef;
      const tp = this.time + grow + tuning.dripHold * (0.6 + 0.8 * this.random());
      const sag = 0.9 * r;
      // Chute : sur un trait plus bas (même colonne) ou au sol
      let landRow = -1;
      for (let y2 = row + 2; y2 < this.H; y2++) {
        if (this.inside[y2 * W + col]) {
          landRow = y2;
          break;
        }
      }
      const y0 = y + sag + r;
      const yl = landRow >= 0 ? this.top + landRow * this.cell : this.setup.baseline;
      const tl = tp + Math.sqrt((2 * Math.max(yl - y0, 1)) / this.g);
      this.drips.push({ t0: this.time, x, y, r, grow, tp, sag, tl });
      const deposit: Deposit = landRow >= 0
        ? { t: tl, film: true, x, y: yl + this.cell * 0.5, r: rRef, dx: 0, dy: 1, seed: this.random() * 1e4 }
        : { t: tl, film: false, x, y: (0.01 + 0.04 * this.random()) * tuning.floorDepth * R, r: rRef, dx: 0, dy: 1, seed: this.random() * 1e4 };
      this.insertEvent(deposit);
    }
  }

  private insertEvent(e: Deposit) {
    let i = this.events.length;
    while (i > this.nextEvent && this.events[i - 1].t > e.t) i--;
    this.events.splice(i, 0, e);
  }

  /** Tache d'une goutte sur une lettre : ellipse étirée dans le sens de l'impact, satellites. */
  private depositFilm(e: Deposit) {
    const { W, H, h } = this;
    const random = rng(e.seed);
    const volume = (4 / 3) * Math.PI * e.r ** 3;
    const cx = (e.x - this.left) / this.cell;
    const cy = (e.y - this.top) / this.cell;
    const rr = (1.6 * e.r) / CELL_REF;
    const stretch = 1.35;
    const blobs: [number, number, number, number][] = [[cx + e.dx * rr * 0.25, cy + e.dy * rr * 0.25, rr, 0.85]];
    const sats = 3 + Math.floor(random() * 4);
    for (let s = 0; s < sats; s++) {
      const a = Math.atan2(e.dy, e.dx) + (random() - 0.5) * 2.6;
      const dist = rr * (1.2 + 0.9 * random());
      blobs.push([cx + Math.cos(a) * dist, cy + Math.sin(a) * dist, rr * (0.15 + 0.15 * random()), 0.15 / sats]);
    }
    const fingers = 5 + Math.floor(random() * 4);
    const phase = random() * 6.283;
    for (const [bx, by, br, share] of blobs) {
      const reach = Math.ceil(br * stretch + 1);
      let sum = 0;
      const weights: number[] = [];
      const cells: number[] = [];
      for (let y = Math.floor(by - reach); y <= by + reach; y++) {
        for (let x = Math.floor(bx - reach); x <= bx + reach; x++) {
          const u = x + 0.5 - bx;
          const v = y + 0.5 - by;
          // Repère de l'impact : étiré le long de sa direction
          const along = (u * e.dx + v * e.dy) / (br * stretch);
          const across = (-u * e.dy + v * e.dx) / br;
          const d2 = along * along + across * across;
          if (d2 >= 1) continue;
          const ang = Math.atan2(v, u);
          const w = (1 - d2) * (0.7 + 0.3 * Math.cos(fingers * ang + phase));
          sum += w;
          if (x < 0 || y < 0 || x >= W || y >= H || !this.inside[y * W + x]) continue;
          weights.push(w);
          cells.push(y * W + x);
        }
      }
      if (sum <= 0) continue;
      const scale = (volume * share) / (sum * CELL_REF * CELL_REF);
      for (let k = 0; k < cells.length; k++) h[cells[k]] += weights[k] * scale;
    }
  }

  /** Goutte au sol : disque un peu étiré en x (px d'écran ; profondeur avant écrasement). */
  private depositFloor(px: number, depth: number, rRef: number, dx: number, seed: number) {
    const random = rng(seed);
    const volume = (4 / 3) * Math.PI * rRef ** 3;
    const cx = (px - this.floorLeft) / this.cell;
    const cy = depth / this.cell;
    const rr = (2.3 * rRef) / CELL_REF;
    const ox = dx * rr * 0.4;
    const reach = Math.ceil(rr * 1.4 + 1);
    let sum = 0;
    const weights: number[] = [];
    const cells: number[] = [];
    const phase = random() * 6.283;
    for (let y = Math.floor(cy - reach); y <= cy + reach; y++) {
      for (let x = Math.floor(cx + ox - reach); x <= cx + ox + reach; x++) {
        const u = (x + 0.5 - cx - ox) / (rr * 1.3);
        const v = (y + 0.5 - cy) / rr;
        const d2 = u * u + v * v;
        if (d2 >= 1) continue;
        const w = (1 - d2) * (0.8 + 0.2 * Math.cos(6 * Math.atan2(v, u) + phase));
        sum += w;
        if (x < 0 || y < 0 || x >= this.FW || y >= this.FH) continue;
        weights.push(w);
        cells.push(y * this.FW + x);
      }
    }
    if (sum <= 0) return;
    const scale = volume / (sum * CELL_REF * CELL_REF);
    for (let k = 0; k < cells.length; k++) this.fh[cells[k]] += weights[k] * scale;
  }

  /** Flaque : étalement isotrope de l'excès (plus vite là où elle est épaisse). */
  private stepFloor(dt: number) {
    const { FW, FH, fh, fdelta, fmob } = this;
    const { tuning } = this.setup;
    const fres = tuning.residual * 0.7;
    const D = tuning.floorSpread * dt * 60;
    for (let y = 0; y < FH; y++) {
      for (let x = 0; x < FW; x++) {
        const i = y * FW + x;
        const ei = fh[i] - fres;
        if (x + 1 < FW) {
          const ej = fh[i + 1] - fres;
          if (ei > 0 || ej > 0) {
            const m = Math.max(ei, ej, 0);
            const flux = D * Math.min(1, m * m * 0.12) * fmob[i] * (ei - ej);
            const f = ei > ej ? Math.min(flux, 0.2 * Math.max(ei, 0)) : Math.max(flux, -0.2 * Math.max(ej, 0));
            fdelta[i] -= f;
            fdelta[i + 1] += f;
          }
        }
        if (y + 1 < FH) {
          const ej = fh[i + FW] - fres;
          if (ei > 0 || ej > 0) {
            const m = Math.max(ei, ej, 0);
            const flux = D * Math.min(1, m * m * 0.12) * fmob[i] * (ei - ej);
            const f = ei > ej ? Math.min(flux, 0.2 * Math.max(ei, 0)) : Math.max(flux, -0.2 * Math.max(ej, 0));
            fdelta[i] -= f;
            fdelta[i + FW] += f;
          }
        }
      }
    }
    for (let i = 0; i < fh.length; i++) {
      fh[i] = Math.max(0, fh[i] + fdelta[i]);
      fdelta[i] = 0;
    }
  }

  private record() {
    if (this.recorded >= this.frames) return;
    const n = this.W * this.H;
    const film = this.filmFrames.subarray(this.recorded * n, (this.recorded + 1) * n);
    const enc = (v: number) => Math.round(255 * Math.sqrt(Math.min(v / H_MAX, 1)));
    for (let a = 0; a < this.active.length; a++) {
      const i = this.active[a];
      film[i] = enc(this.h[i]);
    }
    for (let b = 0; b < this.border.length; b += 3) film[this.border[b]] = Math.max(film[this.border[b + 1]], film[this.border[b + 2]]);
    const fn = this.FW * this.FH;
    const floor = this.floorFrames.subarray(this.recorded * fn, (this.recorded + 1) * fn);
    for (let i = 0; i < fn; i++) floor[i] = enc(this.fh[i]);
    this.recorded++;
  }

  /** Image enregistrée à l'instant t : indice et part vers la suivante. */
  frameAt(t: number) {
    const f = Math.min(Math.max(t, 0) * FPS, this.frames - 1);
    const k = Math.min(Math.floor(f), this.frames - 2);
    return { k, mix: Math.min(1, f - k) };
  }

  /** Deux images consécutives entrelacées (RG) : film ou sol. */
  pack(k: number, floor: boolean, out: Uint8Array) {
    const n = floor ? this.FW * this.FH : this.W * this.H;
    const src = floor ? this.floorFrames : this.filmFrames;
    const a = src.subarray(k * n, (k + 1) * n);
    const b = src.subarray((k + 1) * n, (k + 2) * n);
    for (let i = 0; i < n; i++) {
      out[i * 2] = a[i];
      out[i * 2 + 1] = b[i];
    }
  }
}

/** Pose d'une goutte qui pend (perle, col, satellite) : jusqu'à trois primitives. */
export interface Blob {
  x: number;
  y: number;
  r: number;
  dx: number;
  dy: number;
  /** Traînée (px, le long de -d), aplatissement (rayon le long / rayon en travers), masse conservée. */
  len: number;
  aspect: number;
  smear: number;
}

/**
 * Primitives d'une goutte qui pend à l'instant `t` (aucune avant sa naissance ni après sa chute) :
 * la perle grossit sous le bord, s'étire au bout d'un col qui s'amincit, se détache (le col remonte,
 * un satellite suit) et tombe. `exposure` : flou de bougé (s).
 */
export function dripBlobs(d: Drip, t: number, g: number, exposure: number, out: Blob[]) {
  out.length = 0;
  if (t < d.t0 || t >= d.tl) return out;
  const tau = t - d.t0;
  const k = Math.min(1, tau / d.grow);
  const rb = d.r * Math.cbrt(k * k * (3 - 2 * k));
  if (t < d.tp) {
    // Perle accrochée : elle descend lentement en étirant son col
    const hang = Math.max(0, t - d.t0 - d.grow);
    const span = Math.max(d.tp - d.t0 - d.grow, 0.01);
    const s = hang / span;
    const y = d.y + d.sag * (0.5 + 0.5 * k) + d.r * 0.6 * s * s;
    out.push({ x: d.x, y, r: rb, dx: 0, dy: 1, len: 0, aspect: 1 + 0.12 * s, smear: 0 });
    const neck = rb * (0.55 - 0.3 * s);
    if (neck > 0.4) out.push({ x: d.x, y: y - rb * 0.3, r: neck, dx: 0, dy: 1, len: y - rb * 0.3 - (d.y - 2), aspect: 1, smear: 0 });
    return out;
  }
  // Chute libre ; le col se rétracte vers le bord, un satellite suit
  const fall = t - d.tp;
  const y0 = d.y + d.sag + d.r * 0.6;
  const v = g * fall;
  const y = y0 + 0.5 * g * fall * fall;
  const blur = v * exposure;
  out.push({ x: d.x, y, r: d.r, dx: 0, dy: 1, len: blur, aspect: 1 + Math.min(0.25, v / (60 * d.r + 1) * 0.1), smear: 1 });
  const retract = Math.max(0, 1 - fall / 0.12);
  if (retract > 0) {
    const neck = d.r * 0.25 * retract;
    const top = d.y - 2;
    const len = (y0 - d.r * 0.3 - top) * retract;
    if (neck > 0.3) out.push({ x: d.x, y: top + len, r: neck, dx: 0, dy: 1, len, aspect: 1, smear: 0 });
  }
  const sat = Math.max(0, fall - 0.03);
  if (sat > 0) {
    const ys = y0 - d.r * 0.4 + 0.5 * g * sat * sat;
    out.push({ x: d.x, y: ys, r: d.r * 0.28, dx: 0, dy: 1, len: g * sat * exposure, aspect: 1, smear: 1 });
  }
  return out;
}
