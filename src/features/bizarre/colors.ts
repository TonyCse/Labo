import { converter, formatHex, interpolate, modeOklch, modeRgb, toGamut, useMode as registerMode, type Rgb } from 'culori/fn';
import { COLOR_TRANSITION, PALETTE, type ColorKey, type Coloris } from './config';

// Coloris affiché, interpolé en OKLCH pendant un changement (sans three : lu par le DOM et par le
// canvas à chaque image). Le DOM reçoit l'accent par la variable CSS `--bz-accent`.

// `useMode` de culori n'est pas un hook React : simple enregistrement des espaces de couleur
registerMode(modeRgb);
registerMode(modeOklch);

const TONES = ['accent', 'dark', 'mid', 'light'] as const;
type Tone = (typeof TONES)[number];

const toRgb = converter('rgb');
const clampToSrgb = toGamut('rgb', 'oklch');

export const colorRuntime: Record<Tone, string> & { key: ColorKey } = {
  key: 'jaune',
  accent: PALETTE.jaune.accent,
  dark: PALETTE.jaune.dark,
  mid: PALETTE.jaune.mid,
  light: PALETTE.jaune.light,
};

let frame = 0;

function writeCss() {
  document.documentElement.style.setProperty('--bz-accent', colorRuntime.accent);
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Passe au coloris `key` (transition OKLCH, ou d'un coup si `instant`). */
export function showColor(key: ColorKey, { instant = false } = {}) {
  cancelAnimationFrame(frame);
  const to: Coloris = PALETTE[key];
  colorRuntime.key = key;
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
