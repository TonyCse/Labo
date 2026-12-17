import { CARD_MODEL } from './cards.constants';
import { CARD_FACES, CARD_LETTERS, EXTRA_CARDS, type PlayingCard } from './cards.config';

// Faces des cartes : images du jeu « 52-Card Deck » (Anthony Yanez, CC BY 4.0, préparées par
// `npm run cards:prepare`), grande lettre du mot imprimée par-dessus dans la police display du site.
// Sans three : servent à l'atlas WebGL comme aux cartes DOM du repli. Un second atlas (masque d'encre)
// isole les lettres : le shader leur donne une encre noire mate, différente du papier verni.

/** Proportions d'une carte (largeur / hauteur), celles du modèle. */
export const CARD_ASPECT = CARD_MODEL.aspect;
/** Rayon des coins, en part de la largeur (celui des faces dessinées ; le shader découpe la même forme). */
export const CARD_RADIUS = CARD_MODEL.cornerRadius;

export const PAPER = '#FBFAF6';
export const INK = '#111114';
const BACK_FALLBACK = '#2A1F8F';
const DISPLAY_FONT = '"Unbounded Variable", "Unbounded", ui-sans-serif, sans-serif';
/** Bord rogné des images (px de la source) : leur liseré gris n'existe qu'en haut et en bas. */
const CROP = 2;

/** Cases de l'atlas : 7 lettres, les figurantes, le dos. */
export const FACE_COUNT = CARD_LETTERS.length + EXTRA_CARDS.length + 1;
export const ATLAS_COLUMNS = 4;
export const ATLAS_ROWS = Math.ceil(FACE_COUNT / ATLAS_COLUMNS);
export const EXTRA_COUNT = EXTRA_CARDS.length;
export const extraCell = (index: number) => CARD_LETTERS.length + (index % EXTRA_COUNT);
export const BACK_CELL = FACE_COUNT - 1;

export type CardFace = { kind: 'letter'; index: number } | { kind: 'extra'; index: number } | { kind: 'back' };

/** Images du jeu : recto des lettres puis des figurantes (ordre des cases), dos et ses normales. */
export interface CardImages {
  faces: (HTMLImageElement | null)[];
  back: HTMLImageElement | null;
  backNormal: HTMLImageElement | null;
}

const NO_IMAGES: CardImages = { faces: [], back: null, backNormal: null };

/** Fichier du recto : valeur (a, 2…10, j, q, k) et initiale de l'enseigne (h, d, s, c). */
export const faceUrl = (card: PlayingCard) => `${CARD_MODEL.faces}${card.rank.toLowerCase()}${card.suit[0]}.jpg`;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  const image = new Image();
  image.decoding = 'async';
  image.src = src;
  return image.decode().then(
    () => image,
    () => null,
  );
}

let imagesPromise: Promise<CardImages> | null = null;

/** Charge (une fois) les images utilisées : une image absente laisse sa face en papier blanc. */
export function loadCardImages(): Promise<CardImages> {
  if (typeof window === 'undefined') return Promise.resolve(NO_IMAGES);
  imagesPromise ??= Promise.all([
    Promise.all([...CARD_FACES, ...EXTRA_CARDS].map((card) => loadImage(faceUrl(card)))),
    loadImage(CARD_MODEL.back),
    loadImage(CARD_MODEL.backNormal),
  ]).then(([faces, back, backNormal]) => ({ faces, back, backNormal }));
  return imagesPromise;
}

/**
 * Image du modèle dans la case (0, 0, w, h) : retournée verticalement (le maillage d'origine la plaque
 * ainsi : sans ce retournement, l'index serait en bas à droite et à l'envers), bord gris rogné.
 */
function drawArt(ctx: CanvasRenderingContext2D, image: HTMLImageElement, w: number, h: number) {
  ctx.save();
  ctx.translate(0, h);
  ctx.scale(1, -1);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, CROP, CROP, image.naturalWidth - CROP * 2, image.naturalHeight - CROP * 2, 0, 0, w, h);
  ctx.restore();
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
  ctx.save();
  ctx.shadowColor = 'rgba(30, 10, 25, 0.26)';
  ctx.shadowBlur = w * 0.03;
  ctx.shadowOffsetX = w * 0.008;
  ctx.shadowOffsetY = w * 0.014;
  ctx.fillStyle = INK;
  fillLetter(ctx, index, w, h);
  ctx.restore();
}

/** Dessine une face dans un rectangle (0, 0, w, h) du contexte. */
export function drawCardFace(
  ctx: CanvasRenderingContext2D,
  face: CardFace,
  w: number,
  h: number,
  images: CardImages = NO_IMAGES,
) {
  ctx.save();
  const art =
    face.kind === 'back'
      ? images.back
      : images.faces[face.kind === 'letter' ? face.index : CARD_LETTERS.length + face.index];
  ctx.fillStyle = face.kind === 'back' && !art ? BACK_FALLBACK : PAPER;
  ctx.fillRect(0, 0, w, h);
  if (art) drawArt(ctx, art, w, h);
  if (face.kind === 'letter') drawLetter(ctx, face.index, w, h);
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
export function drawAtlas(canvas: HTMLCanvasElement, cell: number, ink?: HTMLCanvasElement, images?: CardImages) {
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
    drawCardFace(ctx, faceOfCell(i), w, h, images);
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
