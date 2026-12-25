import { converter, formatHex, modeOklch, modeRgb, toGamut, useMode as registerMode, type Oklch, type Rgb } from 'culori/fn';
import { mixSpec } from '../colors';
import type { BizarreTuning, IngredientId } from '../config';
import { pillRuntime } from '../pills';
import { useBizarre } from '../store';

// Teintes du ballon (sans three) : celles de la formule enregistrée (2026-12-25, demandé : « la couleur du
// ballon doit être celle de la formule ; si l'utilisateur n'a pas mis de pastille, il est rose par défaut »).
// Les pastilles versées d'elles-mêmes à la fin (formule vide, `autoPour`) ne comptent pas. Chaque teinte rose
// des réglages (`balloon`) est tournée en OKLCH vers la teinte de la formule (même écart au rose de
// référence), sa chroma suit celle de la formule (bornée) et sa clarté la suit à moitié (un ballon jaune est
// plus clair qu'un rose). Mis en cache : recalculé seulement quand la formule ou les réglages changent.

registerMode(modeRgb);
registerMode(modeOklch);

const toOklch = converter('oklch');
const toRgb = converter('rgb');
const clampToSrgb = toGamut('rgb', 'oklch');

type Balloon = BizarreTuning['balloon'];

export interface BalloonPalette {
  key: string;
  membrane: string;
  transmit: string;
  deep: string;
  glow: string;
  shadowTint: string;
  string: string;
  /** Tache de lumière passée au travers (ombre) et filet clair de la paroi du fond. */
  caustic: string;
  rim: string;
  /** Nébuleuses de la nuit dedans : teinte du ballon et sa complémentaire, assourdies. */
  nebulaA: string;
  nebulaB: string;
}

/** Pastilles versées par l'utilisateur (dans l'ordre de la formule) ; vide : ballon rose. */
export function savedFormula(): IngredientId[] {
  const { recipe } = useBizarre.getState();
  return recipe.filter((id) => !pillRuntime.pills.find((p) => p.id === id)?.auto);
}

function hue(c: Oklch) {
  return c.h ?? 0;
}

function shift(hex: string, ref: Oklch, target: Oklch | null, lightFollow: number) {
  const c = toOklch(hex) as Oklch;
  if (!target) return hex;
  const ratio = Math.min(1.3, Math.max(0.6, target.c / Math.max(ref.c, 1e-3)));
  const l = Math.min(0.97, Math.max(0.2, c.l + (target.l - ref.l) * lightFollow));
  const h = hue(c) + hue(target) - hue(ref);
  return formatHex(toRgb(clampToSrgb({ mode: 'oklch', l, c: c.c * ratio, h })) as Rgb);
}

function lerpHex(a: string, b: string, k: number) {
  const x = toRgb(a) as Rgb;
  const y = toRgb(b) as Rgb;
  return formatHex({ mode: 'rgb', r: x.r + (y.r - x.r) * k, g: x.g + (y.g - x.g) * k, b: x.b + (y.b - x.b) * k });
}

let cache: { tuning: Balloon; formula: string; palette: BalloonPalette } | null = null;

/** Teintes du ballon pour la formule enregistrée (`ids`, sinon `savedFormula()`). */
export function balloonPalette(b: Balloon, ids: readonly IngredientId[] = savedFormula()): BalloonPalette {
  const formula = ids.join('+');
  if (cache && cache.tuning === b && cache.formula === formula) return cache.palette;
  const ref = toOklch(b.membrane) as Oklch;
  // Rose de référence : la teinte moyenne du latex (membrane un peu plus chaude que le reste)
  ref.h = 355;
  const target = ids.length ? (toOklch(mixSpec(ids).tones.mid) as Oklch) : null;
  const glow = shift(b.glow, ref, target, 0.4);
  const transmit = shift(b.transmit, ref, target, 0.35);
  const nebulaA = target ? shift('#7a2a6a', ref, target, 0.2) : '#7a2a6a';
  const opposite = target ? { ...target, h: hue(target) + 160 } : null;
  const palette: BalloonPalette = {
    key: formula,
    membrane: shift(b.membrane, ref, target, 0.5),
    transmit,
    deep: shift(b.deep, ref, target, 0.45),
    glow,
    shadowTint: shift(b.shadowTint, ref, target, 0.3),
    string: shift(b.string, ref, target, 0.2),
    caustic: lerpHex(glow, '#ffffff', 0.45),
    rim: lerpHex(transmit, '#ffffff', 0.6),
    nebulaA,
    nebulaB: opposite ? shift('#2a3f8a', { mode: 'oklch', l: 0.663, c: 0.162, h: 355 + 160 }, opposite, 0.1) : '#2a3f8a',
  };
  cache = { tuning: b, formula, palette };
  return palette;
}
