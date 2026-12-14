import { CARD_FACES, CARD_LETTERS, EXTRA_CARDS, type PlayingCard, type Rank, type Suit } from './cards.config';

// Faces des cartes dessinées en Canvas 2D, sans image externe (maquette v2) : vraies cartes à jouer
// (index en coin, enseignes disposées comme dans un jeu réel, figures stylisées pour valet, dame et roi),
// grande lettre du mot imprimée par-dessus dans la police display du site ; dos original bleu à
// guillochis (rosaces, ondes croisées, frise, petite fiole au centre). Sans three : servent à l'atlas
// WebGL comme aux cartes DOM du repli. Un second atlas (masque d'encre) isole les lettres : le shader
// leur donne une encre noire mate, différente du papier verni.

/** Proportions d'une carte à jouer (largeur / hauteur). */
export const CARD_ASPECT = 0.714;
/** Rayon des coins, en part de la largeur (le shader découpe la même forme). */
export const CARD_RADIUS = 0.075;

export const PAPER = '#FBFAF6';
export const INK = '#111114';
export const SUIT_RED = '#D2202F';
export const SUIT_BLACK = '#16161A';
const COURT_YELLOW = '#F2BE3C';
const COURT_BLUE = '#2347B8';
const SKIN = '#F8DDC4';
const BACK_BLUE = '#2949AA';
const BACK_DEEP = '#1C3488';
const DISPLAY_FONT = '"Unbounded Variable", "Unbounded", ui-sans-serif, sans-serif';
const INDEX_FONT = 'Georgia, "Times New Roman", Times, serif';

/** Cases de l'atlas : 7 lettres, les figurantes, le dos. */
export const FACE_COUNT = CARD_LETTERS.length + EXTRA_CARDS.length + 1;
export const ATLAS_COLUMNS = 4;
export const ATLAS_ROWS = Math.ceil(FACE_COUNT / ATLAS_COLUMNS);
export const EXTRA_COUNT = EXTRA_CARDS.length;
export const extraCell = (index: number) => CARD_LETTERS.length + (index % EXTRA_COUNT);
export const BACK_CELL = FACE_COUNT - 1;

export type CardFace = { kind: 'letter'; index: number } | { kind: 'extra'; index: number } | { kind: 'back' };

export const suitColor = (suit: Suit) => (suit === 'heart' || suit === 'diamond' ? SUIT_RED : SUIT_BLACK);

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

/** Tout ce qui est imprimé deux fois (coins, moitié de figure) : dessiné, puis retourné d'un demi-tour. */
function twice(ctx: CanvasRenderingContext2D, w: number, h: number, draw: () => void) {
  draw();
  ctx.save();
  ctx.translate(w, h);
  ctx.rotate(Math.PI);
  draw();
  ctx.restore();
}

/** Index de coin : valeur (serif étroit) et petite enseigne dessous. */
function drawIndex(ctx: CanvasRenderingContext2D, card: PlayingCard, w: number, h: number) {
  const x = w * 0.115;
  ctx.save();
  ctx.fillStyle = suitColor(card.suit);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${Math.round(w * 0.16)}px ${INDEX_FONT}`;
  ctx.translate(x, h * 0.138);
  // « 10 » resserré comme sur les vraies cartes
  if (card.rank === '10') ctx.scale(0.72, 1);
  ctx.fillText(card.rank, 0, 0);
  ctx.restore();
  drawSuit(ctx, card.suit, x, h * 0.187, w * 0.095);
}

/** Positions des enseignes (colonne -1 / 0 / 1, rangée 0 → 1 de haut en bas). */
const PIPS: Partial<Record<Rank, [number, number][]>> = {
  '2': [[0, 0], [0, 1]],
  '3': [[0, 0], [0, 0.5], [0, 1]],
  '4': [[-1, 0], [1, 0], [-1, 1], [1, 1]],
  '5': [[-1, 0], [1, 0], [0, 0.5], [-1, 1], [1, 1]],
  '6': [[-1, 0], [1, 0], [-1, 0.5], [1, 0.5], [-1, 1], [1, 1]],
  '7': [[-1, 0], [1, 0], [0, 0.25], [-1, 0.5], [1, 0.5], [-1, 1], [1, 1]],
  '8': [[-1, 0], [1, 0], [0, 0.25], [-1, 0.5], [1, 0.5], [0, 0.75], [-1, 1], [1, 1]],
  '9': [[-1, 0], [1, 0], [-1, 1 / 3], [1, 1 / 3], [0, 0.5], [-1, 2 / 3], [1, 2 / 3], [-1, 1], [1, 1]],
  '10': [[-1, 0], [1, 0], [0, 1 / 6], [-1, 1 / 3], [1, 1 / 3], [-1, 2 / 3], [1, 2 / 3], [0, 5 / 6], [-1, 1], [1, 1]],
};

function drawPips(ctx: CanvasRenderingContext2D, card: PlayingCard, w: number, h: number) {
  if (card.rank === 'A') {
    drawSuit(ctx, card.suit, w / 2, h / 2, w * (card.suit === 'spade' ? 0.4 : 0.3));
    return;
  }
  const layout = PIPS[card.rank] ?? [];
  const size = w * (layout.length >= 9 ? 0.15 : 0.165);
  const top = h * 0.205;
  const bottom = h * 0.795;
  for (const [col, row] of layout) {
    drawSuit(ctx, card.suit, w / 2 + col * w * 0.205, top + (bottom - top) * row, size, row > 0.5);
  }
}

/** Contour noir fin des figures (gravure). */
function inked(ctx: CanvasRenderingContext2D, fill: string, w: number) {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1, w * 0.006);
  ctx.strokeStyle = '#1a1416';
  ctx.stroke();
}

/**
 * Figure stylisée (valet, dame, roi), moitié haute : buste à bandes rouge / bleu / jaune, visage,
 * couronne ou toque, attribut (épée, fleur, hallebarde). La moitié basse est la même, retournée.
 */
function drawCourtHalf(ctx: CanvasRenderingContext2D, card: PlayingCard, w: number, h: number) {
  const x0 = w * 0.2;
  const x1 = w * 0.8;
  const y0 = h * 0.115;
  const cy = h * 0.5;
  const cx = w * 0.5;
  const fw = x1 - x0;
  const hh = cy - y0;
  const red = card.suit === 'heart' || card.suit === 'diamond';
  const robe = card.rank === 'Q' ? COURT_BLUE : SUIT_RED;
  const trim = red ? COURT_BLUE : SUIT_RED;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, fw, hh);
  ctx.clip();
  // Fond de la figure
  ctx.fillStyle = '#FFF8EC';
  ctx.fillRect(x0, y0, fw, hh);
  // Buste : épaules larges, robe à bandes verticales
  ctx.beginPath();
  ctx.moveTo(x0 - fw * 0.05, cy);
  ctx.lineTo(x0 + fw * 0.02, y0 + hh * 0.66);
  ctx.quadraticCurveTo(cx - fw * 0.1, y0 + hh * 0.5, cx, y0 + hh * 0.56);
  ctx.quadraticCurveTo(cx + fw * 0.1, y0 + hh * 0.5, x1 - fw * 0.02, y0 + hh * 0.66);
  ctx.lineTo(x1 + fw * 0.05, cy);
  ctx.closePath();
  inked(ctx, robe, w);
  const bands = [COURT_YELLOW, trim, COURT_YELLOW, '#16161A', COURT_YELLOW];
  bands.forEach((color, i) => {
    const bx = x0 + fw * (0.14 + i * 0.17);
    ctx.beginPath();
    ctx.moveTo(bx, cy);
    ctx.lineTo(bx + fw * 0.02, y0 + hh * 0.7);
    ctx.lineTo(bx + fw * 0.07, y0 + hh * 0.68);
    ctx.lineTo(bx + fw * 0.06, cy);
    ctx.closePath();
    inked(ctx, color, w);
  });
  // Col brodé (points)
  ctx.beginPath();
  ctx.ellipse(cx, y0 + hh * 0.58, fw * 0.2, hh * 0.07, 0, 0, Math.PI * 2);
  inked(ctx, COURT_YELLOW, w);
  ctx.fillStyle = trim;
  for (let i = -3; i <= 3; i++) {
    ctx.beginPath();
    ctx.arc(cx + i * fw * 0.05, y0 + hh * 0.58, w * 0.008, 0, Math.PI * 2);
    ctx.fill();
  }
  // Cheveux / barbe
  const faceY = y0 + hh * 0.37;
  ctx.beginPath();
  ctx.ellipse(cx, faceY + hh * 0.04, fw * 0.17, hh * 0.2, 0, 0, Math.PI * 2);
  inked(ctx, card.rank === 'K' ? '#F5F0E4' : COURT_YELLOW, w);
  // Visage
  ctx.beginPath();
  ctx.ellipse(cx + fw * 0.01, faceY, fw * 0.12, hh * 0.14, 0, 0, Math.PI * 2);
  inked(ctx, SKIN, w);
  if (card.rank === 'K') {
    // Barbe et moustache
    ctx.beginPath();
    ctx.moveTo(cx - fw * 0.11, faceY + hh * 0.03);
    ctx.quadraticCurveTo(cx, faceY + hh * 0.26, cx + fw * 0.12, faceY + hh * 0.03);
    ctx.quadraticCurveTo(cx, faceY + hh * 0.12, cx - fw * 0.11, faceY + hh * 0.03);
    inked(ctx, '#F5F0E4', w);
  }
  // Traits : yeux, nez, bouche
  ctx.strokeStyle = '#1a1416';
  ctx.lineWidth = Math.max(1, w * 0.005);
  ctx.beginPath();
  ctx.moveTo(cx - fw * 0.07, faceY - hh * 0.03);
  ctx.lineTo(cx - fw * 0.025, faceY - hh * 0.03);
  ctx.moveTo(cx + fw * 0.04, faceY - hh * 0.03);
  ctx.lineTo(cx + fw * 0.085, faceY - hh * 0.03);
  ctx.moveTo(cx + fw * 0.01, faceY - hh * 0.02);
  ctx.lineTo(cx - fw * 0.005, faceY + hh * 0.04);
  ctx.lineTo(cx + fw * 0.02, faceY + hh * 0.045);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - fw * 0.03, faceY + hh * 0.085);
  ctx.lineTo(cx + fw * 0.045, faceY + hh * 0.085);
  ctx.strokeStyle = SUIT_RED;
  ctx.stroke();
  // Couronne (roi, dame) ou toque à plume (valet)
  const crownY = faceY - hh * 0.14;
  ctx.beginPath();
  if (card.rank === 'J') {
    ctx.moveTo(cx - fw * 0.17, crownY + hh * 0.02);
    ctx.quadraticCurveTo(cx, crownY - hh * 0.16, cx + fw * 0.17, crownY + hh * 0.02);
    ctx.closePath();
    inked(ctx, SUIT_RED, w);
    ctx.beginPath();
    ctx.moveTo(cx + fw * 0.1, crownY - hh * 0.06);
    ctx.quadraticCurveTo(cx + fw * 0.36, crownY - hh * 0.2, cx + fw * 0.3, crownY - hh * 0.02);
    ctx.quadraticCurveTo(cx + fw * 0.22, crownY - hh * 0.08, cx + fw * 0.1, crownY - hh * 0.06);
    inked(ctx, COURT_YELLOW, w);
  } else {
    const spikes = card.rank === 'K' ? 5 : 3;
    const half = fw * (card.rank === 'K' ? 0.17 : 0.13);
    const tall = hh * (card.rank === 'K' ? 0.16 : 0.12);
    ctx.moveTo(cx - half, crownY + hh * 0.03);
    for (let i = 0; i <= spikes * 2; i++) {
      const px = cx - half + (i / (spikes * 2)) * half * 2;
      ctx.lineTo(px, crownY - (i % 2 === 0 ? tall : tall * 0.45));
    }
    ctx.lineTo(cx + half, crownY + hh * 0.03);
    ctx.closePath();
    inked(ctx, COURT_YELLOW, w);
    ctx.fillStyle = SUIT_RED;
    for (let i = 0; i < spikes; i++) {
      ctx.beginPath();
      ctx.arc(cx - half + ((i * 2 + 1) / (spikes * 2)) * half * 2, crownY - tall * 0.15, w * 0.011, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Attribut : épée (roi), fleur (dame), hallebarde (valet)
  ctx.lineWidth = Math.max(1.5, w * 0.012);
  ctx.strokeStyle = '#1a1416';
  if (card.rank === 'K') {
    ctx.beginPath();
    ctx.moveTo(x1 - fw * 0.13, cy);
    ctx.lineTo(x1 - fw * 0.13, y0 + hh * 0.06);
    ctx.stroke();
    ctx.lineWidth = Math.max(1, w * 0.007);
    ctx.strokeStyle = '#F5F0E4';
    ctx.stroke();
    ctx.beginPath();
    ctx.rect(x1 - fw * 0.2, y0 + hh * 0.7, fw * 0.14, hh * 0.035);
    inked(ctx, COURT_YELLOW, w);
  } else if (card.rank === 'Q') {
    ctx.beginPath();
    ctx.moveTo(x0 + fw * 0.16, cy - hh * 0.2);
    ctx.lineTo(x0 + fw * 0.12, y0 + hh * 0.38);
    ctx.strokeStyle = '#2f7a3a';
    ctx.lineWidth = Math.max(1, w * 0.006);
    ctx.stroke();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(x0 + fw * 0.12 + Math.cos(a) * w * 0.022, y0 + hh * 0.36 + Math.sin(a) * w * 0.022, w * 0.016, 0, Math.PI * 2);
      inked(ctx, SUIT_RED, w);
    }
    ctx.beginPath();
    ctx.arc(x0 + fw * 0.12, y0 + hh * 0.36, w * 0.012, 0, Math.PI * 2);
    inked(ctx, COURT_YELLOW, w);
  } else {
    ctx.beginPath();
    ctx.moveTo(x0 + fw * 0.12, cy);
    ctx.lineTo(x0 + fw * 0.12, y0 + hh * 0.08);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x0 + fw * 0.12, y0 + hh * 0.1);
    ctx.quadraticCurveTo(x0 + fw * 0.3, y0 + hh * 0.16, x0 + fw * 0.12, y0 + hh * 0.26);
    ctx.closePath();
    inked(ctx, '#d9dbe0', w);
  }
  ctx.restore();
  // Petite enseigne près de la tête (comme sur les jeux réels)
  drawSuit(ctx, card.suit, x0 + fw * 0.13, y0 + hh * 0.13, w * 0.085);
}

function drawCourt(ctx: CanvasRenderingContext2D, card: PlayingCard, w: number, h: number) {
  twice(ctx, w, h, () => drawCourtHalf(ctx, card, w, h));
  // Cadre et filet de partage
  const x0 = w * 0.2;
  const y0 = h * 0.115;
  ctx.strokeStyle = card.suit === 'heart' || card.suit === 'diamond' ? SUIT_RED : COURT_BLUE;
  ctx.lineWidth = Math.max(1, w * 0.007);
  ctx.strokeRect(x0, y0, w - 2 * x0, h - 2 * y0);
  ctx.beginPath();
  ctx.moveTo(x0, h * 0.505);
  ctx.lineTo(w - x0, h * 0.495);
  ctx.lineWidth = Math.max(1, w * 0.004);
  ctx.strokeStyle = '#1a1416';
  ctx.stroke();
}

/** Carte à jouer : papier, index en coin (deux fois), enseignes ou figure. */
function drawPlayingCard(ctx: CanvasRenderingContext2D, card: PlayingCard, w: number, h: number) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  twice(ctx, w, h, () => drawIndex(ctx, card, w, h));
  if (card.rank === 'J' || card.rank === 'Q' || card.rank === 'K') drawCourt(ctx, card, w, h);
  else drawPips(ctx, card, w, h);
}

/** Grande lettre du mot : police display, la plus grande qui tienne dans la carte. */
function letterFont(ctx: CanvasRenderingContext2D, letter: string, w: number, h: number) {
  let size = w * 0.92;
  ctx.font = `800 ${Math.round(size)}px ${DISPLAY_FONT}`;
  const metrics = ctx.measureText(letter);
  const width = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight || metrics.width;
  const height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent || size * 0.72;
  size *= Math.min(1, (w * 0.74) / Math.max(width, 1), (h * 0.47) / Math.max(height, 1));
  ctx.font = `800 ${Math.round(size)}px ${DISPLAY_FONT}`;
}

function fillLetter(ctx: CanvasRenderingContext2D, index: number, w: number, h: number) {
  const letter = CARD_LETTERS[index];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  letterFont(ctx, letter, w, h);
  const metrics = ctx.measureText(letter);
  const ascent = metrics.actualBoundingBoxAscent || w * 0.48;
  const descent = metrics.actualBoundingBoxDescent || 0;
  ctx.fillText(letter, w / 2, h / 2 + (ascent - descent) / 2);
}

/** Lettre imprimée : encre noire, ombre très légère (l'encre épaisse se détache du papier). */
function drawLetter(ctx: CanvasRenderingContext2D, index: number, w: number, h: number) {
  drawPlayingCard(ctx, CARD_FACES[index], w, h);
  ctx.save();
  ctx.shadowColor = 'rgba(30, 10, 25, 0.26)';
  ctx.shadowBlur = w * 0.03;
  ctx.shadowOffsetX = w * 0.008;
  ctx.shadowOffsetY = w * 0.014;
  ctx.fillStyle = INK;
  fillLetter(ctx, index, w, h);
  ctx.restore();
}

/** Courbe fermée paramétrée (t de 0 à 2π), tracée au trait. */
function strokeCurve(
  ctx: CanvasRenderingContext2D,
  steps: number,
  point: (t: number) => [number, number],
) {
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const [x, y] = point((i / steps) * Math.PI * 2);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

/**
 * Dos original : marge blanche, champ bleu à guillochis (deux familles d'ondes croisées), double
 * filet et frise d'anneaux, médaillon central à rosaces tissées autour d'une petite fiole, quarts de
 * rosace dans les coins. Symétrique par demi-tour, comme tout dos de carte.
 */
function drawBack(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);
  const m = w * 0.055;
  const fw = w - m * 2;
  const fh = h - m * 2;
  const cx = w / 2;
  const cy = h / 2;
  const line = Math.max(0.6, w * 0.0024);
  ctx.save();
  roundRect(ctx, m, m, fw, fh, Math.max(CARD_RADIUS * w - m, w * 0.025));
  ctx.clip();
  ctx.fillStyle = BACK_BLUE;
  ctx.fillRect(m, m, fw, fh);
  // Ondes croisées : leurs croisements dessinent des maillons (guillochis)
  ctx.strokeStyle = 'rgba(232, 238, 255, 0.34)';
  ctx.lineWidth = line;
  const rows = 34;
  const amplitude = (fh / rows) * 0.9;
  for (const sign of [1, -1]) {
    for (let i = -1; i <= rows + 1; i++) {
      const base = m + (i / rows) * fh;
      ctx.beginPath();
      for (let s = 0; s <= 120; s++) {
        const x = m + (s / 120) * fw;
        const y = base + sign * amplitude * Math.sin(((x - m) / fw) * Math.PI * 10);
        if (s === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }
  // Double filet et frise d'anneaux entre les deux
  const inner1 = w * 0.03;
  const inner2 = w * 0.075;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = Math.max(1, w * 0.006);
  roundRect(ctx, m + inner1, m + inner1, fw - inner1 * 2, fh - inner1 * 2, w * 0.03);
  ctx.stroke();
  ctx.lineWidth = Math.max(0.8, w * 0.0035);
  roundRect(ctx, m + inner2, m + inner2, fw - inner2 * 2, fh - inner2 * 2, w * 0.02);
  ctx.stroke();
  ctx.fillStyle = BACK_DEEP;
  const band = (inner1 + inner2) / 2;
  const ring = (inner2 - inner1) * 0.32;
  const ringsAlong = (length: number) => Math.max(2, Math.round(length / (ring * 2.6)));
  const rings: [number, number][] = [];
  const left = m + band;
  const right = m + fw - band;
  const topY = m + band;
  const bottomY = m + fh - band;
  const nx = ringsAlong(right - left);
  const ny = ringsAlong(bottomY - topY);
  for (let i = 0; i <= nx; i++) {
    const x = left + ((right - left) * i) / nx;
    rings.push([x, topY], [x, bottomY]);
  }
  for (let i = 1; i < ny; i++) {
    const y = topY + ((bottomY - topY) * i) / ny;
    rings.push([left, y], [right, y]);
  }
  ctx.lineWidth = Math.max(0.7, w * 0.003);
  for (const [x, y] of rings) {
    ctx.beginPath();
    ctx.arc(x, y, ring, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // Médaillon : ovale profond, rosaces tissées (cercles modulés déphasés)
  const rx = fw * 0.32;
  const ry = fh * 0.27;
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = BACK_DEEP;
  ctx.fill();
  ctx.lineWidth = Math.max(1, w * 0.005);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.stroke();
  ctx.lineWidth = line;
  ctx.strokeStyle = 'rgba(240, 244, 255, 0.78)';
  const petals = 12;
  for (let j = 0; j < 6; j++) {
    const phase = (j / 6) * ((Math.PI * 2) / petals);
    strokeCurve(ctx, 360, (t) => {
      const r = 0.6 + 0.3 * Math.cos(petals * t + phase * petals);
      return [cx + Math.cos(t) * r * rx * 0.92, cy + Math.sin(t) * r * ry * 0.92];
    });
  }
  for (let j = 0; j < 4; j++) {
    const phase = (j / 4) * ((Math.PI * 2) / 8);
    strokeCurve(ctx, 240, (t) => {
      const r = 0.32 + 0.12 * Math.cos(8 * (t + phase));
      return [cx + Math.cos(t) * r * rx, cy + Math.sin(t) * r * ry];
    });
  }
  // Petite fiole au centre (le Labo)
  const s = w * 0.07;
  ctx.beginPath();
  ctx.arc(cx, cy + s * 0.35, s * 0.62, 0, Math.PI * 2);
  ctx.fillStyle = BACK_DEEP;
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.17, cy - s * 0.85);
  ctx.lineTo(cx - s * 0.17, cy - s * 0.2);
  ctx.arc(cx, cy + s * 0.35, s * 0.62, -Math.PI / 2 - 0.28, -Math.PI / 2 + 0.28 + Math.PI * 2, true);
  ctx.lineTo(cx + s * 0.17, cy - s * 0.85);
  ctx.moveTo(cx - s * 0.27, cy - s * 0.85);
  ctx.lineTo(cx + s * 0.27, cy - s * 0.85);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(1, w * 0.007);
  ctx.lineJoin = 'round';
  ctx.stroke();
  // Volutes au-dessus et au-dessous du médaillon (et quarts de rosace dans les coins)
  twice(ctx, w, h, () => {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = Math.max(0.8, w * 0.004);
    const top = cy - ry;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(cx, top - fh * 0.02);
      ctx.bezierCurveTo(cx + side * fw * 0.08, top - fh * 0.1, cx + side * fw * 0.22, top - fh * 0.02, cx + side * fw * 0.17, top - fh * 0.09);
      ctx.bezierCurveTo(cx + side * fw * 0.13, top - fh * 0.14, cx + side * fw * 0.06, top - fh * 0.12, cx + side * fw * 0.09, top - fh * 0.08);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx, top - fh * 0.02);
    ctx.lineTo(cx, top - fh * 0.15);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, top - fh * 0.17, w * 0.018, 0, Math.PI * 2);
    ctx.stroke();
    // Quarts de rosace dans les angles intérieurs du cadre
    for (const side of [-1, 1]) {
      const ox = side < 0 ? m + inner2 : m + fw - inner2;
      const oy = m + inner2;
      for (let j = 0; j < 3; j++) {
        ctx.beginPath();
        for (let k = 0; k <= 60; k++) {
          const t = (k / 60) * (Math.PI / 2);
          const r = w * (0.07 + j * 0.022) * (0.75 + 0.25 * Math.cos(6 * t));
          const x = ox - side * Math.cos(t) * r;
          const y = oy + Math.sin(t) * r;
          if (k === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    }
  });
  ctx.restore();
}

/** Dessine une face dans un rectangle (0, 0, w, h) du contexte. */
export function drawCardFace(ctx: CanvasRenderingContext2D, face: CardFace, w: number, h: number) {
  ctx.save();
  if (face.kind === 'letter') drawLetter(ctx, face.index, w, h);
  else if (face.kind === 'extra') drawPlayingCard(ctx, EXTRA_CARDS[face.index], w, h);
  else drawBack(ctx, w, h);
  ctx.restore();
}

export function faceOfCell(cell: number): CardFace {
  if (cell < CARD_LETTERS.length) return { kind: 'letter', index: cell };
  if (cell < BACK_CELL) return { kind: 'extra', index: cell - CARD_LETTERS.length };
  return { kind: 'back' };
}

/** Police display chargée (sinon la lettre tomberait sur une police système). */
export function loadCardFont(): Promise<unknown> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  return document.fonts.load(`800 120px ${DISPLAY_FONT}`).catch(() => undefined);
}

/**
 * Atlas de toutes les faces (case de `cell` px de large), dans un canvas ; `ink` (facultatif) reçoit
 * le masque d'encre des lettres, même disposition (blanc = encre).
 */
export function drawAtlas(canvas: HTMLCanvasElement, cell: number, ink?: HTMLCanvasElement) {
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
  if (!ink) return;
  ink.width = canvas.width;
  ink.height = canvas.height;
  const mask = ink.getContext('2d');
  if (!mask) return;
  mask.fillStyle = '#000000';
  mask.fillRect(0, 0, ink.width, ink.height);
  mask.fillStyle = '#FFFFFF';
  for (let i = 0; i < CARD_LETTERS.length; i++) {
    mask.save();
    mask.translate((i % ATLAS_COLUMNS) * w, Math.floor(i / ATLAS_COLUMNS) * h);
    fillLetter(mask, i, w, h);
    mask.restore();
  }
}
