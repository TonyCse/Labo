// Jeu de cartes du contact (sans three) : cartes au format bridge (57 × 89 mm), dessinées en canvas 2D à
// haute définition (aucune image téléchargée) : index en romain gras serré aux coins, enseignes vectorielles
// (cœur, carreau, pique, trèfle) aux places des jeux classiques, as à grande enseigne (pique orné). Les sept
// cartes du mot portent une lettre géante de CONTACT en Ratfern (la police des mots géants), imprimée en noir
// par-dessus les enseignes avec un filet de papier. Dos à deux sens : bord blanc, champ d'encre treillissé,
// médaillon guilloché et monogramme B ; dessiné en masque (blanc = encre) : le shader l'encre de la teinte
// du ballon (`balloon/view.ts`). Deux atlas : `hi` (lettres et dos, grandes cases), `lo` (cartes qui
// flottent, petites cases).

export type Suit = 'S' | 'H' | 'D' | 'C';
export interface CardFace {
  rank: number;
  suit: Suit;
}

/** Proportions d'une carte bridge (largeur / hauteur), rayon des coins (part de la largeur), épaisseur. */
export const CARD_ASPECT = 57 / 89;
export const CARD_CORNER = 3.2 / 57;
export const CARD_THICKNESS = 0.3 / 57;

/** Lettres du mot et leurs cartes (rouge, noir en alternance). */
export const CONTACT_WORD = 'CONTACT';
export const LETTER_CARDS: CardFace[] = [
  { rank: 7, suit: 'H' },
  { rank: 9, suit: 'S' },
  { rank: 10, suit: 'D' },
  { rank: 1, suit: 'C' },
  { rank: 6, suit: 'H' },
  { rank: 8, suit: 'C' },
  { rank: 4, suit: 'D' },
];

/** Cartes qui flottent : le reste du jeu (as à 10), dans un ordre mêlé fixe. */
export const FLOAT_CARDS: CardFace[] = (() => {
  const suits: Suit[] = ['S', 'H', 'D', 'C'];
  const all: CardFace[] = [];
  for (let rank = 1; rank <= 10; rank++) for (const suit of suits) all.push({ rank, suit });
  const rest = all.filter((c) => !LETTER_CARDS.some((l) => l.rank === c.rank && l.suit === c.suit));
  // Mélange déterministe (LCG)
  let seed = 7;
  for (let i = rest.length - 1; i > 0; i--) {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    const j = seed % (i + 1);
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return rest;
})();

/** Cases des atlas : `hi` 4 × 2 (7 lettres, dos en 7), `lo` 6 × 4 (24 cartes qui flottent). */
export const HI_GRID = { cols: 4, rows: 2, back: 7 } as const;
export const LO_GRID = { cols: 6, rows: 4 } as const;
export const FLOAT_MAX = LO_GRID.cols * LO_GRID.rows;

const PAPER = '#f7f6f1';
const RED = '#c9162f';
const BLACK = '#16161a';
const INDEX_FONT = '"Times New Roman", Times, "Liberation Serif", "Nimbus Roman", "Noto Serif", serif';

// Enseignes dans une boîte unité centrée (y vers le bas), pointe du cœur en bas
function suitPath(suit: Suit) {
  const p = new Path2D();
  if (suit === 'H') {
    p.moveTo(0, -0.27);
    p.bezierCurveTo(0.06, -0.43, 0.2, -0.49, 0.3, -0.47);
    p.bezierCurveTo(0.45, -0.44, 0.52, -0.3, 0.5, -0.15);
    p.bezierCurveTo(0.47, 0.04, 0.3, 0.2, 0, 0.48);
    p.bezierCurveTo(-0.3, 0.2, -0.47, 0.04, -0.5, -0.15);
    p.bezierCurveTo(-0.52, -0.3, -0.45, -0.44, -0.3, -0.47);
    p.bezierCurveTo(-0.2, -0.49, -0.06, -0.43, 0, -0.27);
    p.closePath();
  } else if (suit === 'D') {
    p.moveTo(0, -0.5);
    p.quadraticCurveTo(0.15, -0.19, 0.38, 0);
    p.quadraticCurveTo(0.15, 0.19, 0, 0.5);
    p.quadraticCurveTo(-0.15, 0.19, -0.38, 0);
    p.quadraticCurveTo(-0.15, -0.19, 0, -0.5);
    p.closePath();
  } else if (suit === 'S') {
    p.moveTo(0, -0.5);
    p.bezierCurveTo(0.13, -0.31, 0.5, -0.14, 0.5, 0.08);
    p.bezierCurveTo(0.5, 0.27, 0.36, 0.35, 0.24, 0.35);
    p.bezierCurveTo(0.14, 0.35, 0.07, 0.3, 0.035, 0.23);
    p.bezierCurveTo(0.05, 0.36, 0.11, 0.45, 0.21, 0.5);
    p.lineTo(-0.21, 0.5);
    p.bezierCurveTo(-0.11, 0.45, -0.05, 0.36, -0.035, 0.23);
    p.bezierCurveTo(-0.07, 0.3, -0.14, 0.35, -0.24, 0.35);
    p.bezierCurveTo(-0.36, 0.35, -0.5, 0.27, -0.5, 0.08);
    p.bezierCurveTo(-0.5, -0.14, -0.13, -0.31, 0, -0.5);
    p.closePath();
  } else {
    const lobe = 0.215;
    p.moveTo(0 + lobe, -0.26);
    p.arc(0, -0.26, lobe, 0, Math.PI * 2);
    p.moveTo(-0.245 + lobe, 0.07);
    p.arc(-0.245, 0.07, lobe, 0, Math.PI * 2);
    p.moveTo(0.245 + lobe, 0.07);
    p.arc(0.245, 0.07, lobe, 0, Math.PI * 2);
    p.moveTo(-0.1, -0.12);
    p.lineTo(0.1, -0.12);
    p.lineTo(0.12, 0.12);
    p.lineTo(-0.12, 0.12);
    p.closePath();
    p.moveTo(-0.045, 0.05);
    p.bezierCurveTo(-0.04, 0.3, -0.1, 0.43, -0.2, 0.5);
    p.lineTo(0.2, 0.5);
    p.bezierCurveTo(0.1, 0.43, 0.04, 0.3, 0.045, 0.05);
    p.closePath();
  }
  return p;
}

const PATHS = new Map<Suit, Path2D>();
function pathOf(suit: Suit) {
  let p = PATHS.get(suit);
  if (!p) {
    p = suitPath(suit);
    PATHS.set(suit, p);
  }
  return p;
}

const inkOf = (suit: Suit) => (suit === 'H' || suit === 'D' ? RED : BLACK);

/** Enseigne de taille `size` px centrée en (x, y), retournée si `flip`. */
function drawPip(ctx: CanvasRenderingContext2D, suit: Suit, x: number, y: number, size: number, flip: boolean) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.rotate(Math.PI);
  ctx.scale(size, size);
  ctx.fill(pathOf(suit));
  ctx.restore();
}

/** Places des enseignes (parts de la largeur et de la hauteur) des cartes 2 à 10, classiques. */
function pipLayout(rank: number): [number, number][] {
  const L = 0.285;
  const C = 0.5;
  const R = 0.715;
  const T = 0.175;
  const B = 0.825;
  const side3 = (ys: number[]) => ys.flatMap((y) => [[L, y] as [number, number], [R, y] as [number, number]]);
  switch (rank) {
    case 2:
      return [[C, T], [C, B]];
    case 3:
      return [[C, T], [C, 0.5], [C, B]];
    case 4:
      return side3([T, B]);
    case 5:
      return [...side3([T, B]), [C, 0.5]];
    case 6:
      return side3([T, 0.5, B]);
    case 7:
      return [...side3([T, 0.5, B]), [C, 0.3375]];
    case 8:
      return [...side3([T, 0.5, B]), [C, 0.3375], [C, 0.6625]];
    case 9:
      return [...side3([T, 0.392, 0.608, B]), [C, 0.5]];
    default:
      return [...side3([T, 0.392, 0.608, B]), [C, 0.284], [C, 0.716]];
  }
}

const RANK_TEXT = (rank: number) => (rank === 1 ? 'A' : String(rank));

/** Index d'un coin (en haut à gauche ; l'autre par une rotation de 180°). */
function drawIndex(ctx: CanvasRenderingContext2D, card: CardFace, w: number) {
  const mm = w / 57;
  const text = RANK_TEXT(card.rank);
  const size = 8.4 * mm;
  ctx.save();
  ctx.translate(5.3 * mm, 3.2 * mm);
  ctx.scale(text.length > 1 ? 0.62 : 0.86, 1);
  ctx.font = `700 ${size.toFixed(1)}px ${INDEX_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  // Lettre centrée sur la colonne de l'index (hauteur de capitale ≈ 0,68 du corps)
  ctx.fillText(text, 0, 0);
  ctx.restore();
  drawPip(ctx, card.suit, 5.3 * mm, 13.6 * mm, 4.3 * mm, false);
}

/** Face d'une carte dans la case (x, y, w, h) ; `letter` : lettre géante imprimée par-dessus. */
export function drawFace(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, card: CardFace, letter?: string, letterFont?: string) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  const ink = inkOf(card.suit);
  ctx.fillStyle = ink;
  // Index aux deux coins
  drawIndex(ctx, card, w);
  ctx.save();
  ctx.translate(w, h);
  ctx.rotate(Math.PI);
  drawIndex(ctx, card, w);
  ctx.restore();
  if (card.rank === 1 && !letter) {
    // As : grande enseigne ; pique orné (anneau et filet) ; sous une lettre, seulement les index
    const big = card.suit === 'S' ? 0.5 : 0.36;
    if (card.suit === 'S') {
      ctx.save();
      ctx.lineWidth = (0.012 * w) / (big * w);
      ctx.strokeStyle = ink;
      ctx.translate(w / 2, h / 2);
      ctx.scale(big * w * 1.16, big * w * 1.16);
      ctx.stroke(pathOf('S'));
      ctx.restore();
    }
    drawPip(ctx, card.suit, w / 2, h / 2, big * w, false);
  }
  // Lettre géante : mesurée d'abord (les enseignes qu'elle couvrirait presque entières ne sont pas imprimées)
  let box: { cx: number; baseline: number; fit: number; size: number; x0: number; x1: number; y0: number; y1: number } | null = null;
  if (letter) {
    const size = 0.56 * h;
    ctx.font = `850 ${size.toFixed(1)}px ${letterFont ?? 'sans-serif'}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(letter);
    const ascent = m.actualBoundingBoxAscent || size * 0.7;
    const descent = m.actualBoundingBoxDescent || 0;
    const width = m.actualBoundingBoxLeft + m.actualBoundingBoxRight || m.width;
    // Resserrée pour tenir dans la carte, centrée sur sa boîte d'encre
    const fit = Math.min(1, (0.72 * w) / Math.max(width, 1));
    const cx = w / 2 - ((m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2) * fit;
    const baseline = h / 2 + (ascent - descent) / 2;
    const half = (width * fit) / 2;
    box = { cx, baseline, fit, size, x0: w / 2 - half, x1: w / 2 + half, y0: baseline - ascent, y1: baseline + descent };
  }
  if (card.rank > 1) {
    const size = (card.rank >= 9 ? 0.185 : 0.2) * w;
    for (const [px, py] of pipLayout(card.rank)) {
      const x = px * w;
      const y = py * h;
      // Sous la lettre ou contre elle : pas d'enseigne (sauf au centre du O : elle se voit dans son œil)
      const m = 0.15 * size;
      const inside = box && x > box.x0 - m && x < box.x1 + m && y > box.y0 - m && y < box.y1 + m;
      if (inside && !(letter === 'O' && Math.abs(px - 0.5) < 0.01 && Math.abs(py - 0.5) < 0.01)) continue;
      drawPip(ctx, card.suit, x, y, size, py > 0.5);
    }
  }
  if (letter && box) {
    const { cx, baseline, fit, size } = box;
    // Filet de papier (la lettre se détache des enseignes) puis encre noire
    ctx.save();
    ctx.translate(cx, baseline);
    ctx.scale(fit, 1);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 0.05 * size;
    ctx.strokeStyle = PAPER;
    ctx.strokeText(letter, 0, 0);
    ctx.fillStyle = BLACK;
    ctx.fillText(letter, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** Dos (masque : blanc = encre) dans la case (x, y, w, h). */
export function drawBack(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, monogramFont?: string) {
  const mm = w / 57;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.translate(x, y);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  // Champ d'encre arrondi, bord blanc de 3,6 mm
  const inset = 3.6 * mm;
  const field = new Path2D();
  const r = 1.6 * mm;
  field.roundRect(inset, inset, w - 2 * inset, h - 2 * inset, r);
  ctx.fillStyle = '#fff';
  ctx.fill(field);
  ctx.save();
  ctx.clip(field);
  // Treillis fin (deux sens) : filets de papier
  ctx.strokeStyle = '#000';
  ctx.lineWidth = Math.max(0.32 * mm, 1.1);
  const step = 2.7 * mm;
  const k = 0.62;
  ctx.beginPath();
  for (let a = Math.floor((-k * h) / step) - 1; a * step < w + step; a++) {
    ctx.moveTo(a * step, 0);
    ctx.lineTo(a * step + k * h, h);
  }
  for (let b = -1; b * step < w + k * h + step; b++) {
    ctx.moveTo(b * step, 0);
    ctx.lineTo(b * step - k * h, h);
  }
  ctx.stroke();
  // Œillets de papier au centre des mailles : x = (n + (m + 1) / 2) pas, y = m pas / 2k
  ctx.fillStyle = '#000';
  for (let m = 0; (m * step) / (2 * k) < h + step; m++) {
    const yy = (m * step) / (2 * k);
    for (let n = -1; n * step < w + step; n++) {
      ctx.beginPath();
      ctx.arc((n + (m + 1) / 2) * step, yy, 0.38 * mm, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Filet intérieur du champ
  ctx.strokeStyle = '#000';
  ctx.lineWidth = Math.max(0.4 * mm, 1.2);
  const inner = inset + 1.5 * mm;
  ctx.beginPath();
  ctx.roundRect(inner, inner, w - 2 * inner, h - 2 * inner, r * 0.6);
  ctx.stroke();
  // Médaillon : ovale plein, rosace guillochée, anneau, monogramme
  const cx = w / 2;
  const cy = h / 2;
  const rx = 13.5 * mm;
  const ry = 17 * mm;
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + 1.6 * mm, ry + 1.6 * mm, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#000';
  ctx.lineWidth = Math.max(0.3 * mm, 1);
  for (let k = 0; k < 7; k++) {
    ctx.beginPath();
    for (let a = 0; a <= 360; a += 2) {
      const t = (a * Math.PI) / 180;
      const wave = 1 + 0.09 * Math.sin(12 * t + k * 0.9);
      const s = (0.4 + 0.085 * k) * wave;
      const px = cx + Math.cos(t) * rx * s;
      const py = cy + Math.sin(t) * ry * s;
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(0.5 * mm, 1.4);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx + 0.6 * mm, ry + 0.6 * mm, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx * 0.36, ry * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#000';
  ctx.font = `850 ${(10 * mm).toFixed(1)}px ${monogramFont ?? 'sans-serif'}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('B', cx, cy + 0.4 * mm);
  // Fleurons aux pointes du médaillon (deux sens)
  ctx.fillStyle = '#000';
  for (const sy of [-1, 1]) {
    ctx.save();
    ctx.translate(cx, cy + sy * (ry + 4.2 * mm));
    ctx.scale(3.4 * mm, 3.4 * mm * sy);
    ctx.beginPath();
    ctx.moveTo(0, -0.6);
    ctx.bezierCurveTo(0.35, -0.2, 0.35, 0.2, 0, 0.6);
    ctx.bezierCurveTo(-0.35, 0.2, -0.35, -0.2, 0, -0.6);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
  ctx.restore();
}

/** Atlas dessinés : `hi` (lettres + dos), `lo` (cartes qui flottent). */
export interface CardAtlases {
  hi: HTMLCanvasElement;
  lo: HTMLCanvasElement;
}

/**
 * Dessine les atlas case par case (une case par tranche : `jobs.ts`). `scale` : 1 (cases de 512 × 800 et
 * 256 × 400 px), moins en qualité basse. `font` : famille de la lettre géante (chargée avant).
 */
export function* drawAtlases(scale: number, font: string, count: number): Generator<void, CardAtlases, void> {
  const hiW = Math.round(512 * scale);
  const hiH = Math.round(hiW / CARD_ASPECT);
  const loW = Math.round(hiW / 2);
  const loH = Math.round(loW / CARD_ASPECT);
  const hi = document.createElement('canvas');
  hi.width = hiW * HI_GRID.cols;
  hi.height = hiH * HI_GRID.rows;
  const lo = document.createElement('canvas');
  lo.width = loW * LO_GRID.cols;
  lo.height = loH * LO_GRID.rows;
  const hctx = hi.getContext('2d');
  const lctx = lo.getContext('2d');
  if (!hctx || !lctx) return { hi, lo };
  hctx.fillStyle = PAPER;
  hctx.fillRect(0, 0, hi.width, hi.height);
  lctx.fillStyle = PAPER;
  lctx.fillRect(0, 0, lo.width, lo.height);
  for (let i = 0; i < LETTER_CARDS.length; i++) {
    const col = i % HI_GRID.cols;
    const row = Math.floor(i / HI_GRID.cols);
    drawFace(hctx, col * hiW, row * hiH, hiW, hiH, LETTER_CARDS[i], CONTACT_WORD[i], font);
    yield;
  }
  drawBack(hctx, (HI_GRID.back % HI_GRID.cols) * hiW, Math.floor(HI_GRID.back / HI_GRID.cols) * hiH, hiW, hiH, font);
  yield;
  for (let i = 0; i < Math.min(count, FLOAT_MAX, FLOAT_CARDS.length); i++) {
    const col = i % LO_GRID.cols;
    const row = Math.floor(i / LO_GRID.cols);
    drawFace(lctx, col * loW, row * loH, loW, loH, FLOAT_CARDS[i]);
    if (i % 4 === 3) yield;
  }
  return { hi, lo };
}
