import { CARD_LETTERS, CARD_SUITS, type Suit } from './cards.config';

// Faces des cartes dessinées en Canvas 2D, sans image externe : fond crème, fin liseré, grande lettre
// dans la police display du site, enseignes tracées (♥ ♦ rouges, ♠ ♣ bleues) ; figurantes à enseigne
// seule ; dos maison (verrerie et bulles, monogramme du Labo). Sans three : servent à l'atlas WebGL
// comme aux cartes DOM du repli.

/** Proportions d'une carte à jouer (largeur / hauteur). */
export const CARD_ASPECT = 0.714;
/** Rayon des coins, en part de la largeur (le shader découpe la même forme). */
export const CARD_RADIUS = 0.075;

export const PAPER = '#FBF7EE';
export const INK = '#0E0E12';
export const SUIT_RED = '#D7263D';
export const SUIT_BLUE = '#2443C9';
const DISPLAY_FONT = '"Unbounded Variable", "Unbounded", ui-sans-serif, sans-serif';

/** Cases de l'atlas : 7 lettres, 4 figurantes (une par enseigne), le dos. */
export const FACE_COUNT = CARD_LETTERS.length + 4 + 1;
export const ATLAS_COLUMNS = 4;
export const ATLAS_ROWS = Math.ceil(FACE_COUNT / ATLAS_COLUMNS);
export const EXTRA_FACES: readonly Suit[] = ['heart', 'diamond', 'spade', 'club'];
export const extraCell = (suit: Suit) => CARD_LETTERS.length + EXTRA_FACES.indexOf(suit);
export const BACK_CELL = FACE_COUNT - 1;

export type CardFace = { kind: 'letter'; index: number } | { kind: 'extra'; suit: Suit } | { kind: 'back' };

export const suitColor = (suit: Suit) => (suit === 'heart' || suit === 'diamond' ? SUIT_RED : SUIT_BLUE);

/** Enseigne centrée en (0, 0), inscrite dans un carré de côté 1 (repère canvas : y vers le bas). */
export function traceSuit(ctx: CanvasRenderingContext2D, suit: Suit) {
  ctx.beginPath();
  if (suit === 'heart') {
    ctx.moveTo(0, 0.46);
    ctx.bezierCurveTo(-0.16, 0.32, -0.5, 0.08, -0.5, -0.15);
    ctx.bezierCurveTo(-0.5, -0.35, -0.36, -0.47, -0.23, -0.47);
    ctx.bezierCurveTo(-0.11, -0.47, -0.03, -0.39, 0, -0.27);
    ctx.bezierCurveTo(0.03, -0.39, 0.11, -0.47, 0.23, -0.47);
    ctx.bezierCurveTo(0.36, -0.47, 0.5, -0.35, 0.5, -0.15);
    ctx.bezierCurveTo(0.5, 0.08, 0.16, 0.32, 0, 0.46);
  } else if (suit === 'diamond') {
    ctx.moveTo(0, -0.5);
    ctx.quadraticCurveTo(0.13, -0.2, 0.4, 0);
    ctx.quadraticCurveTo(0.13, 0.2, 0, 0.5);
    ctx.quadraticCurveTo(-0.13, 0.2, -0.4, 0);
    ctx.quadraticCurveTo(-0.13, -0.2, 0, -0.5);
  } else if (suit === 'spade') {
    ctx.moveTo(0, -0.49);
    ctx.bezierCurveTo(-0.16, -0.32, -0.5, -0.1, -0.5, 0.11);
    ctx.bezierCurveTo(-0.5, 0.29, -0.37, 0.39, -0.24, 0.39);
    ctx.bezierCurveTo(-0.13, 0.39, -0.06, 0.34, -0.03, 0.27);
    ctx.quadraticCurveTo(-0.05, 0.42, -0.17, 0.5);
    ctx.lineTo(0.17, 0.5);
    ctx.quadraticCurveTo(0.05, 0.42, 0.03, 0.27);
    ctx.bezierCurveTo(0.06, 0.34, 0.13, 0.39, 0.24, 0.39);
    ctx.bezierCurveTo(0.37, 0.39, 0.5, 0.29, 0.5, 0.11);
    ctx.bezierCurveTo(0.5, -0.1, 0.16, -0.32, 0, -0.49);
  } else {
    ctx.arc(0, -0.25, 0.2, 0, Math.PI * 2);
    ctx.moveTo(-0.06, 0.06);
    ctx.arc(-0.26, 0.06, 0.2, 0, Math.PI * 2);
    ctx.moveTo(0.46, 0.06);
    ctx.arc(0.26, 0.06, 0.2, 0, Math.PI * 2);
    ctx.moveTo(0.12, -0.02);
    ctx.arc(0, -0.02, 0.12, 0, Math.PI * 2);
    ctx.moveTo(-0.035, 0.05);
    ctx.quadraticCurveTo(-0.04, 0.38, -0.18, 0.5);
    ctx.lineTo(0.18, 0.5);
    ctx.quadraticCurveTo(0.04, 0.38, 0.035, 0.05);
  }
  ctx.closePath();
}

function drawSuit(ctx: CanvasRenderingContext2D, suit: Suit, x: number, y: number, size: number, flip = false) {
  ctx.save();
  ctx.translate(x, y);
  if (flip) ctx.rotate(Math.PI);
  ctx.scale(size, size);
  traceSuit(ctx, suit);
  ctx.fillStyle = suitColor(suit);
  ctx.fill('nonzero');
  ctx.restore();
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

/** Papier, liseré fin et double filet intérieur. */
function drawPaper(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const r = CARD_RADIUS * w;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(14, 14, 18, 0.22)';
  ctx.lineWidth = Math.max(1, w * 0.006);
  const inset = w * 0.018;
  roundRect(ctx, inset, inset, w - inset * 2, h - inset * 2, r - inset);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(14, 14, 18, 0.1)';
  ctx.lineWidth = Math.max(1, w * 0.004);
  const inner = w * 0.052;
  roundRect(ctx, inner, inner, w - inner * 2, h - inner * 2, Math.max(r - inner, w * 0.02));
  ctx.stroke();
}

/** Enseignes de coin (en haut à gauche, et retournée en bas à droite). */
function drawCorners(ctx: CanvasRenderingContext2D, suit: Suit, w: number, h: number) {
  const size = w * 0.15;
  const margin = w * 0.14;
  drawSuit(ctx, suit, margin, margin * 1.08, size);
  drawSuit(ctx, suit, w - margin, h - margin * 1.08, size, true);
}

function drawLetter(ctx: CanvasRenderingContext2D, index: number, w: number, h: number) {
  const suit = CARD_SUITS[index];
  drawPaper(ctx, w, h);
  drawCorners(ctx, suit, w, h);
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 ${Math.round(w * 0.66)}px ${DISPLAY_FONT}`;
  const metrics = ctx.measureText(CARD_LETTERS[index]);
  const ascent = metrics.actualBoundingBoxAscent || w * 0.48;
  const descent = metrics.actualBoundingBoxDescent || 0;
  ctx.fillText(CARD_LETTERS[index], w / 2, h / 2 + (ascent - descent) / 2);
}

function drawExtra(ctx: CanvasRenderingContext2D, suit: Suit, w: number, h: number) {
  drawPaper(ctx, w, h);
  drawCorners(ctx, suit, w, h);
  drawSuit(ctx, suit, w / 2, h / 2, w * 0.42);
}

/** Dos : panneau d'encre bleu nuit, treillis fin, bulles de verre, fiole et monogramme. */
function drawBack(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  const inset = w * 0.06;
  const pw = w - inset * 2;
  const ph = h - inset * 2;
  const r = Math.max(CARD_RADIUS * w - inset, w * 0.03);
  ctx.save();
  roundRect(ctx, inset, inset, pw, ph, r);
  ctx.clip();
  const gradient = ctx.createLinearGradient(inset, inset, inset + pw, inset + ph);
  gradient.addColorStop(0, '#1d2552');
  gradient.addColorStop(1, '#12152e');
  ctx.fillStyle = gradient;
  ctx.fillRect(inset, inset, pw, ph);
  // Treillis en diagonale (dos de carte classique)
  ctx.strokeStyle = 'rgba(200, 190, 255, 0.16)';
  ctx.lineWidth = Math.max(1, w * 0.004);
  const step = w * 0.07;
  for (let x = -h; x < w + h; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + h, h);
    ctx.moveTo(x + h, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  // Bulles (verrerie) : cercles fins avec un reflet
  const bubbles = [
    [0.22, 0.2, 0.07],
    [0.78, 0.16, 0.045],
    [0.7, 0.33, 0.028],
    [0.28, 0.74, 0.05],
    [0.8, 0.8, 0.075],
    [0.18, 0.5, 0.03],
    [0.84, 0.58, 0.035],
    [0.52, 0.9, 0.03],
  ];
  bubbles.forEach(([bx, by, br]) => {
    const cx = bx * w;
    const cy = by * h;
    const radius = br * w;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(120, 220, 255, 0.08)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(160, 235, 255, 0.55)';
    ctx.lineWidth = Math.max(1, w * 0.006);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx - radius * 0.35, cy - radius * 0.35, radius * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
    ctx.fill();
  });
  // Médaillon : fiole ronde au trait, liquide magenta → cyan
  const cx = w / 2;
  const cy = h / 2;
  const s = w * 0.2;
  ctx.beginPath();
  ctx.ellipse(cx, cy, s * 1.55, s * 1.9, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#12152e';
  ctx.fill();
  ctx.strokeStyle = 'rgba(251, 247, 238, 0.85)';
  ctx.lineWidth = Math.max(1.5, w * 0.008);
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy + s * 0.32, s * 0.78, 0, Math.PI * 2);
  ctx.clip();
  const liquid = ctx.createLinearGradient(cx - s, cy, cx + s, cy + s);
  liquid.addColorStop(0, '#FF2BD6');
  liquid.addColorStop(1, '#00F0FF');
  ctx.fillStyle = liquid;
  ctx.fillRect(cx - s, cy + s * 0.32, s * 2, s);
  ctx.restore();
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.2, cy - s * 0.95);
  ctx.lineTo(cx - s * 0.2, cy - s * 0.38);
  ctx.arc(cx, cy + s * 0.32, s * 0.78, -Math.PI / 2 - 0.26, -Math.PI / 2 + 0.26 + Math.PI * 2, true);
  ctx.lineTo(cx + s * 0.2, cy - s * 0.95);
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = Math.max(1.5, w * 0.012);
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.3, cy - s * 0.95);
  ctx.lineTo(cx + s * 0.3, cy - s * 0.95);
  ctx.stroke();
  ctx.fillStyle = PAPER;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(w * 0.075)}px ${DISPLAY_FONT}`;
  ctx.fillText('LABO', cx, cy + s * 1.45);
  ctx.restore();
}

/** Dessine une face dans un rectangle (0, 0, w, h) du contexte. */
export function drawCardFace(ctx: CanvasRenderingContext2D, face: CardFace, w: number, h: number) {
  ctx.save();
  if (face.kind === 'letter') drawLetter(ctx, face.index, w, h);
  else if (face.kind === 'extra') drawExtra(ctx, face.suit, w, h);
  else drawBack(ctx, w, h);
  ctx.restore();
}

export function faceOfCell(cell: number): CardFace {
  if (cell < CARD_LETTERS.length) return { kind: 'letter', index: cell };
  if (cell < BACK_CELL) return { kind: 'extra', suit: EXTRA_FACES[cell - CARD_LETTERS.length] };
  return { kind: 'back' };
}

/** Police display chargée (sinon la lettre tomberait sur une police système). */
export function loadCardFont(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  return document.fonts.load(`800 120px ${DISPLAY_FONT}`).catch(() => undefined);
}

/** Atlas de toutes les faces (case de `cell` px de large), dans un canvas. */
export function drawAtlas(canvas: HTMLCanvasElement, cell: number) {
  const w = cell;
  const h = Math.round(cell / CARD_ASPECT);
  canvas.width = w * ATLAS_COLUMNS;
  canvas.height = h * ATLAS_ROWS;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < FACE_COUNT; i++) {
    ctx.save();
    ctx.translate((i % ATLAS_COLUMNS) * w, Math.floor(i / ATLAS_COLUMNS) * h);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    drawCardFace(ctx, faceOfCell(i), w, h);
    ctx.restore();
  }
}
