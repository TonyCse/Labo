// Éclatement de la fiole (sans three) : tirage déterministe des gouttes et des éclats, trajectoires
// fonctions du temps seul (balistique, sol à la place de l'ombre de la fiole, rebond) : l'éclatement se
// rejoue à rebours quand on remonte. Distances en rayons du ballon (`radius`), temps en s.

/** Fiole au repos et sol (px), réglages de l'éclatement, mot liquide (centre et demi-largeur, px). */
export interface BurstFrame {
  cx: number;
  cy: number;
  radius: number;
  lipX: number;
  lipY: number;
  floor: number;
  /** Pesanteur (rayons / s²), vitesse et taille des gouttes (× tirage). */
  gravity: number;
  speed: number;
  size: number;
  wordX: number;
  wordHalf: number;
}

export interface DropSeed {
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  r: number;
  delay: number;
}

export interface ShardSeed {
  /** Sur le col (sinon autour du ballon), place (angle ou part du col), écart, tirages. */
  neck: boolean;
  at: number;
  side: number;
  speed: number;
  jitter: number;
  spin: number;
  flip: number;
  phase: number;
  size: number;
  depth: number;
  life: number;
  seed: number;
}

/** Générateur pseudo-aléatoire (mulberry32) : même tirage à chaque visite. */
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

function smooth(x: number) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/**
 * Gouttes : une grosse sur cinq (lente, elle retombe près de la flaque), deux moyennes, deux petites
 * (vives, elles montent haut et loin). Parties de la moitié basse du ballon (le liquide), lancées vers
 * le haut en éventail, plus à gauche celles de gauche.
 */
export function seedDrops(count: number): DropSeed[] {
  const random = rng(7);
  const drops: DropSeed[] = [];
  for (let i = 0; i < count; i++) {
    const kind = i % 5;
    const r = kind === 0 ? 0.11 + 0.06 * random() : kind < 3 ? 0.055 + 0.04 * random() : 0.025 + 0.025 * random();
    const speed = kind === 0 ? 0.28 + 0.3 * random() : kind < 3 ? 0.45 + 0.4 * random() : 0.6 + 0.6 * random();
    const a = random() * Math.PI * 2;
    const rho = 0.6 * Math.sqrt(random());
    const ox = rho * Math.cos(a);
    const oy = 0.2 + 0.45 * rho * Math.sin(a);
    const theta = -Math.PI / 2 + Math.max(-1, Math.min(1, ox / 0.6)) * 1.1 + (random() - 0.5) * 0.9;
    drops.push({ ox, oy, vx: speed * Math.cos(theta), vy: speed * Math.sin(theta), r, delay: random() * 0.05 });
  }
  return drops;
}

/** Goutte à l'instant `t` : capsule de `a` (tête) à `b` (queue), rayon `r`, effilée vers la queue. */
export interface DropPose {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
  taper: number;
}

/**
 * En vol : étirée selon sa vitesse. Au sol (ligne de base du mot) : elle s'écrase, glisse un peu et
 * s'étale ; hors du mot elle s'efface vite (bue par le papier), sur le mot elle attend la flaque.
 */
export function dropAt(d: DropSeed, t: number, f: BurstFrame, out: DropPose) {
  const R = f.radius;
  const te = t - d.delay;
  out.r = 0;
  if (te <= 0 || R <= 0) return;
  const g = f.gravity * R;
  const x0 = f.cx + d.ox * R;
  const y0 = f.cy + d.oy * R;
  const vx = d.vx * f.speed * R;
  const vy = d.vy * f.speed * R;
  const rad = d.r * f.size * R;
  const land = f.floor - rad * 0.3;
  const disc = vy * vy + 2 * g * (land - y0);
  const tl = disc > 0 ? (-vy + Math.sqrt(disc)) / g : 0;
  if (te < tl) {
    const x = x0 + vx * te;
    const y = y0 + vy * te + 0.5 * g * te * te;
    const svy = vy + g * te;
    out.ax = x;
    out.ay = y;
    out.bx = x - vx * 0.035;
    out.by = y - svy * 0.035;
    // Elle sort du liquide en grossissant
    out.r = rad * Math.min(1, te / 0.06);
    out.taper = 0.45;
    return;
  }
  const tau = te - tl;
  const x = x0 + vx * tl + vx * 0.1 * (1 - Math.exp(-tau * 7));
  const spread = smooth(tau / 0.22);
  const inside = Math.abs(x - f.wordX) < f.wordHalf;
  const life = inside ? 1 - smooth((tau - 0.7) / 0.8) : 1 - smooth((tau - 0.25) / 0.55);
  const rf = rad * (0.75 - 0.3 * spread) * life;
  const w = rad * (0.2 + 1.3 * spread) * life;
  out.ax = x - w;
  out.bx = x + w;
  out.ay = out.by = f.floor - rf * 0.5;
  out.r = rf;
  out.taper = 0;
}

/**
 * Éclats : sept sur dix autour du ballon (sa silhouette), les autres le long du col ; projetés vers
 * l'extérieur (un peu vers le haut), en tournoyant.
 */
export function seedShards(count: number): ShardSeed[] {
  const random = rng(23);
  const shards: ShardSeed[] = [];
  for (let i = 0; i < count; i++) {
    const neck = i % 10 >= 7;
    shards.push({
      neck,
      at: neck ? 0.5 + 0.45 * random() : random() * Math.PI * 2,
      side: neck ? (random() < 0.5 ? -1 : 1) * (0.5 + 0.5 * random()) : 0.88 + 0.14 * random(),
      speed: 0.35 + 0.75 * random(),
      jitter: (random() - 0.5) * 0.9,
      spin: (random() < 0.5 ? -1 : 1) * (3 + 8 * random()),
      flip: 4 + 9 * random(),
      phase: random() * Math.PI * 2,
      size: 0.45 + 0.95 * random(),
      depth: -0.04 + 0.32 * random(),
      life: 1.4 + 0.9 * random(),
      seed: random() * 100,
    });
  }
  return shards;
}

/**
 * Départ d'un éclat (px, px/s) et son atterrissage : sol (px, plus bas pour ceux qui tombent vers
 * l'objectif), instant (s). `speed` : vitesse (rayons / s), `size` : taille (rayons).
 */
export function shardStart(s: ShardSeed, f: BurstFrame, speed: number, size: number) {
  const R = f.radius;
  let x: number;
  let y: number;
  let dx: number;
  let dy: number;
  if (s.neck) {
    // Le long du col : de la base du col à la lèvre, de part et d'autre de son axe
    const ax = f.lipX - f.cx;
    const ay = f.lipY - f.cy;
    const length = Math.hypot(ax, ay) || 1;
    const ux = ax / length;
    const uy = ay / length;
    const along = R + (length - R) * (s.at - 0.5) * 2;
    const offset = 0.16 * R * s.side;
    x = f.cx + ux * along - uy * offset;
    y = f.cy + uy * along + ux * offset;
    dx = -uy * Math.sign(s.side) + ux * 0.3;
    dy = ux * Math.sign(s.side) + uy * 0.3;
  } else {
    x = f.cx + Math.cos(s.at) * s.side * R;
    y = f.cy + Math.sin(s.at) * s.side * R;
    dx = Math.cos(s.at);
    dy = Math.sin(s.at);
  }
  // Un peu vers le haut, direction brouillée
  const c = Math.cos(s.jitter);
  const n = Math.sin(s.jitter);
  const jx = dx * c - dy * n;
  const jy = dx * n + dy * c - 0.35;
  const norm = Math.hypot(jx, jy) || 1;
  const v = s.speed * speed * R;
  const vx = (jx / norm) * v;
  const vy = (jy / norm) * v;
  const floor = f.floor + s.depth * R;
  const g = f.gravity * R;
  const disc = vy * vy + 2 * g * Math.max(floor - y, 0);
  const tLand = (-vy + Math.sqrt(Math.max(disc, 0))) / g;
  return { x, y, vx, vy, floor, tLand, size: s.size * size * R };
}
