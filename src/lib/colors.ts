import * as THREE from 'three';
import {
  converter,
  formatHex,
  interpolate,
  modeOklab,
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
registerMode(modeOklab);
registerMode(modeOklch);

const toOklch = converter('oklch');
const toRgb = converter('rgb');
const clampToSrgb = toGamut('rgb', 'oklch');

const asRgb = (color: Color): Rgb => toRgb(clampToSrgb(color));

/** En dessous de ce chroma, la teinte OKLCH d'une couleur n'a plus de sens (eau claire, gris). */
const NEUTRAL_CHROMA = 0.06;

/**
 * Interpolateur OKLCH (teinte par le chemin le plus court) entre deux couleurs. Si l'une est
 * presque neutre, ligne droite en OKLab : l'eau claire ne traverse pas l'arc-en-ciel.
 */
export function createOklchMix(from: Color | string, to: Color | string): (t: number) => Rgb {
  const neutral = [from, to].some((color) => (toOklch(color)?.c ?? 0) < NEUTRAL_CHROMA);
  const mix = interpolate([from, to], neutral ? 'oklab' : 'oklch');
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

/** Variante d'une couleur en OKLCH : rotation de teinte (degrés), luminance et chroma fixées si données. */
export function hueShift(color: Rgb | string, degrees: number, lightness?: number, chroma?: number): Rgb {
  const c = toOklch(color);
  if (!c) throw new Error('Couleur invalide');
  return asRgb({
    mode: 'oklch',
    l: lightness ?? c.l,
    c: chroma ?? c.c,
    h: (((c.h ?? 0) + degrees) % 360 + 360) % 360,
  });
}

/** Mélange OKLCH vers le blanc (pastel) ou vers une autre teinte. */
export function towards(color: Rgb | string, target: string, t: number): Rgb {
  return asRgb(interpolate([color, target], 'oklch')(t));
}

export function toHex(color: Rgb): string {
  return formatHex(color);
}
