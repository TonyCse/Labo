import { INGREDIENTS } from './config';
import { flaskDistance, flaskShape } from './flask/silhouette';
import { GLASS_GROUP, glassLayer, hexRgb, nextGlassShape } from './glassLayer';
import { isPartVisible } from './params';
import { PILL_TINTS, pillRuntime } from './pills';
import { useBizarre } from './store';
import { useBizarreTuning } from './tuning';

// Pastilles de la formule → formes du calque de verre (sans three) : gouttes du groupe `droplets` (elles
// fusionnent entre elles ; celle qu'on tient, aussi avec la fiole qu'elle touche), étirées par leur gelée,
// teinte légère de l'ingrédient (avivée et marbrée de la couleur reçue au contact), et leur ombre telle
// qu'avant (lueur, contact et caustique de leur couleur posés dessous, ombre neutre, halo, filet sous le
// bord bas ; tenue : l'ombre s'éloigne, s'étale et pâlit). Celle qu'on tient est écrite en dernier (son
// ombre passe par-dessus les autres). Celle qu'on tient ou qui se dissout est dans la fiole là où elle la
// recouvre : le calque ne l'y dessine pas, la fiole la dessine (`insideDrops`, lus par BizarreFlask dans la
// même image), et son ombre s'efface à mesure qu'elle entre.

type Rgb = [number, number, number];

/** Lumière par défaut (direction à l'écran, y vers le bas) : en haut, un peu à gauche. */
const LIGHT_X = -0.3 / Math.hypot(0.3, 1);
const LIGHT_Y = -1 / Math.hypot(0.3, 1);

const TONES = INGREDIENTS.map((item) => ({
  accent: hexRgb(item.tones.accent, [0, 0, 0]),
  dark: hexRgb(item.tones.dark, [0, 0, 0]),
  mid: hexRgb(item.tones.mid, [0, 0, 0]),
  light: hexRgb(item.tones.light, [0, 0, 0]),
}));

function mixInto(target: Rgb, a: Rgb, b: Rgb, k: number) {
  target[0] = a[0] + (b[0] - a[0]) * k;
  target[1] = a[1] + (b[1] - a[1]) * k;
  target[2] = a[2] + (b[2] - a[2]) * k;
  return target;
}

const WHITE: Rgb = [1, 1, 1];
const scratch: Rgb = [0, 0, 0];
const order: number[] = [];
const field = [0, 0, 0];

/** Teinte de chaque ingrédient dans la fiole (sRGB : moyenne du ton clair et de l'accent, comme `PILL_TINTS`). */
const INSIDE_TINTS: Rgb[] = TONES.map((t) => [(t.light[0] + t.accent[0]) / 2, (t.light[1] + t.accent[1]) / 2, (t.light[2] + t.accent[2]) / 2]);

/** Lumière de la goutte : en haut à gauche, tirée vers le pointeur (part `lightFollow`, toute au survol). */
function lightOf(x: number, y: number, hover: number, follow: number, out: { x: number; y: number }) {
  const r = pillRuntime;
  let lx = LIGHT_X;
  let ly = LIGHT_Y;
  const px = r.pointer.x - x;
  const py = r.pointer.y - y;
  const far = Math.hypot(px, py);
  if (r.pointer.x > -1e3 && far > 1) {
    const k = Math.min(1, Math.max(follow, 0) + 0.5 * hover);
    lx += (px / far - lx) * k;
    ly += (py / far - ly) * k;
    const len = Math.hypot(lx, ly) || 1;
    lx /= len;
    ly /= len;
  }
  out.x = lx;
  out.y = ly;
  return out;
}

const light = { x: 0, y: 0 };

/** Goutte dessinée par la fiole (part qui la recouvre) : même forme que dans le calque de verre. */
export interface InsideDrop {
  x: number;
  y: number;
  hx: number;
  hy: number;
  corner: number;
  power: number;
  angle: number;
  stretch: number;
  alpha: number;
  melt: number;
  seed: number;
  tint: Rgb;
  /** Couleur des volutes de la dissolution (accent de l'ingrédient). */
  ink: Rgb;
  lightX: number;
  lightY: number;
}

/** Gouttes dans la fiole au plus (celle qu'on tient, celles qui s'y dissolvent : toutes) ; = DROPS de flask/shaders.ts. */
export const INSIDE_MAX = 5;

export const insideDrops = {
  count: 0,
  drops: Array.from(
    { length: INSIDE_MAX },
    (): InsideDrop => ({ x: 0, y: 0, hx: 1, hy: 1, corner: 1, power: 2, angle: 0, stretch: 0, alpha: 0, melt: 0, seed: 0, tint: [1, 1, 1], ink: [1, 1, 1], lightX: LIGHT_X, lightY: LIGHT_Y }),
  ),
};

/** Forme de la goutte i (centre, demi-tailles, coins) : la même pour le calque de verre et la fiole. */
function shapeOf(i: number, target: { x: number; y: number; hx: number; hy: number; corner: number; power: number; angle: number; stretch: number }) {
  const r = pillRuntime;
  const p = r.pills[i];
  const d = useBizarreTuning.getState().droplets;
  const radius = (r.size / 2) * p.drawScale;
  target.x = p.drawX;
  target.y = p.drawY;
  if (d.capsule) {
    target.hx = radius * Math.max(d.capsuleWidth, 1);
    target.hy = radius;
    target.power = Math.max(d.superellipse, 2);
  } else {
    target.hx = target.hy = radius;
    target.power = 2;
  }
  target.corner = radius;
  target.angle = p.angle;
  target.stretch = p.stretch;
  return radius;
}

/**
 * Gouttes que la fiole dessine (tenues ou dissoutes, qui recouvrent sa silhouette), écrites depuis l'état
 * des pastilles de l'image (BizarreFlask, avant le rendu) : la part dans la fiole et celle dehors (calque
 * de verre) sont en phase.
 */
export function writeInsideDrops() {
  insideDrops.count = 0;
  const r = pillRuntime;
  if (!flaskShape.on || r.size <= 0 || !isPartVisible(useBizarre.getState().focus, 'pastilles')) return insideDrops;
  const d = useBizarreTuning.getState().droplets;
  // La goutte qu'on tient en dernier (par-dessus celles qui se dissolvent)
  for (const held of [false, true]) {
    for (let i = 0; i < r.pills.length; i++) {
      const p = r.pills[i];
      if (!p.enter || p.alpha <= 0.001 || (p.state === 'drag') !== held) continue;
      if (insideDrops.count >= INSIDE_MAX) return insideDrops;
      const drop = insideDrops.drops[insideDrops.count];
      shapeOf(i, drop);
      if (flaskDistance(drop.x, drop.y, field)[0] > Math.max(drop.hx, drop.hy) * (1 + Math.abs(drop.stretch)) + 2) continue;
      insideDrops.count++;
      drop.alpha = p.alpha;
      drop.melt = p.melt;
      drop.seed = i;
      mixInto(drop.tint, INSIDE_TINTS[i], INSIDE_TINTS[i], 0);
      mixInto(drop.ink, TONES[i].accent, TONES[i].mid, 0.35);
      lightOf(drop.x, drop.y, Math.min(Math.max(p.hover.x, 0), 1.2), d.lightFollow, light);
      drop.lightX = light.x;
      drop.lightY = light.y;
    }
  }
  return insideDrops;
}

export function writePillShapes() {
  const state = useBizarre.getState();
  const r = pillRuntime;
  if (!isPartVisible(state.focus, 'pastilles') || r.size <= 0) return;
  const tuning = useBizarreTuning.getState();
  const t = tuning.recipe;
  const d = tuning.droplets;
  glassLayer.pointer.x = r.pointer.x;
  glassLayer.pointer.y = r.pointer.y;
  glassLayer.time = r.time;
  // Celle qu'on tient en dernier
  order.length = 0;
  r.pills.forEach((p, i) => {
    if (p.state !== 'drag') order.push(i);
  });
  r.pills.forEach((p, i) => {
    if (p.state === 'drag') order.push(i);
  });

  for (const i of order) {
    const p = r.pills[i];
    if (p.state === 'in' || p.alpha <= 0.001) continue;
    const s = nextGlassShape();
    if (!s) return;
    const item = INGREDIENTS[i];
    const tones = TONES[i];
    const radius = shapeOf(i, s);
    s.group = GLASS_GROUP.droplets;
    s.alpha = p.alpha;
    const hover = Math.min(Math.max(p.hover.x, 0), 1.2);
    s.hover = hover;
    s.focus = p.focus;
    s.enter = p.enter ? 1 : 0;
    // Entrée dans la fiole : son ombre et son halo s'effacent (elle n'est plus sur la page)
    const out = 1 - Math.min(Math.max(p.inside, 0), 1);

    // Lumière : vers le pointeur (part `lightFollow`, toute au survol)
    lightOf(p.drawX, p.drawY, hover, d.lightFollow, light);
    s.lightX = light.x;
    s.lightY = light.y;

    // Verre : teinte légère de l'ingrédient (OKLab), couleur reçue au contact ; fusion avec la fiole ;
    // autour : halo (ravivé au-dessus de la fiole), filet
    mixInto(s.tint, PILL_TINTS[i], PILL_TINTS[i], 0);
    s.tintAmount = d.tint * item.glass.tint;
    s.mix = p.mix;
    mixInto(s.mixColor, p.mixColor, p.mixColor, 0);
    s.seed = i;
    s.flask = flaskShape.on ? p.flaskFuse : 0;
    mixInto(s.accent, tones.accent, tones.accent, 0);
    s.halo = t.halo * (1 + 1.2 * p.over.x) * out;
    mixInto(s.band, mixInto(scratch, tones.accent, tones.light, item.glass.bandMix), WHITE, item.glass.bandLift);
    s.bandAmount = t.band * out;

    // Ombre neutre ; tenue : plus loin et plus floue (elle quitte la page)
    const held = Math.min(Math.max(p.held.x, 0), 1.2);
    const grip = Math.min(held, 1);
    s.shadow = t.shadow * (1 - 0.3 * held) * out;
    s.shadowBlur = radius * t.shadowBlur * (1 + 0.8 * held);
    s.shadowOffset = radius * t.shadowOffset + t.heldShadow * held;

    // Ombre de couleur posée dessous : lueur mix(moyen, clair), contact du ton sombre, caustique claire
    const ground = p.ground * out;
    mixInto(s.glow, tones.mid, tones.light, t.glowLight);
    s.glowAmount = t.glow * ground * (1 - 0.45 * held) * (1 + 0.25 * p.over.x);
    mixInto(s.contact, tones.dark, tones.dark, 0);
    s.contactAmount = t.contact * ground * (1 - 0.85 * grip);
    mixInto(s.caustic, tones.light, WHITE, 0.45);
    s.causticAmount = t.caustic * ground * (1 - 0.5 * grip);
    s.glowX = t.glowX * radius;
    s.glowY = t.glowY * radius + t.heldShadow * held;
    s.glowW = t.glowWidth * radius * (1 + 0.3 * held);
    s.glowH = t.glowHeight * radius * (1 + 0.4 * held);
  }
}
