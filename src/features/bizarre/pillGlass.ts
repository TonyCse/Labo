import { INGREDIENTS } from './config';
import { flaskShape } from './flask/silhouette';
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
// ombre passe par-dessus les autres).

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
    const radius = (r.size / 2) * p.drawScale;
    s.x = p.drawX;
    s.y = p.drawY;
    if (d.capsule) {
      s.hx = radius * Math.max(d.capsuleWidth, 1);
      s.hy = radius;
      s.power = Math.max(d.superellipse, 2);
    } else {
      s.hx = s.hy = radius;
      s.power = 2;
    }
    s.corner = radius;
    s.angle = p.angle;
    s.stretch = p.stretch;
    s.group = GLASS_GROUP.droplets;
    s.alpha = p.alpha;
    const hover = Math.min(Math.max(p.hover.x, 0), 1.2);
    s.hover = hover;
    s.focus = p.focus;

    // Lumière : vers le pointeur (part `lightFollow`, toute au survol)
    let lx = LIGHT_X;
    let ly = LIGHT_Y;
    const px = r.pointer.x - p.drawX;
    const py = r.pointer.y - p.drawY;
    const far = Math.hypot(px, py);
    if (r.pointer.x > -1e3 && far > 1) {
      const follow = Math.min(1, Math.max(d.lightFollow, 0) + 0.5 * hover);
      lx += (px / far - lx) * follow;
      ly += (py / far - ly) * follow;
      const len = Math.hypot(lx, ly) || 1;
      lx /= len;
      ly /= len;
    }
    s.lightX = lx;
    s.lightY = ly;

    // Verre : teinte légère de l'ingrédient (OKLab), couleur reçue au contact ; fusion avec la fiole ;
    // autour : halo (ravivé au-dessus de la fiole), filet
    mixInto(s.tint, PILL_TINTS[i], PILL_TINTS[i], 0);
    s.tintAmount = d.tint * item.glass.tint;
    s.mix = p.mix;
    mixInto(s.mixColor, p.mixColor, p.mixColor, 0);
    s.seed = i;
    s.flask = flaskShape.on ? p.flaskFuse : 0;
    mixInto(s.accent, tones.accent, tones.accent, 0);
    s.halo = t.halo * (1 + 1.2 * p.over.x);
    mixInto(s.band, mixInto(scratch, tones.accent, tones.light, item.glass.bandMix), WHITE, item.glass.bandLift);
    s.bandAmount = t.band;

    // Ombre neutre ; tenue : plus loin et plus floue (elle quitte la page)
    const held = Math.min(Math.max(p.held.x, 0), 1.2);
    const grip = Math.min(held, 1);
    s.shadow = t.shadow * (1 - 0.3 * held);
    s.shadowBlur = radius * t.shadowBlur * (1 + 0.8 * held);
    s.shadowOffset = radius * t.shadowOffset + t.heldShadow * held;

    // Ombre de couleur posée dessous : lueur mix(moyen, clair), contact du ton sombre, caustique claire
    const ground = p.ground;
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
