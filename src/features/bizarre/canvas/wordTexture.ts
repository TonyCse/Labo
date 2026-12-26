import { PAGE_BG, WORD } from '../config';
import type { HeroLayout } from '../layout';

// Atlas des mots géants (BIZARRE puis les mots du manifeste) : un canvas 2D à la résolution de l'écran,
// un mot par bande. Chaque mot a les lettres de BIZARRE (même corps, même étirement vertical, même
// dégradé opaque : noir plein en haut, presque blanc au pied des capitales ; les points du fond ne
// transparaissent pas) ; un mot trop large pour l'écran rapetisse. BIZARRE y est tracé au pixel près
// comme avant l'atlas (première bande).

export interface AtlasWord {
  /** Image du mot à la pose (à la place de BIZARRE), en px CSS. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Case dans l'atlas, en UV (origine en bas à gauche, comme la texture) : x, y, largeur, hauteur. */
  uv: { x: number; y: number; w: number; h: number };
}

export interface WordAtlas {
  words: AtlasWord[];
  /** Taille de l'atlas (texels). */
  width: number;
  height: number;
}

/** Écart entre deux bandes de l'atlas (texels) : le filtrage d'un mot ne lit pas son voisin. */
const GAP = 4;

/** Encre posée sur le papier à `amount` (mélange sRGB, comme une opacité sur le fond blanc). */
function inkOnPaper(ink: string, amount: number) {
  const a = Number.parseInt(ink.slice(1), 16);
  const b = Number.parseInt(PAGE_BG.slice(1), 16);
  const channel = (shift: number) => Math.round(((b >> shift) & 255) * (1 - amount) + ((a >> shift) & 255) * amount);
  return `rgb(${channel(16)}, ${channel(8)}, ${channel(0)})`;
}

/**
 * Corps et étirement de BIZARRE (calé sur la largeur du mot de la maquette), partagés par tous les mots.
 * Laisse le contexte à 100 px (police, interlettrage) : `measureText` y mesure les autres mots.
 */
function wordMetrics(ctx: CanvasRenderingContext2D, layout: HeroLayout) {
  ctx.font = `${WORD.weight} 100px ${WORD.family}`;
  ctx.letterSpacing = `${WORD.tracking * 100}px`;
  const probe = ctx.measureText(WORD.text);
  const k = layout.wordWidth / (probe.actualBoundingBoxLeft + probe.actualBoundingBoxRight);
  const capAscent = probe.actualBoundingBoxAscent * k;
  // Hauteur des capitales : proportions de la maquette (`box`) ou de la police (`width`)
  const capHeight = WORD.fit === 'box' ? layout.capHeight : capAscent;
  return { k, fontPx: 100 * k, capAscent, stretch: capHeight / capAscent };
}

/**
 * Trace `texts` (le premier : BIZARRE) dans `canvas`. `viewWidth` : largeur de l'écran (px CSS),
 * `maxWidth` : part de l'écran au-delà de laquelle un mot rapetisse ; `maxSize` : taille maximale d'une
 * texture (texels), la résolution baisse au-delà.
 */
export function drawWordAtlas(
  canvas: HTMLCanvasElement,
  texts: readonly string[],
  layout: HeroLayout,
  viewWidth: number,
  maxWidth: number,
  dpr: number,
  maxSize: number,
): WordAtlas {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('drawWordAtlas : contexte 2D indisponible');
  const { k, fontPx, capAscent, stretch } = wordMetrics(ctx, layout);
  const centerX = layout.wordLeft + layout.wordWidth / 2;

  // Mesures de chaque mot (px CSS), à ce corps, réduit si le mot est trop large
  const plans = texts.map((text, i) => {
    const m = ctx.measureText(text);
    const natural = (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) * k;
    const scale = i === 0 ? 1 : Math.min(1, (maxWidth * viewWidth) / Math.max(natural, 1));
    const size = fontPx * scale;
    const ascent = m.actualBoundingBoxAscent * k * scale;
    const descent = Math.max(0, m.actualBoundingBoxDescent * k * scale);
    const inkWidth = i === 0 ? layout.wordWidth : natural * scale;
    const pad = Math.ceil(4 + size * 0.02);
    return {
      text,
      scale,
      size,
      ascent,
      bearing: m.actualBoundingBoxLeft * k * scale,
      inkWidth,
      pad,
      width: inkWidth + 2 * pad,
      height: (ascent + descent) * stretch + 2 * pad,
    };
  });

  // Résolution : celle de l'écran, sauf si l'atlas dépasse la taille maximale d'une texture
  const cssWidth = Math.max(...plans.map((p) => p.width));
  const cssHeight = plans.reduce((sum, p) => sum + p.height, 0);
  const res = Math.min(dpr, (maxSize - 2) / cssWidth, (maxSize - GAP * plans.length) / cssHeight);
  const cells = plans.map((p) => ({ w: Math.ceil(p.width * res), h: Math.ceil(p.height * res) }));
  const atlasWidth = Math.max(...cells.map((c) => c.w));
  const atlasHeight = cells.reduce((sum, c) => sum + c.h + GAP, 0);
  canvas.width = atlasWidth;
  canvas.height = atlasHeight;

  // Redimensionner remet le contexte à zéro : police et transformation après
  const words: AtlasWord[] = [];
  let y = 0;
  plans.forEach((p, i) => {
    ctx.setTransform(res, 0, 0, res * stretch, 0, y);
    ctx.font = `${WORD.weight} ${p.size}px ${WORD.family}`;
    ctx.letterSpacing = `${WORD.tracking * p.size}px`;
    ctx.textBaseline = 'alphabetic';
    // Ligne de base (repère étiré) ; dégradé sur la hauteur des capitales, accents au-dessus
    const baseline = p.pad / stretch + p.ascent;
    const gradient = ctx.createLinearGradient(0, baseline - capAscent * p.scale, 0, baseline);
    for (const [at, alpha] of WORD.fade) gradient.addColorStop(at, inkOnPaper(WORD.ink, alpha));
    ctx.fillStyle = gradient;
    ctx.fillText(p.text, p.pad + p.bearing, baseline);

    const cell = cells[i];
    const inkLeft = i === 0 ? layout.wordLeft : centerX - p.inkWidth / 2;
    words.push({
      left: inkLeft - p.pad,
      top: layout.baseline - p.ascent * stretch - p.pad,
      width: p.width,
      height: p.height,
      uv: { x: 0, y: 1 - (y + cell.h) / atlasHeight, w: cell.w / atlasWidth, h: cell.h / atlasHeight },
    });
    y += cell.h + GAP;
  });
  return { words, width: atlasWidth, height: atlasHeight };
}

export interface WordMask {
  /** Couverture de l'encre (0 → 255), une valeur par texel, rangées de haut en bas. */
  alpha: Uint8Array;
  width: number;
  height: number;
  /** Texels par px CSS ; rectangle du masque à l'écran (px CSS). */
  res: number;
  left: number;
  top: number;
  cssWidth: number;
  cssHeight: number;
  /** Ligne de base et hauteur des capitales du mot (px CSS), centre et demi-largeur de son encre. */
  baseline: number;
  capHeight: number;
  centerX: number;
  halfWidth: number;
}

/**
 * Masque d'un mot (lettres de BIZARRE : même police, même étirement vertical), d'encre large de
 * `inkWidth` px, centré sur BIZARRE, ligne de base à `baseline` ; marge `pad` (px) autour ; au plus
 * `maxTexels` texels de large.
 */
export function drawWordMask(
  canvas: HTMLCanvasElement,
  text: string,
  layout: HeroLayout,
  inkWidth: number,
  baseline: number,
  pad: number,
  maxTexels: number,
): WordMask {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('drawWordMask : contexte 2D indisponible');
  const { k, fontPx, capAscent, stretch } = wordMetrics(ctx, layout);
  const m = ctx.measureText(text);
  const natural = (m.actualBoundingBoxLeft + m.actualBoundingBoxRight) * k;
  const scale = inkWidth / Math.max(natural, 1);
  const size = fontPx * scale;
  const ascent = m.actualBoundingBoxAscent * k * scale;
  const descent = Math.max(0, m.actualBoundingBoxDescent * k * scale);
  const cssWidth = inkWidth + 2 * pad;
  const res = Math.min(1, maxTexels / cssWidth);
  const width = Math.ceil(cssWidth * res);
  const height = Math.ceil(((ascent + descent) * stretch + 2 * pad) * res);
  canvas.width = width;
  canvas.height = height;
  // Redimensionner remet le contexte à zéro : police et transformation après
  ctx.setTransform(res, 0, 0, res * stretch, 0, 0);
  ctx.font = `${WORD.weight} ${size}px ${WORD.family}`;
  ctx.letterSpacing = `${WORD.tracking * size}px`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, pad + m.actualBoundingBoxLeft * k * scale, pad / stretch + ascent);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = pixels[i * 4 + 3];
  const centerX = layout.wordLeft + layout.wordWidth / 2;
  return {
    alpha,
    width,
    height,
    res,
    left: centerX - inkWidth / 2 - pad,
    top: baseline - ascent * stretch - pad,
    cssWidth: width / res,
    cssHeight: height / res,
    baseline,
    capHeight: capAscent * scale * stretch,
    centerX,
    halfWidth: inkWidth / 2,
  };
}
