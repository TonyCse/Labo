import type { WordMask } from './wordTexture';

// Liquide de l'éclatement (fin de /bizarre), sans three. Tout est déterministe et précalculé, puis
// rejoué selon le temps de l'éclatement (réversible quand on remonte) :
// - plan des gouttes : la masse liquide du ballon part en filets continus (perles reliées dont la tête va
//   plus vite : ils s'étirent sans se rompre), versés sur les bords hauts des traits de chaque lettre
//   (barres comprises) et sous la fiole. Balistique avec traînée. Aucune gouttelette (demandé le
//   2026-12-25 : ni embruns, ni gouttes qui tombent, ni chapelets qui perlent) ;
// - film sur les lettres (grille sur le masque du mot) : chaque perle qui touche une lettre s'y écrase
//   (tache étirée dans le sens de l'impact) ; le film coule vers le bas
//   (débit en épaisseur³, rigoles par une mobilité bruitée, front qui s'accroche sur le sec), laisse
//   derrière lui une pellicule mouillée, s'étale un peu de côté, glisse le long des bords en biais,
//   s'accumule en bourrelet sous les traits ; au pied des lettres, il gagne le sol ;
// - flaque au sol (grille x × profondeur, vue écrasée par la perspective) : elle reçoit les gouttes et
//   les coulures, et s'étale.
// Le film et la flaque sont enregistrés à `FPS` images par seconde (octets, racine de l'épaisseur).
// Unités : px d'écran pour les positions ; épaisseurs et réglages du film en px de référence (mot de la
// maquette), `lu` px d'écran par px de référence.

export interface LiquidTuning {
  duration: number;
  /** Pesanteur (rayons du ballon / s²). */
  gravity: number;
  /** Filets vers les lettres (en tout), perles par filet, volume (×), filets vers le sol (× qualité). */
  streams: number;
  beads: number;
  volume: number;
  pour: number;
  /** Taille des gouttes (×). */
  dropSize: number;
  /** Petites pièces du mot (l'accent) : part des cibles gardées (0 : aucune goutte visée, 1 : couvertes). */
  accent: number;
  /** Film : débit (px³ → px / s), pellicule laissée (px), accroche sur le sec (part), étalement latéral, coulures qui serpentent (part en biais). */
  flow: number;
  residual: number;
  pin: number;
  spread: number;
  meander: number;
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

/** Perle en vol (px, px / s) : départ, vitesse, traînée (1 / s), rayon (px), fin (impact ou sol). */
export interface Drop {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  k: number;
  r: number;
  t0: number;
  tEnd: number;
  /**
   * Filet : perle précédente (-1 : aucune), rayon du col qui les relie (part du plus petit rayon), point
   * d'arrivée (px : le col y reste accroché une fois la précédente posée).
   */
  link: number;
  neck: number;
  ex: number;
  ey: number;
  /** Perle la plus récente du jet jusqu'à cet instant (s) : reliée à la masse liquide (son départ). */
  feed: number;
}

/** Bord haut d'un trait : rangée et cases de début et de fin. */
interface Segment {
  y: number;
  x0: number;
  x1: number;
}

interface Deposit {
  t: number;
  film: boolean;
  /** Film : px d'écran ; sol : x (px), profondeur (px avant écrasement). */
  x: number;
  y: number;
  /** Rayon de la goutte (px de référence), volume versé (px³ de référence), direction de l'impact (écran). */
  r: number;
  v: number;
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
/** Petites pièces du mot (part de ses cases). Accent de Ratfern : 4,3 % du mot ; lettres : 12 % au moins. */
const SMALL_PART = 0.07;
/** Durée d'émission des jets : la masse liquide se vide (s). */
export const EMIT = 0.2;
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

export class LiquidSim {
  readonly drops: Drop[] = [];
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
  /** Cases des petites pièces laissées sèches (morsures de l'accent) : murs pour le film, sans recopie de bord. */
  private readonly locked: Uint8Array;
  /** Petites pièces du mot (l'accent), lettres : leurs cases. */
  private small: number[][] = [];
  private letters: number[][] = [];
  private readonly h: Float32Array;
  private readonly delta: Float32Array;
  private readonly mob: Float32Array;
  /** Coulures qui serpentent : part du débit envoyée en biais (signe : côté). */
  private readonly lean: Float32Array;
  private active = new Int32Array(0);
  /** 0 coule droit, 1 en biais à gauche, 2 à droite, 3 des deux côtés, 4 bloqué (dessous d'un trait : bourrelet), 5 pied (sol). */
  private readonly kind: Uint8Array;
  private lateral = new Int32Array(0);
  private border = new Int32Array(0);
  private readonly fh: Float32Array;
  private readonly fdelta: Float32Array;
  private readonly fmob: Float32Array;
  private readonly events: Deposit[] = [];
  private nextEvent = 0;
  private steps = 0;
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
    this.locked = new Uint8Array(n);
    this.h = new Float32Array(n);
    this.delta = new Float32Array(n);
    this.mob = new Float32Array(n);
    this.lean = new Float32Array(n);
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
    const { mask, tuning } = this.setup;
    const { W, H } = this;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const tx = Math.min(mask.width - 1, Math.floor((x + 0.5) * this.cell * mask.res));
        const ty = Math.min(mask.height - 1, Math.floor((y + 0.5) * this.cell * mask.res));
        this.inside[y * W + x] = mask.alpha[ty * mask.width + tx] > 127 ? 1 : 0;
      }
      if (y % 16 === 15) yield;
    }
    // Petites pièces (l'accent) et leurs morsures, avant les listes (les morsures sont des murs)
    yield* this.findParts();
    this.carveBites();
    yield;
    // Listes de cases en tableaux typés (pas de tableaux JS qui vieilliraient en déchets)
    const active = new Int32Array(W * H);
    const lateral = new Int32Array(W * H);
    const border = new Int32Array(3 * W * H);
    let na = 0;
    let nl = 0;
    let nr = 0;
    const baseRow = (this.setup.baseline - this.top) / this.cell;
    const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && this.inside[y * W + x] === 1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!this.inside[i]) {
          // Morsure de l'accent : reste sèche, le front du film s'y arrête (pas de recopie)
          if (this.locked[i]) continue;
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
        this.mob[i] = 0.35 + 1.3 * (0.65 * noise2(xr / 14, yr / 55, 3) + 0.35 * noise2(xr / 5, yr / 24, 4));
        this.lean[i] = tuning.meander * (2 * noise2(xr / 36, yr / 46, 5) - 1);
        if (inside(x + 1, y)) lateral[nl++] = i;
        if (inside(x, y + 1)) this.kind[i] = 0;
        else {
          const l = inside(x - 1, y + 1);
          const r = inside(x + 1, y + 1);
          if (l && r) this.kind[i] = 3;
          else if (l) this.kind[i] = 1;
          else if (r) this.kind[i] = 2;
          else if (y + 1 >= baseRow - 0.6) this.kind[i] = 5;
          else this.kind[i] = 4;
        }
      }
      if (y % 3 === 2) yield;
    }
    this.active = active.slice(0, na);
    this.lateral = lateral.slice(0, nl);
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
    const beads = Math.max(2, Math.round(tuning.beads));
    // Départ dans la masse liquide du ballon (autour de son centre, sous le niveau) : les filets en
    // jaillissent comme des bras, reliés à elle tant qu'elle se vide
    const start = () => {
      const a = Math.PI * (0.05 + 0.9 * random());
      const rho = 0.4 * R * Math.sqrt(random());
      return { x: cx + Math.cos(a) * rho * (random() < 0.5 ? -1 : 1) * 1.3, y: cy + Math.sin(a) * rho * 0.7 + 0.25 * R };
    };
    const drag = (r: number) => Math.max(0.08, 3 / Math.max(r / lu, 0.5));
    const p = { x: 0, y: 0, vx: 0, vy: 0 };

    // Filet : jet continu, perles émises l'une après l'autre depuis la masse liquide sur la même
    // trajectoire (comme l'eau d'un tuyau), reliées sans rupture, versées au même endroit (`land` :
    // point d'arrivée selon la part u du jet, px ; `depth` : au sol). Pas de gouttelettes.
    const profile = (u: number) => (u === 0 ? 1.12 : 0.5 + 0.5 * Math.pow(1 - u, 0.65));
    // Volume d'un filet : celui de 11 perles de ce profil (× `volume`), partagé entre ses perles
    let unit = 0;
    let shares = 0;
    for (let b = 0; b < 11; b++) unit += profile(b / 10) ** 3;
    for (let b = 0; b < beads; b++) shares += profile(b / (beads - 1)) ** 3;
    const stream = (s: { x: number; y: number }, head: number, T: number, land: (u: number) => { x: number; y: number }, depth: number) => {
      // Émission : la masse se vide pendant `emit` s (la queue du jet part la dernière)
      const gap = (EMIT * (0.75 + 0.25 * random())) / beads;
      const volume = (4 / 3) * Math.PI * (head / lu) ** 3 * unit * tuning.volume;
      for (let b = 0; b < beads; b++) {
        const u = b / (beads - 1);
        const r = head * profile(u);
        const v = (volume * profile(u) ** 3) / shares;
        const k = drag(r);
        const t0 = b * gap;
        // Même départ pour tout le jet, arrivée qui glisse régulièrement (sinon il zigzague)
        const target = land(u);
        const launch = aim(s.x, s.y, target.x, target.y, T, k, g);
        const d: Drop = { x0: s.x, y0: s.y, vx: launch.vx, vy: launch.vy, k, r, t0, tEnd: t0 + T, link: b > 0 ? this.drops.length - 1 : -1, neck: 1, ex: target.x, ey: target.y, feed: b < beads - 1 ? t0 + gap : t0 };
        const Th = t0 + T;
        dropAt(d, Th, g, p);
        const sp = Math.hypot(p.vx, p.vy) || 1;
        if (depth < 0) this.events.push({ t: Th, film: true, x: target.x, y: target.y, r: r / lu, v, dx: p.vx / sp, dy: p.vy / sp, seed: random() * 1e4 });
        else this.events.push({ t: Th, film: false, x: target.x, y: depth, r: r / lu, v, dx: p.vx / sp, dy: p.vy / sp, seed: random() * 1e4 });
        this.drops.push(d);
      }
    };
    // Filet vers le haut d'un trait : arrivée sous le bord, perles un peu décalées le long du bord
    const onLetter = (segment: Segment) => {
      const s = start();
      const at = segment.x0 + 0.5 + random() * Math.max(segment.x1 - segment.x0, 0);
      const tx = this.left + at * this.cell;
      const ty = this.top + (segment.y + 1.6) * this.cell;
      const dist = Math.hypot(tx - s.x, ty - s.y) / R;
      const T = 0.15 + 0.085 * dist + 0.05 * random();
      const head = (7 + 3.5 * random()) * size;
      // Le filet se pose en glissant le long du bord (dans un sens tiré au sort), sans en sortir
      const sweep = (random() < 0.5 ? -1 : 1) * Math.min(segment.x1 - segment.x0, 8) * (0.4 + 0.6 * random());
      const land = (u: number) => {
        const x = Math.min(Math.max(at + (u - 0.5) * sweep, segment.x0 + 0.5), segment.x1 + 0.5);
        let px = this.left + x * this.cell;
        let py = ty + u * 1.5 * this.cell;
        if (!this.insideAt(px, py)) {
          px = tx;
          py = ty;
        }
        return { x: px, y: py };
      };
      stream(s, head, T, land, -1);
    };

    // Filets vers les lettres, répartis selon leur largeur ; dans chaque lettre, une bande verticale par
    // filet, visé sur un bord haut de trait (barres comprises : tirage pondéré par la longueur du bord)
    const letters = this.letters.map((cells) => this.topEdges(cells));
    const widths = letters.map((l) => l.width);
    const sum = widths.reduce((a, w) => a + w, 0) || 1;
    for (const letter of letters) {
      if (!letter.segments.length) continue;
      const n = Math.max(2, Math.round((tuning.streams * letter.width) / sum));
      for (let k = 0; k < n; k++) {
        const a = letter.minX + ((k + 0.15 + 0.7 * random()) / n) * letter.width;
        const band = letter.segments.filter((sg) => sg.x1 >= a - 1.5 && sg.x0 <= a + 1.5);
        const pool = band.length ? band : letter.segments;
        let total = 0;
        for (const sg of pool) total += sg.x1 - sg.x0 + 1;
        let pick = random() * total;
        let chosen = pool[0];
        for (const sg of pool) {
          pick -= sg.x1 - sg.x0 + 1;
          if (pick <= 0) {
            chosen = sg;
            break;
          }
        }
        // Filet visé au point de la bande, sur ce bord
        const x0 = Math.max(chosen.x0, Math.floor(a) - 2);
        const x1 = Math.min(chosen.x1, Math.ceil(a) + 2);
        onLetter(x1 >= x0 ? { y: chosen.y, x0, x1 } : chosen);
      }
      yield;
    }

    // Petites pièces (l'accent) : trois filets sur son bord haut (gauche, milieu, droite) ; rongé par
    // ses morsures (`carveBites`)
    if (tuning.accent > 0) {
      for (const cells of this.small) {
        const part = this.topEdges(cells);
        for (let k = 0; k < 3; k++) {
          const a = part.minX + ((k + 0.5) / 3) * part.width;
          const band = part.segments.filter((sg) => sg.x1 >= a - 2 && sg.x0 <= a + 2);
          if (!band.length) continue;
          band.sort((u, v) => u.y - v.y);
          onLetter(band[0]);
        }
      }
    }
    yield;

    // Filets vers le sol : le reste du liquide tombe sous la fiole et s'y étale
    const pour = Math.round(tuning.pour * share);
    for (let i = 0; i < pour; i++) {
      const s = start();
      const fx = cx + (random() - 0.5) * 2.2 * R;
      const depth = (0.08 + 0.4 * random()) * depthMax;
      const T = 0.3 + 0.15 * random();
      const head = (9 + 5 * random()) * size;
      const sweep = (random() - 0.5) * 0.25 * R;
      stream(s, head, T, (u) => ({ x: fx + (u - 0.5) * sweep, y: baseline + depth * squash }), depth);
    }
    this.events.sort((a, b) => a.t - b.t);
    yield;
  }

  /** Bords hauts d'une pièce (cases dont la voisine du dessus est dehors), en segments par rangée. */
  private topEdges(cells: number[]) {
    const { W, inside } = this;
    let minX = W;
    let maxX = 0;
    const edge: number[] = [];
    for (const c of cells) {
      const x = c % W;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      if (inside[c] && (c < W || !inside[c - W])) edge.push(c);
    }
    edge.sort((a, b) => a - b);
    const segments: Segment[] = [];
    for (const c of edge) {
      const x = c % W;
      const y = (c - x) / W;
      const last = segments[segments.length - 1];
      if (last && last.y === y && last.x1 === x - 1) last.x1 = x;
      else segments.push({ y, x0: x, x1: x });
    }
    return { minX, width: maxX - minX + 1, segments: segments.filter((sg) => sg.x1 - sg.x0 >= 2) };
  }

  /**
   * Petites pièces du mot (moins de `SMALL_PART` de ses cases, d'un seul tenant : l'accent). En tranches
   * (toutes les 8 rangées parcourues).
   */
  private *findParts(): Generator<void, void, void> {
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
    this.small = parts.filter((cells) => cells.length < SMALL_PART * total);
    this.letters = parts.filter((cells) => cells.length >= SMALL_PART * total);
  }

  /**
   * Morsures des petites pièces (l'accent rongé comme les lettres, mais reconnaissable) : trois zones
   * sèches aux contours bruités, entamées depuis le bord haut (là où le liquide, venu d'en dessous et qui
   * coule vers le bas, n'arrive pas) : à gauche, à droite, plus petite au milieu ; en tout, à peu près la
   * part `1 - accent` de la pièce. Le film ne peut pas y entrer.
   */
  private carveBites() {
    const { W, H, inside, locked } = this;
    const keep = Math.min(1, Math.max(0, this.setup.tuning.accent));
    if (keep >= 1) return;
    const random = rng(13);
    for (const cells of this.small) {
      let minX = W;
      let maxX = 0;
      for (const c of cells) {
        minX = Math.min(minX, c % W);
        maxX = Math.max(maxX, c % W);
      }
      // Bord haut : cases dont la voisine du dessus est dehors
      const upper = cells.filter((c) => c < W || !inside[c - W]);
      // Rayon : trois morsures (la troisième aux deux tiers), à moitié dans la pièce
      const radius = Math.sqrt(((1 - keep) * cells.length) / (Math.PI * 0.5 * (2 + 0.45)));
      const seed = Math.floor(random() * 1e4);
      for (const [third, scale] of [
        [0, 1],
        [2, 1],
        [1, 0.67],
      ] as const) {
        const a = minX + ((maxX - minX + 1) * third) / 3;
        const b = minX + ((maxX - minX + 1) * (third + 1)) / 3;
        // Pas sur les pointes des branches : au milieu du tiers, à peu près
        const options = upper.filter((c) => {
          const x = c % W;
          return x >= a + (b - a) * 0.2 && x <= b - (b - a) * 0.2;
        });
        if (!options.length) continue;
        const center = options[Math.floor(random() * options.length)];
        const cx = (center % W) + (random() - 0.5);
        const cy = Math.floor(center / W) - 0.35 * radius * scale;
        const rb = radius * scale;
        const reach = Math.ceil(rb * 1.4);
        for (let y = Math.floor(cy - reach); y <= cy + reach; y++) {
          for (let x = Math.floor(cx - reach); x <= cx + reach; x++) {
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            const i = y * W + x;
            if (!inside[i]) continue;
            // Contour bruité : rongé, pas découpé au compas
            const lim = rb * (0.7 + 0.6 * noise2(x * 0.45, y * 0.45, seed));
            if (Math.hypot(x + 0.5 - cx, (y + 0.5 - cy) * 1.15) < lim) {
              inside[i] = 0;
              locked[i] = 1;
            }
          }
        }
      }
    }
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
      else this.depositFloor(e.x, e.y, e.r, e.v, e.dx, e.seed);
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
        // Part en biais (la coulure serpente), si la case en biais est dans la lettre
        const lean = this.lean[i];
        const side = lean > 0 ? j + 1 : j - 1;
        const x = i % W;
        if (lean !== 0 && (lean > 0 ? x + 1 < W : x > 0) && this.inside[side]) {
          const part = q * Math.abs(lean);
          delta[j] += q - part;
          delta[side] += part;
        } else delta[j] += q;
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
    if (++this.steps % 2 === 0) this.stepFloor(DT * 2);
  }

  /** Tache d'une perle sur une lettre : ellipse étirée dans le sens de l'impact (pas de satellites). */
  private depositFilm(e: Deposit) {
    const { W, H, h } = this;
    const random = rng(e.seed);
    const volume = e.v;
    const cx = (e.x - this.left) / this.cell;
    const cy = (e.y - this.top) / this.cell;
    const rr = (1.6 * e.r) / CELL_REF;
    // Posé contre le bord haut d'un trait : la tache s'étale le long du bord plus qu'elle ne descend
    const stretch = 1.1;
    const wide = 1.5;
    const blobs: [number, number, number, number][] = [[cx + e.dx * rr * 0.25, cy + e.dy * rr * 0.25, rr, 1]];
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
          const across = (-u * e.dy + v * e.dx) / (br * wide);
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
  private depositFloor(px: number, depth: number, rRef: number, volume: number, dx: number, seed: number) {
    const random = rng(seed);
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
