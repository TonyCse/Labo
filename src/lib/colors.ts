import * as THREE from 'three';
import {
  converter,
  formatHex,
  interpolate,
  modeOklch,
  modeRgb,
  toGamut,
  useMode as registerMode,
  type Color,
  type Rgb,
} from 'culori/fn';

// Interpolations de couleurs en OKLCH (pas de passage « boueux » entre deux teintes vives),
// bornées au gamut sRGB, puis converties pour three (sRGB → linéaire).

// `useMode` de culori n'est pas un hook React : simple enregistrement des espaces de couleur
registerMode(modeRgb);
registerMode(modeOklch);

const toOklch = converter('oklch');
const toRgb = converter('rgb');
const clampToSrgb = toGamut('rgb', 'oklch');

const asRgb = (color: Color): Rgb => toRgb(clampToSrgb(color));

/** Interpolateur OKLCH (teinte par le chemin le plus court) entre deux couleurs. */
export function createOklchMix(from: Color | string, to: Color | string): (t: number) => Rgb {
  const mix = interpolate([from, to], 'oklch');
  return (t: number) => asRgb(mix(t));
}

/** Écrit une couleur sRGB culori dans une THREE.Color (espace de travail linéaire). */
export function rgbToThree(rgb: Rgb, target: THREE.Color): THREE.Color {
  return target.setRGB(rgb.r, rgb.g, rgb.b, THREE.SRGBColorSpace);
}

export function parseRgb(css: string): Rgb {
  const rgb = toRgb(css);
  if (!rgb) throw new Error(`Couleur invalide : ${css}`);
  return rgb;
}

/** Variante d'une couleur en OKLCH : décalage de luminance et de chroma. */
export function shadeOklch(color: Rgb | string, deltaL: number, deltaC = 0): Rgb {
  const c = toOklch(color);
  if (!c) throw new Error('Couleur invalide');
  return asRgb({
    mode: 'oklch',
    l: THREE.MathUtils.clamp(c.l + deltaL, 0, 1),
    c: Math.max(c.c + deltaC, 0),
    h: c.h,
  });
}

/** Mélange OKLCH vers le blanc (pastel) ou vers une autre teinte. */
export function towards(color: Rgb | string, target: string, t: number): Rgb {
  return asRgb(interpolate([color, target], 'oklch')(t));
}

export function toHex(color: Rgb): string {
  return formatHex(color);
}

/** Mélange pondéré de plusieurs couleurs en OKLCH (recette de la scène 3). */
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
    // Moyenne de teinte sur le cercle (vecteur chroma), luminance et chroma moyennées
    accA += Math.cos(h) * w;
    accB += Math.sin(h) * w;
    accL += c.l * w;
    accC += c.c * w;
    total += w;
  });
  const hue = (Math.atan2(accB, accA) * 180) / Math.PI;
  return toHex(asRgb({ mode: 'oklch', l: accL / total, c: accC / total, h: (hue + 360) % 360 }));
}
