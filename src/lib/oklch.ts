import { converter, formatHex, modeOklch, modeRgb, toGamut, useMode as registerMode, type Rgb } from 'culori/fn';

// Couleurs de la recette, sans three : ce module est aussi importé par le DOM et le store.

// `useMode` de culori n'est pas un hook React : simple enregistrement des espaces de couleur
registerMode(modeRgb);
registerMode(modeOklch);

const toOklch = converter('oklch');
const toRgb = converter('rgb');
const clampToSrgb = toGamut('rgb', 'oklch');

const INK = '#0E0E12';
const WHITE = '#FFFFFF';

/**
 * Mélange de couleurs en OKLCH (recette) : teinte moyennée sur le cercle, luminance et chroma
 * moyennées. Le mélange reste vif (pas de gris boueux quand deux teintes s'opposent).
 */
export function mixOklch(colors: readonly string[], weights?: readonly number[]): string {
  if (colors.length === 0) throw new Error('mixOklch : aucune couleur');
  let total = 0;
  let accA = 0;
  let accB = 0;
  let accL = 0;
  let accC = 0;
  colors.forEach((css, i) => {
    const w = weights?.[i] ?? 1;
    const c = toOklch(css);
    if (!c) return;
    const h = ((c.h ?? 0) * Math.PI) / 180;
    accA += Math.cos(h) * w;
    accB += Math.sin(h) * w;
    accL += c.l * w;
    accC += c.c * w;
    total += w;
  });
  const hue = (Math.atan2(accB, accA) * 180) / Math.PI;
  const mixed = clampToSrgb({ mode: 'oklch', l: accL / total, c: accC / total, h: (hue + 360) % 360 });
  return formatHex(toRgb(mixed) as Rgb);
}

/**
 * Variante d'une couleur en OKLCH (décalage de luminance et de chroma), en hexadécimal : mêmes teintes
 * profonde et claire que le liquide de la fiole (`shadeOklch` de `colors.ts`, qui dépend de three).
 */
export function shadeHex(css: string, deltaL: number, deltaC = 0): string {
  const c = toOklch(css);
  if (!c) return css;
  const shaded = clampToSrgb({
    mode: 'oklch',
    l: Math.min(Math.max(c.l + deltaL, 0), 1),
    c: Math.max(c.c + deltaC, 0),
    h: c.h ?? 0,
  });
  return formatHex(toRgb(shaded) as Rgb);
}

/** Nom évocateur d'une couleur, d'après sa teinte OKLCH (étiquette de la formule). */
const HUE_NAMES: readonly [maxHue: number, name: string][] = [
  [20, 'Framboise'],
  [45, 'Corail'],
  [68, 'Mandarine'],
  [90, 'Ambre'],
  [115, 'Citron'],
  [165, 'Chlorophylle'],
  [200, 'Lagon'],
  [240, 'Glacier'],
  [275, 'Cobalt'],
  [315, 'Ultraviolet'],
  [350, 'Orchidée'],
  [360, 'Framboise'],
];

export function formulaName(css: string): string {
  const c = toOklch(css);
  if (!c || c.c < 0.04) return 'Brume';
  const hue = ((c.h ?? 0) + 360) % 360;
  return HUE_NAMES.find(([max]) => hue < max)?.[1] ?? 'Framboise';
}

/** Luminance relative WCAG d'une couleur sRGB. */
function luminance(css: string): number {
  const rgb = toRgb(css);
  if (!rgb) return 0;
  const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/** Texte lisible (contraste maximal, encre ou blanc) sur un fond de la couleur donnée. */
export function readableInk(css: string): string {
  const l = luminance(css);
  const onInk = (l + 0.05) / (luminance(INK) + 0.05);
  const onWhite = 1.05 / (l + 0.05);
  return onInk >= onWhite ? INK : WHITE;
}
