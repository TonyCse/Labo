import { converter, formatHex, interpolate, modeOklch, modeRgb, toGamut, useMode as registerMode, type Rgb } from 'culori/fn';
import {
  COLOR_TRANSITION,
  GLASS_BY_COLOR,
  INGREDIENTS,
  LIQUID_BY_COLOR,
  PALETTE,
  WATER,
  type ColorKey,
  type GlassTone,
  type IngredientId,
  type LiquidTone,
  type Tincture,
} from './config';

// Teinte affichée (sans three : lue par le DOM et par le canvas à chaque image) : tons interpolés en
// OKLCH pendant un changement ; réglages du verre et du liquide visés (fondus par le canvas). Une
// teinte est un coloris de la maquette, ou le mélange des pastilles versées dans la fiole (formule).
// Le DOM reçoit l'accent par la variable CSS `--bz-accent`.

// `useMode` de culori n'est pas un hook React : simple enregistrement des espaces de couleur
registerMode(modeRgb);
registerMode(modeOklch);

const TONES = ['accent', 'dark', 'mid', 'light'] as const;
type Tone = (typeof TONES)[number];

const toRgb = converter('rgb');
const toOklch = converter('oklch');
const clampToSrgb = toGamut('rgb', 'oklch');

/** Teinte nommée : `id` distingue deux teintes (changement à jouer ou non). */
export interface ColorSpec extends Tincture {
  id: string;
}

export const colorRuntime: Record<Tone, string> & { id: string; glass: GlassTone; liquid: LiquidTone } = {
  id: 'jaune',
  accent: PALETTE.jaune.accent,
  dark: PALETTE.jaune.dark,
  mid: PALETTE.jaune.mid,
  light: PALETTE.jaune.light,
  glass: GLASS_BY_COLOR.jaune,
  liquid: LIQUID_BY_COLOR.jaune,
};

/** Coloris de la maquette. */
export function colorwaySpec(key: ColorKey): ColorSpec {
  return { id: key, tones: PALETTE[key], glass: GLASS_BY_COLOR[key], liquid: LIQUID_BY_COLOR[key] };
}

/**
 * Teinte moyenne OKLCH de plusieurs `#rrggbb` (°), pondérée par la chroma : direction de la somme des
 * vecteurs a, b.
 */
function meanHue(hexes: string[]) {
  let a = 0;
  let b = 0;
  for (const hex of hexes) {
    const color = toOklch(hex);
    const hue = ((color?.h ?? 0) * Math.PI) / 180;
    a += (color?.c ?? 0) * Math.cos(hue);
    b += (color?.c ?? 0) * Math.sin(hue);
  }
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return h < 0 ? h + 360 : h;
}

/**
 * Mélange OKLCH de plusieurs `#rrggbb` à la teinte `hue` (commune aux tons d'un liquide : chaque ton
 * mêlé à part prendrait sa propre teinte, le liquide virerait du violet au cyan) : clarté et chroma
 * moyennes, la chroma gardée (deux teintes éloignées donnent une troisième teinte vive, comme des
 * pigments, pas un gris).
 */
function mixHexes(hexes: string[], hue: number) {
  let l = 0;
  let c = 0;
  for (const hex of hexes) {
    const color = toOklch(hex);
    l += color?.l ?? 0;
    c += color?.c ?? 0;
  }
  const n = Math.max(hexes.length, 1);
  return formatHex(toRgb(clampToSrgb({ mode: 'oklch', l: l / n, c: c / n, h: hue })) as Rgb);
}

function mean<T extends object>(items: T[], key: keyof T) {
  return items.reduce((sum, item) => sum + (item[key] as number), 0) / Math.max(items.length, 1);
}

/** Formule : mélange des pastilles versées (ordre indifférent) ; fiole vide : eau claire. */
export function mixSpec(ids: readonly IngredientId[]): ColorSpec {
  const parts = INGREDIENTS.filter((item) => ids.includes(item.id));
  if (parts.length === 0) return { id: 'eau', ...WATER };
  // Une seule pastille : sa teinte telle quelle (coloris de la maquette compris)
  if (parts.length === 1) return { id: `mix:${parts[0].id}`, tones: parts[0].tones, glass: parts[0].glass, liquid: parts[0].liquid };
  const glasses = parts.map((p) => p.glass);
  // Une teinte pour tout le liquide : celle du mélange des tons moyens
  const hue = meanHue(parts.map((p) => p.tones.mid));
  const liquids = parts.map((p) => p.liquid);
  return {
    id: `mix:${parts.map((p) => p.id).join('+')}`,
    tones: {
      accent: mixHexes(parts.map((p) => p.tones.accent), hue),
      dark: mixHexes(parts.map((p) => p.tones.dark), hue),
      mid: mixHexes(parts.map((p) => p.tones.mid), hue),
      light: mixHexes(parts.map((p) => p.tones.light), hue),
    },
    glass: {
      tint: mean(glasses, 'tint'),
      shade: mean(glasses, 'shade'),
      bandMix: mean(glasses, 'bandMix'),
      bandLift: mean(glasses, 'bandLift'),
      glowWhite: mean(glasses, 'glowWhite'),
      inner: mean(glasses, 'inner'),
      outer: mean(glasses, 'outer'),
      above: mean(glasses, 'above'),
      below: mean(glasses, 'below'),
    },
    liquid: { whiten: mean(liquids, 'whiten'), shift: mean(liquids, 'shift'), foam: mean(liquids, 'foam') },
  };
}

const neonCache = new Map<string, string>();

/**
 * Teinte fluorescente d'un `#rrggbb` (liquide d'EURÊKA en mode sombre) : même teinte OKLCH, à la chroma
 * la plus forte que le sRGB permette (sommet de la teinte), clarté au moins `lightness` ; un gris (eau
 * claire) le reste, sans teinte inventée.
 */
export function neonOf(hex: string, lightness: number) {
  const key = `${hex}:${lightness}`;
  const cached = neonCache.get(key);
  if (cached) return cached;
  const source = toOklch(hex);
  const h = source?.h ?? 0;
  const chroma = 0.4 * Math.min(1, (source?.c ?? 0) / 0.06);
  // Sommet : clarté où la teinte tient le plus de chroma dans le sRGB
  let best = { l: 0.7, c: 0 };
  for (let l = 0.3; l <= 0.98; l += 0.02) {
    const c = toOklch(clampToSrgb({ mode: 'oklch', l, c: chroma, h }))?.c ?? 0;
    if (c > best.c) best = { l, c };
  }
  const out = formatHex(toRgb(clampToSrgb({ mode: 'oklch', l: Math.max(best.l, lightness), c: best.c, h })) as Rgb);
  if (neonCache.size > 64) neonCache.clear();
  neonCache.set(key, out);
  return out;
}

let frame = 0;

function writeCss() {
  document.documentElement.style.setProperty('--bz-accent', colorRuntime.accent);
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Passe à la teinte `spec` (transition OKLCH, ou d'un coup si `instant`). */
export function showColor(spec: ColorSpec, { instant = false } = {}) {
  cancelAnimationFrame(frame);
  const to = spec.tones;
  colorRuntime.id = spec.id;
  colorRuntime.glass = spec.glass;
  colorRuntime.liquid = spec.liquid;
  if (instant) {
    for (const tone of TONES) colorRuntime[tone] = to[tone];
    writeCss();
    return;
  }
  const lerps = TONES.map((tone) => interpolate([colorRuntime[tone], to[tone]], 'oklch'));
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / (COLOR_TRANSITION * 1000));
    const e = easeInOut(t);
    TONES.forEach((tone, i) => {
      colorRuntime[tone] = t >= 1 ? to[tone] : formatHex(toRgb(clampToSrgb(lerps[i](e))) as Rgb);
    });
    writeCss();
    if (t < 1) frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}
