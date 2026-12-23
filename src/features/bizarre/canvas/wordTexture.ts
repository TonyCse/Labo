import { WORD } from '../config';
import type { HeroLayout } from '../layout';

// Dessin du mot BIZARRE dans un canvas 2D, à la résolution de l'écran, avec son dégradé vertical
// (noir plein en haut, effacé au pied des lettres). Retourne la place du canvas à l'écran.

export interface WordPlacement {
  /** Rectangle du canvas à l'écran, en px CSS. */
  left: number;
  top: number;
  width: number;
  height: number;
}

function inkWithAlpha(hex: string, alpha: number) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function drawWord(canvas: HTMLCanvasElement, layout: HeroLayout, dpr: number): WordPlacement {
  const targetWidth = layout.wordWidth;

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('drawWord : contexte 2D indisponible');
  ctx.font = `${WORD.weight} 100px ${WORD.family}`;
  ctx.letterSpacing = `${WORD.tracking * 100}px`;
  const probe = ctx.measureText(WORD.text);
  const k = targetWidth / (probe.actualBoundingBoxLeft + probe.actualBoundingBoxRight);
  const fontPx = 100 * k;
  const ascent = probe.actualBoundingBoxAscent * k;
  const descent = Math.max(0, probe.actualBoundingBoxDescent * k);
  // Hauteur des capitales : proportions de la maquette (`box`) ou de la police (`width`)
  const capHeight = WORD.fit === 'box' ? layout.capHeight : ascent;
  const stretch = capHeight / ascent;

  const pad = Math.ceil(4 + fontPx * 0.02);
  const width = targetWidth + 2 * pad;
  const height = (ascent + descent) * stretch + 2 * pad;
  canvas.width = Math.ceil(width * dpr);
  canvas.height = Math.ceil(height * dpr);

  // Redimensionner remet le contexte à zéro : police et transformation après
  ctx.setTransform(dpr, 0, 0, dpr * stretch, 0, 0);
  ctx.font = `${WORD.weight} ${fontPx}px ${WORD.family}`;
  ctx.letterSpacing = `${WORD.tracking * fontPx}px`;
  ctx.textBaseline = 'alphabetic';
  const baseline = pad / stretch + ascent;
  const gradient = ctx.createLinearGradient(0, baseline - ascent, 0, baseline);
  for (const [at, alpha] of WORD.fade) gradient.addColorStop(at, inkWithAlpha(WORD.ink, alpha));
  ctx.fillStyle = gradient;
  ctx.fillText(WORD.text, pad + probe.actualBoundingBoxLeft * k, baseline);

  return { left: layout.wordLeft - pad, top: layout.baseline - capHeight - pad, width, height };
}
