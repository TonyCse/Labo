import { useCursor } from '@/store/useCursor';
import { INGREDIENTS, type IngredientId } from './config';
import { writeStyle } from './domWrite';
import { flaskRuntime } from './flask/flaskRuntime';
import { kickFlask } from './flask/motion';
import { hitFlask } from './flask/pointer';
import { flaskDistance, flaskShape, updateFlaskShape } from './flask/silhouette';
import { hexRgb, srgbToOklab } from './glassLayer';
import { pillLayout, type HeroLayout } from './layout';
import { addIngredient, clearRecipe, removeIngredients, useBizarre } from './store';
import { useBizarreTuning } from './tuning';

// Formule (sans three) : pastilles DOM (vrais boutons : glisser, clic, clavier) dont le canvas dessine le
// verre en gouttes de Liquid Glass (pillGlass.ts → canvas/glassLayer), calé sur l'état écrit ici à chaque
// image (`stepPills`, appelé par le pas du défilement : DOM et canvas en phase).
// Une pastille est posée (elle flotte à sa place : celle de la mise en page, ou là où on l'a lâchée),
// tenue (elle suit le pointeur), versée (arc jusqu'au col, elle rapetisse et s'efface ; à l'arrivée le
// liquide prend le mélange, secousse et gerbe), dissoute (lâchée dans la fiole ou à son contact : elle finit
// d'entrer, tombe jusqu'au liquide et s'y dissout, sans repasser par le col), dans la fiole (cachée) ou en
// sortie (du col à sa place : la fiole vidée). Tenue ou dissoute, la part de la goutte qui recouvre la
// fiole est dans la fiole : c'est la fiole qui la dessine (pillGlass.ts → BizarreFlask). Ressorts à la SwiftUI (réponse, amortissement) intégrés à 240 Hz : position, échelle
// à l'appui, gelée (étirement à surface conservée : tenseur qui somme le mouvement, le contact des autres
// gouttes et celui de la fiole, rebond à l'arrêt). Au contact, les couleurs se mêlent (chacune reçoit
// celle de l'autre, marbrée, et la garde un temps). Tenue, elle fusionne avec la fiole qu'elle touche et
// y entre ; lâchée en contact ou dedans, dissoute (sans WebGL : versée). Lâchées en chevauchement, elles s'écartent doucement.
// Clic ou touche sans glisser : versée d'elle-même. Clic sur la fiole qui en contient : vidée
// (`emptyFlask`), toutes ressortent.

type PillState = 'slot' | 'drag' | 'absorb' | 'melt' | 'in' | 'out';
type Rgb = [number, number, number];

/** Teinte de chaque ingrédient dans le verre (mix(clair, accent), en OKLab). */
export const PILL_TINTS: Rgb[] = INGREDIENTS.map((item) => {
  const light = hexRgb(item.tones.light, [0, 0, 0]);
  const accent = hexRgb(item.tones.accent, [0, 0, 0]);
  return srgbToOklab([(light[0] + accent[0]) / 2, (light[1] + accent[1]) / 2, (light[2] + accent[2]) / 2], [0, 0, 0]);
});

interface Spring {
  x: number;
  v: number;
}

export interface Pill {
  id: IngredientId;
  el: HTMLButtonElement | null;
  label: HTMLElement | null;
  state: PillState;
  /** Centre (px) et vitesse (ressort de position). */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Cible du glisser (pointeur moins la prise) et sa valeur à l'image précédente (vitesse du pointeur). */
  tx: number;
  ty: number;
  ptx: number;
  pty: number;
  /** Place choisie (lâchée là), en part de l'écran ; NaN : sa place de la mise en page. */
  homeU: number;
  homeV: number;
  /** Versement et sortie : départ (px), temps écoulé (s). */
  fromX: number;
  fromY: number;
  t: number;
  /** Centre à l'image précédente (vitesse hors glisser). */
  lastX: number;
  lastY: number;
  /**
   * Gelée : vitesse lissée (px/s), direction lissée (unité) ; déformation en tenseur (log de l'étirement
   * × (cos 2φ, sin 2φ), ressorts) ; étirement (part, surface conservée) et son axe (rad).
   */
  fvx: number;
  fvy: number;
  dirX: number;
  dirY: number;
  defA: Spring;
  defB: Spring;
  stretch: number;
  angle: number;
  /** Mélange reçu au contact (0 → 1) et couleur reçue (OKLab). */
  mix: number;
  mixColor: Rgb;
  /** Fusion avec la fiole (0 → 1, tenue) ; en contact (lâchée : versée) ; attirée (px). */
  flaskFuse: number;
  touching: boolean;
  pullX: number;
  pullY: number;
  /**
   * Dans la fiole : là où elle la recouvre, la goutte est dessinée par la fiole (tenue, dissoute) ; part
   * entrée (0 → 1) ; dissolution (0 → 1) ; tombée dans le liquide (ajoutée à la formule).
   */
  enter: boolean;
  inside: number;
  melt: number;
  splashed: boolean;
  added: boolean;
  /** Versée d'elle-même à la fin (formule vide) : elle ressort quand on remonte (`unpourAuto`). */
  auto: boolean;
  /** Échelle à l'appui et tenue (ressort). */
  grip: Spring;
  /** Dessin (lu par le canvas) : centre soulevé, échelle, opacité du verre, ombre de couleur (0 → 1). */
  drawX: number;
  drawY: number;
  drawScale: number;
  alpha: number;
  ground: number;
  /** Tenue (0 → 1), au-dessus de la fiole, survol (ressorts), focus clavier (fondu). */
  held: Spring;
  over: Spring;
  hover: Spring;
  focus: number;
  hovered: boolean;
  pressed: boolean;
  focusVisible: boolean;
  dropOver: boolean;
  /** Appui : pointeur, décalage au centre, départ ; glissé (le clic qui suit est ignoré). */
  pointerId: number;
  grabX: number;
  grabY: number;
  downX: number;
  downY: number;
  moved: boolean;
  skipClick: boolean;
  placed: boolean;
}

function newPill(id: IngredientId): Pill {
  return {
    id,
    el: null,
    label: null,
    state: 'slot',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    ptx: 0,
    pty: 0,
    homeU: Number.NaN,
    homeV: Number.NaN,
    fromX: 0,
    fromY: 0,
    t: 0,
    lastX: 0,
    lastY: 0,
    fvx: 0,
    fvy: 0,
    dirX: 1,
    dirY: 0,
    defA: { x: 0, v: 0 },
    defB: { x: 0, v: 0 },
    stretch: 0,
    angle: 0,
    mix: 0,
    mixColor: [1, 0, 0],
    flaskFuse: 0,
    touching: false,
    pullX: 0,
    pullY: 0,
    enter: false,
    inside: 0,
    melt: 0,
    splashed: false,
    added: false,
    auto: false,
    grip: { x: 1, v: 0 },
    drawX: 0,
    drawY: 0,
    drawScale: 1,
    alpha: 0,
    ground: 1,
    held: { x: 0, v: 0 },
    over: { x: 0, v: 0 },
    hover: { x: 0, v: 0 },
    focus: 0,
    hovered: false,
    pressed: false,
    focusVisible: false,
    dropOver: false,
    pointerId: -1,
    grabX: 0,
    grabY: 0,
    downX: 0,
    downY: 0,
    moved: false,
    skipClick: false,
    placed: false,
  };
}

export const pillRuntime = {
  pills: INGREDIENTS.map((item) => newPill(item.id)),
  /** Diamètre (px) et corps du texte. */
  size: 0,
  font: 0,
  /** Formule parue (0 → 1, défilement). */
  share: 0,
  /** Pointeur (px) : lumière du verre. */
  pointer: { x: -1e4, y: -1e4 },
  /** Ballon de la mise en page (sans WebGL : cible du lâcher). */
  ball: { x: 0, y: 0, radius: 0 },
  /** Écran de la composition (px) : places choisies en part de l'écran. */
  width: 1,
  height: 1,
  /** Zone où une pastille peut être posée (centres, px). */
  bounds: { left: 0, right: 1, top: 0, bottom: 1 },
  time: 0,
};

/** Seuil du glisser (px) : en deçà, l'appui reste un clic. */
const SLOP = 6;
/** Pas des ressorts (s) : 240 Hz. */
const SUBSTEP = 1 / 240;
/** Étirement maximal (log) : la goutte reste une goutte. */
const MAX_LOG_STRETCH = Math.log(1.6);

// Contacts de l'image (tenseur ajouté, contact le plus fort, couleur reçue)
const COUNT = INGREDIENTS.length;
const contactA = new Float64Array(COUNT);
const contactB = new Float64Array(COUNT);
const touchMax = new Float64Array(COUNT);
const partnerW = new Float64Array(COUNT);
const partner: Rgb[] = Array.from({ length: COUNT }, () => [0, 0, 0]);
const field = [0, 0, 0];

let root: HTMLElement | null = null;
let rootSize = '';
let rootFont = '';

function clamp01(x: number) {
  return Math.min(1, Math.max(0, x));
}

function smooth(x: number) {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function easeOutBack(t: number) {
  const c = 1.4;
  const x = clamp01(t) - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

/** Ressort amorti (raideur, amortissement), pour les fondus d'état (survol, tenue). */
function stepSpring(spring: Spring, target: number, stiffness: number, damping: number, dt: number) {
  spring.v += (stiffness * (target - spring.x) - damping * spring.v) * dt;
  spring.x += spring.v * dt;
}

/** Ressort à la SwiftUI : raideur (2π / réponse)², amortissement 4π × part / réponse (masse 1). */
function swiftCoefficients(response: number, damping: number) {
  const r = Math.max(response, 0.02);
  return { k: ((2 * Math.PI) / r) ** 2, c: (4 * Math.PI * Math.max(damping, 0)) / r };
}

function swiftStep(spring: Spring, target: number, k: number, c: number, h: number) {
  spring.v += (k * (target - spring.x) - c * spring.v) * h;
  spring.x += spring.v * h;
}

/** Point (px) au-dessus de la fiole : silhouette de repos, sans WebGL le ballon de la mise en page. */
function overFlask(x: number, y: number) {
  if (flaskRuntime.visible) return hitFlask(x, y, 1);
  const { ball } = pillRuntime;
  return ball.radius > 0 && Math.hypot(x - ball.x, y - ball.y) < ball.radius;
}

/** Ouverture du col (px), avec la fiole qui flotte. */
function lipPoint() {
  if (flaskRuntime.visible && flaskRuntime.radius > 0) {
    return {
      x: flaskRuntime.lipX + flaskRuntime.x - flaskRuntime.restX,
      y: flaskRuntime.lipY + flaskRuntime.y - flaskRuntime.restY,
    };
  }
  const { ball } = pillRuntime;
  return { x: ball.x + 0.8 * ball.radius, y: ball.y - 1.8 * ball.radius };
}

/** Arc du versement : de `from` jusqu'au col, en passant au-dessus (elle tombe dans l'ouverture). */
function arc(fromX: number, fromY: number, k: number) {
  const lip = lipPoint();
  const lift = Math.max(40, Math.hypot(lip.x - fromX, lip.y - fromY) * 0.3);
  const cx = fromX * 0.35 + lip.x * 0.65;
  // Point de contrôle borné au haut de l'écran : l'arc d'une pastille lointaine ne passe pas sous la nav
  const cy = Math.max(Math.min(fromY, lip.y) - lift, 0);
  const a = 1 - k;
  return { x: a * a * fromX + 2 * a * k * cx + k * k * lip.x, y: a * a * fromY + 2 * a * k * cy + k * k * lip.y };
}

function startAbsorb(p: Pill) {
  p.state = 'absorb';
  p.fromX = p.x;
  p.fromY = p.y;
  p.t = 0;
}

/** Lâchée dans la fiole (ou à son contact) : elle finit d'entrer, tombe jusqu'au liquide, s'y dissout. */
function startMelt(p: Pill) {
  p.state = 'melt';
  p.t = 0;
  p.melt = 0;
  p.splashed = false;
  p.added = false;
}

/**
 * Tombée dans le liquide : secousse et gerbe ; ajoutée à la formule (le liquide prend le mélange) au cours
 * de la dissolution (`added`), d'emblée au gel et en mouvement réduit.
 */
function splash(p: Pill, still: boolean) {
  p.splashed = true;
  p.t = 0;
  handFocus(p);
  if (still) addMelted(p);
  else kickFlask();
}

function addMelted(p: Pill) {
  if (p.added) return;
  p.added = true;
  addIngredient(p.id);
}

/** Place choisie : là où on l'a lâchée (gardée dans l'écran), en part de l'écran (suit un redimensionnement). */
function setHome(p: Pill, x: number, y: number) {
  const { bounds: b, width, height } = pillRuntime;
  p.homeU = Math.min(Math.max(x, b.left), Math.max(b.left, b.right)) / Math.max(width, 1);
  p.homeV = Math.min(Math.max(y, b.top), Math.max(b.top, b.bottom)) / Math.max(height, 1);
}

/** Focus d'une pastille qui part dans la fiole : passe à la suivante encore posée, sinon à la fiole. */
function handFocus(p: Pill) {
  if (!p.el || document.activeElement !== p.el) return;
  const { pills } = pillRuntime;
  const from = pills.indexOf(p);
  const next = pills.map((_, k) => pills[(from + 1 + k) % pills.length]).find((other) => other !== p && other.el && other.state === 'slot');
  const target = next?.el ?? document.querySelector<HTMLElement>('.bz-flask-key');
  target?.focus({ preventScroll: true });
}

/**
 * Fiole vidée (clic ou touche sur la fiole pendant la formule) : les pastilles versées ressortent du col
 * une à une et regagnent leur place, eau claire, une secousse. Faux si elle était déjà vide.
 */
export function emptyFlask() {
  const { recipe, freeze, reducedMotion } = useBizarre.getState();
  if (!recipe.length) return false;
  let order = 0;
  for (const id of recipe) {
    const p = pillRuntime.pills.find((pill) => pill.id === id);
    if (!p || !(p.state === 'in' || (p.state === 'melt' && p.added))) continue;
    p.state = 'out';
    p.auto = false;
    p.t = reducedMotion ? 0 : -0.09 * order++;
  }
  clearRecipe();
  if (!freeze && !reducedMotion) kickFlask();
  return true;
}

/**
 * Fin de la page avec une formule vide : toutes les pastilles encore posées sont versées, une à une
 * (`instant` : d'un coup, la fiole a déjà éclaté ; mouvement réduit aussi). Marquées : elles ressortent
 * quand on remonte (`unpourAuto`).
 */
export function autoPour(instant: boolean) {
  const { reducedMotion } = useBizarre.getState();
  const waiting = pillRuntime.pills.filter((p) => p.state === 'slot');
  for (const p of waiting) p.auto = true;
  if (instant || reducedMotion) {
    for (const p of waiting) addIngredient(p.id);
    return;
  }
  waiting.forEach((p, order) => {
    startAbsorb(p);
    // Départ échelonné (le versement attend à sa place tant que t < 0)
    p.t = -0.13 * order;
  });
}

/**
 * Le versement automatique rejoué à rebours (on remonte sous son seuil, la fiole reconstituée) : les
 * pastilles versées d'elles-mêmes ressortent du col une à une, la dernière versée d'abord, et regagnent
 * leur place ; une encore en route repart d'où elle est. Celles qu'on a versées soi-même restent (la
 * formule) ; seules, la fiole revient à l'eau claire. Une secousse.
 */
export function unpourAuto() {
  const { freeze, reducedMotion } = useBizarre.getState();
  const back = pillRuntime.pills.filter((p) => p.auto);
  if (!back.length) return;
  const absorbTime = reducedMotion ? 0 : Math.max(useBizarreTuning.getState().recipe.absorb, 0.05);
  const outTime = absorbTime * 0.85;
  let order = 0;
  for (let i = back.length - 1; i >= 0; i--) {
    const p = back[i];
    p.auto = false;
    if (p.state === 'absorb') {
      // Pas encore partie : elle reste à sa place ; en route : même point de l'arc, parcouru à rebours
      if (p.t <= 0) p.state = 'slot';
      else {
        p.state = 'out';
        p.t = absorbTime > 0 ? (1 - clamp01(p.t / absorbTime)) * outTime : 0;
      }
      continue;
    }
    if (p.state !== 'in') continue;
    p.state = 'out';
    p.t = reducedMotion ? 0 : -0.11 * order++;
  }
  removeIngredients(back.map((p) => p.id));
  if (!freeze && !reducedMotion) kickFlask();
}

/**
 * Pas des pastilles (px d'écran) : places (mise en page ou choisies, écartées si elles se chevauchent),
 * apparition (`share`, défilement), départ de celles restées dehors à la fin (`leave`), états, ressorts,
 * gelée, dessin. Écrit le DOM (seulement ce qui change) ; le canvas lit `pillRuntime`.
 */
export function stepPills(dt: number, share: number, layout: HeroLayout, width: number, height: number, leave = 0) {
  const r = pillRuntime;
  const state = useBizarre.getState();
  const tuning = useBizarreTuning.getState();
  const t = tuning.recipe;
  const d = tuning.droplets;
  const lift = tuning.button.lift;
  const still = state.freeze || state.reducedMotion;
  const reduced = state.reducedMotion;
  const n = r.pills.length;
  const L = pillLayout(layout, width, height, n, t, d.fuse);
  r.size = L.size;
  r.font = L.font;
  r.share = share;
  r.ball = layout.flask;
  r.width = width;
  r.height = height;
  r.bounds = L.bounds;
  if (!still) r.time += dt;
  const recipe = state.recipe;

  if (root) {
    const size = `${L.size.toFixed(2)}px`;
    const font = `${L.font.toFixed(2)}px`;
    if (size !== rootSize) root.style.setProperty('--bz-pill-size', (rootSize = size));
    if (font !== rootFont) root.style.setProperty('--bz-pill-font', (rootFont = font));
  }

  // Places : la mise en page, ou là où on l'a lâchée (gardée dans l'écran)
  const b = L.bounds;
  const homes = r.pills.map((p, i) => {
    if (Number.isNaN(p.homeU)) return { x: L.slots[i].x, y: L.slots[i].y };
    return {
      x: Math.min(Math.max(p.homeU * width, b.left), Math.max(b.left, b.right)),
      y: Math.min(Math.max(p.homeV * height, b.top), Math.max(b.top, b.bottom)),
    };
  });
  // Lâchées en chevauchement : elles s'écartent doucement (au moins l'une a été déplacée ; libellés lisibles,
  // et assez loin l'une de l'autre pour ne plus fusionner)
  const want = L.size + Math.max(d.repelGap, d.fuse / 2 + 4);
  const rate = still ? 1 : 1 - Math.exp(-Math.max(d.repel, 0) * dt);
  for (let i = 0; i < n; i++) {
    const a = r.pills[i];
    if (a.state !== 'slot') continue;
    for (let j = i + 1; j < n; j++) {
      const c = r.pills[j];
      if (c.state !== 'slot' || (Number.isNaN(a.homeU) && Number.isNaN(c.homeU))) continue;
      const ha = homes[i];
      const hc = homes[j];
      const dx = hc.x - ha.x;
      const dy = hc.y - ha.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= want) continue;
      const push = ((want - dist) / 2) * rate;
      const ux = dist > 1e-3 ? dx / dist : Math.cos(i + j);
      const uy = dist > 1e-3 ? dy / dist : Math.sin(i + j);
      setHome(a, ha.x - ux * push, ha.y - uy * push);
      setHome(c, hc.x + ux * push, hc.y + uy * push);
      homes[i] = { x: a.homeU * width, y: a.homeV * height };
      homes[j] = { x: c.homeU * width, y: c.homeV * height };
    }
  }

  const stagger = Math.min(t.stagger, 0.9 / Math.max(n - 1, 1));
  const absorbTime = reduced ? 0 : Math.max(t.absorb, 0.05);
  const outTime = absorbTime * 0.85;
  const follow = swiftCoefficients(d.followResponse, d.followDamping);
  const press = swiftCoefficients(d.pressResponse, d.pressDamping);
  const jelly = swiftCoefficients(d.jellyResponse, d.jellyDamping);
  const steps = Math.max(1, Math.min(24, Math.ceil(dt / SUBSTEP - 1e-6)));
  const h = dt / steps;
  const velocityMix = dt > 0 ? 1 - Math.exp(-dt / Math.max(d.velocityLag, 1e-3)) : 0;
  const angleMix = dt > 0 ? 1 - Math.exp(-dt / Math.max(d.angleLag, 1e-3)) : 0;

  // Contacts entre gouttes (positions de l'image précédente) : à moins de `fuse`, elles s'étirent l'une
  // vers l'autre, puis s'écrasent l'une contre l'autre (même axe pour les deux) ; au pont, la couleur de
  // chacune passe dans l'autre
  updateFlaskShape(d.flaskNeck, d.flaskLip, d.flaskLipDepth);
  const reach = Math.max(d.fuse, 1);
  contactA.fill(0);
  contactB.fill(0);
  touchMax.fill(0);
  partnerW.fill(0);
  for (const c of partner) c.fill(0);
  const shown = (p: Pill) => p.placed && p.state !== 'in' && p.state !== 'melt' && p.alpha > 0.01;
  for (let i = 0; i < n; i++) {
    const a = r.pills[i];
    if (!shown(a)) continue;
    const ra = (L.size / 2) * a.drawScale;
    for (let j = i + 1; j < n; j++) {
      const c = r.pills[j];
      if (!shown(c)) continue;
      const rc = (L.size / 2) * c.drawScale;
      const dx = c.x - a.x;
      const dy = c.y - a.y;
      const dist = Math.hypot(dx, dy);
      const gap = dist - ra - rc;
      if (gap >= reach) continue;
      const small = Math.min(ra, rc);
      let e = gap > 0 ? d.contactStretch * (1 - gap / reach) ** 2 : -d.contactSquash * Math.min(1, -gap / small);
      // Fondues en une seule goutte (centres confondus) : plus d'axe
      e *= smooth(dist / (0.35 * (ra + rc)));
      const le = Math.log(1 + Math.max(e, -0.6));
      const phi = 2 * Math.atan2(dy, dx);
      contactA[i] += Math.cos(phi) * le;
      contactB[i] += Math.sin(phi) * le;
      contactA[j] += Math.cos(phi) * le;
      contactB[j] += Math.sin(phi) * le;
      const touch = smooth((reach * 0.5 - gap) / (reach * 0.5 + 0.3 * small));
      if (touch <= 0) continue;
      touchMax[i] = Math.max(touchMax[i], touch);
      touchMax[j] = Math.max(touchMax[j], touch);
      partnerW[i] += touch;
      partnerW[j] += touch;
      for (let k = 0; k < 3; k++) {
        partner[i][k] += touch * PILL_TINTS[j][k];
        partner[j][k] += touch * PILL_TINTS[i][k];
      }
    }
  }

  r.pills.forEach((p, i) => {
    // Une pastille versée ailleurs (état rechargé, autre onglet du store) : dans la fiole
    if (recipe.includes(p.id) && p.state === 'slot') p.state = 'in';
    if (!recipe.includes(p.id) && p.state === 'in') p.state = 'slot';
    const period = Math.max(t.floatPeriod, 0.5) * (1 + 0.14 * ((i % 3) - 1));

    const home = homes[i];
    // À la fin, celles restées dehors s'effacent comme elles sont venues (la dernière parue d'abord)
    const away = p.state === 'slot' ? smooth((leave - (n - 1 - i) * stagger) / (1 - (n - 1) * stagger)) : 0;
    const appear = smooth((share - i * stagger) / (1 - (n - 1) * stagger)) * (1 - away);
    // Flottement désynchronisé (période et phase propres)
    const phase = (r.time / period) * Math.PI * 2 + i * 1.7;
    const restX = home.x + (still ? 0 : Math.cos(phase * 0.7 + i) * t.float * 0.6);
    const restY = home.y + (still ? 0 : Math.sin(phase) * t.float) + (1 - appear) * t.rise;
    if (!p.placed) {
      p.x = p.lastX = restX;
      p.y = p.lastY = restY;
      p.vx = p.vy = 0;
      p.placed = true;
    }

    // Apparition : elle grossit avec un léger rebond (lié au défilement, réversible)
    let scale = reduced ? 1 : t.pop + (1 - t.pop) * easeOutBack(appear);
    let alpha = appear;
    // Libellé (DOM) : comme le verre, sauf pendant la dissolution où il part avant (ci-dessous)
    let domAlpha = -1;
    let ground = 1;
    let suck = 0;
    // Position : ressort vers sa cible (place, pointeur) ; versement et sortie : sur l'arc
    let springX = Number.NaN;
    let springY = Number.NaN;
    switch (p.state) {
      case 'slot':
      case 'in':
        springX = restX;
        springY = restY;
        if (p.state === 'in') alpha = 0;
        break;
      case 'drag':
        springX = p.tx;
        springY = p.ty;
        alpha = Math.max(appear, 0.6);
        break;
      case 'absorb': {
        p.t += dt;
        const k = absorbTime > 0 ? clamp01(p.t / absorbTime) : 1;
        const point = arc(p.fromX, p.fromY, easeInOut(k));
        p.x = point.x;
        p.y = point.y;
        scale = 1 + (t.absorbScale - 1) * k * k;
        alpha = Math.max(appear, 0.6) * (1 - smooth((k - 0.7) / 0.3));
        ground = 1 - smooth(k / 0.45);
        // Aspirée : la goutte s'étire vers le col (dans le sens de sa course)
        suck = d.suck * smooth(k / 0.6) * (1 - smooth((k - 0.8) / 0.2));
        if (k >= 1) {
          handFocus(p);
          p.state = 'in';
          alpha = 0;
          addIngredient(p.id);
          if (!still) kickFlask();
        }
        break;
      }
      case 'melt': {
        ground = 0;
        alpha = 1;
        const f = flaskShape;
        // Gel, mouvement réduit, plus de fiole : dans la fiole d'emblée
        if (still || !f.on) {
          if (!p.splashed) splash(p, true);
          addMelted(p);
          p.state = 'in';
          alpha = 0;
          break;
        }
        const rad = (L.size / 2) * p.drawScale;
        // Cercle où son centre se tient (toute la goutte dans le ballon) ; surface du liquide
        const inner = Math.max(f.r * flaskRuntime.wall - rad * 1.05, rad * 0.2);
        const sf = flaskRuntime.surface;
        const ox = p.x - f.x;
        const oy = p.y - f.y;
        const dist = Math.hypot(ox, oy);
        const keepInside = () => {
          const cx = p.x - f.x;
          const cy = p.y - f.y;
          const l = Math.hypot(cx, cy);
          if (l <= inner || l < 1e-3) return;
          p.x = f.x + (cx / l) * inner;
          p.y = f.y + (cy / l) * inner;
          // Contre la paroi : elle glisse le long (vitesse sortante retirée)
          const out = (p.vx * cx + p.vy * cy) / l;
          if (out > 0) {
            p.vx -= (out * cx) / l;
            p.vy -= (out * cy) / l;
          }
        };
        if (!p.splashed) {
          if (dist > inner * 1.02) {
            // Elle finit d'entrer (depuis le contact, le col) : vers le cercle intérieur, ressort rapide
            const k = 1 - Math.exp(-dt / Math.max(d.enterTime, 0.02));
            const gx = f.x + (ox / Math.max(dist, 1e-3)) * inner;
            const gy = f.y + (oy / Math.max(dist, 1e-3)) * inner;
            const nx = p.x + (gx - p.x) * k;
            const ny = p.y + (gy - p.y) * k;
            if (dt > 0) {
              p.vx = (nx - p.x) / dt;
              p.vy = (ny - p.y) / dt;
            }
            p.x = nx;
            p.y = ny;
          } else {
            // Elle tombe (pesanteur), glisse contre la paroi
            p.vy += Math.max(d.fallGravity, 0) * dt;
            p.vx *= Math.exp(-2.5 * dt);
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            keepInside();
          }
          // Sous la surface (centre un peu dessous) : ajoutée à la formule
          const above = (p.x - sf.x) * sf.dy - (p.y - sf.y) * sf.dx;
          if (above < -0.15 * rad) splash(p, false);
        } else {
          // Elle s'enfonce en ralentissant et se dissout : grossit, s'efface, volutes de sa couleur
          p.t += dt;
          const k = p.t / Math.max(d.meltTime, 0.05);
          const drag = 1 - Math.exp(-6 * dt);
          p.vx += (0 - p.vx) * drag;
          p.vy += (28 - p.vy) * drag;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          keepInside();
          p.melt = smooth(k);
          // Le liquide prend sa couleur une fois les volutes parties (elles se voient d'abord)
          if (k >= 0.4) addMelted(p);
          scale = 1 + Math.max(d.meltGrow, 0) * p.melt;
          alpha = 1 - smooth((k - 0.3) / 0.7);
          // Le libellé se noie d'abord : plus aucune écriture du DOM quand le liquide change de couleur (à 40 %),
          // sinon elles s'ajoutent à celles du fondu de `--bz-accent` (image sautée sur téléphone)
          domAlpha = 1 - smooth(k / 0.35);
          if (k >= 1) {
            addMelted(p);
            p.state = 'in';
            p.melt = 0;
            alpha = 0;
          }
        }
        break;
      }
      case 'out': {
        p.t += dt;
        const k = outTime > 0 ? clamp01(p.t / outTime) : 1;
        // Du col à sa place : l'arc du versement parcouru à rebours
        const point = arc(restX, restY, 1 - easeInOut(k));
        p.x = point.x;
        p.y = point.y;
        const grow = 1 - (1 - k) * (1 - k);
        scale = t.absorbScale + (1 - t.absorbScale) * grow;
        alpha = appear * smooth(k / 0.3);
        ground = smooth((k - 0.55) / 0.45);
        if (k >= 1) {
          p.state = 'slot';
          p.vx = p.vy = 0;
        }
        break;
      }
    }

    // Fiole : tenue (et au début du versement), elle fusionne avec la silhouette qu'elle touche ; étirée
    // vers elle en approchant, écrasée contre elle, attirée un peu ; en contact, lâchée : versée
    const absorbing = p.state === 'absorb' && (absorbTime <= 0 || p.t / absorbTime < 0.75);
    const entering = p.state === 'melt' && !p.splashed;
    const flaskTarget = flaskShape.on && (p.state === 'drag' || absorbing || entering) ? 1 : 0;
    if (still) p.flaskFuse = flaskTarget;
    else p.flaskFuse += (flaskTarget - p.flaskFuse) * (1 - Math.exp(-dt / (flaskTarget > p.flaskFuse ? 0.08 : 0.3)));
    p.touching = false;
    p.pullX = p.pullY = 0;
    // Tenue ou dissoute : là où elle recouvre la fiole, elle est dedans (part entrée : son centre)
    p.enter = flaskShape.on && (p.state === 'drag' || p.state === 'melt');
    if (p.enter) {
      const rad = (L.size / 2) * p.drawScale;
      flaskDistance(p.x, p.y, field);
      const share = smooth((0.5 * rad - field[0]) / Math.max(rad, 1));
      p.inside = p.state === 'melt' ? Math.max(p.inside, share) : share;
    } else {
      p.inside = 0;
    }
    if (p.flaskFuse > 0.001 && flaskShape.on) {
      const rad = (L.size / 2) * p.drawScale;
      flaskDistance(p.x, p.y, field);
      const gapF = field[0] - rad;
      const reachF = Math.max(d.flaskFuse, 1);
      const nx = -field[1];
      const ny = -field[2];
      let e = 0;
      if (field[0] >= 0) {
        if (gapF < reachF) e = gapF > 0 ? d.flaskStretch * (1 - gapF / reachF) ** 2 : -d.flaskSquash * Math.min(1, -gapF / rad);
        if (gapF > 0 && gapF < reachF && !still) {
          const pull = d.flaskPull * rad * (1 - gapF / reachF) ** 2 * p.flaskFuse;
          p.pullX = nx * pull;
          p.pullY = ny * pull;
        }
      } else {
        // Au-dessus de la fiole (devant elle) : l'écrasement s'efface en entrant
        e = -d.flaskSquash * smooth((field[0] + rad) / rad);
      }
      e *= p.flaskFuse;
      const le = Math.log(1 + Math.max(e, -0.6));
      const phi = 2 * Math.atan2(ny, nx);
      contactA[i] += Math.cos(phi) * le;
      contactB[i] += Math.sin(phi) * le;
      p.touching = p.state === 'drag' && gapF < reachF * 0.4;
    }
    if (p.state === 'drag') {
      const over = p.touching || overFlask(p.tx + p.grabX, p.ty + p.grabY) || overFlask(p.tx, p.ty);
      if (over !== p.dropOver) {
        p.dropOver = over;
        useCursor.getState().setDropOver(over);
      }
    }

    // Couleur reçue au contact : monte vite, s'efface lentement (elle garde un temps les traînées de l'autre)
    if (partnerW[i] > 0) {
      const target = partner[i];
      const k = still || p.mix < 0.02 ? 1 : 1 - Math.exp(-dt / 0.25);
      for (let c = 0; c < 3; c++) p.mixColor[c] += (target[c] / partnerW[i] - p.mixColor[c]) * k;
    }
    if (still) p.mix = touchMax[i];
    else p.mix += (touchMax[i] - p.mix) * (1 - Math.exp(-dt / Math.max(touchMax[i] > p.mix ? d.mixIn : d.mixOut, 0.01)));

    // Tenue, au-dessus de la fiole, survol, focus
    const holding = p.state === 'drag' ? 1 : 0;
    const visible = p.state !== 'in';
    const gripTarget = p.state === 'drag' || p.pressed ? d.press : 1;
    if (still) {
      // Gel, mouvement réduit : déplacements directs, ni gelée ni rebond (la fusion reste visible)
      if (!Number.isNaN(springX)) {
        p.x = springX;
        p.y = springY;
      }
      p.vx = p.vy = 0;
      p.grip = { x: reduced ? 1 : gripTarget, v: 0 };
      p.defA = { x: 0, v: 0 };
      p.defB = { x: 0, v: 0 };
      p.held = { x: holding, v: 0 };
      p.over = { x: p.dropOver ? 1 : 0, v: 0 };
      p.hover = { x: visible && (p.hovered || p.focusVisible) ? 1 : 0, v: 0 };
      p.fvx = p.fvy = 0;
    } else {
      stepSpring(p.held, holding, 260, 24, dt);
      stepSpring(p.over, p.dropOver ? 1 : 0, 300, 22, dt);
      stepSpring(p.hover, visible && (p.hovered || p.focusVisible) ? 1 : 0, 170, 21, dt);
      // Gelée : vitesse du pointeur quand on la tient, la sienne sinon (lissées), étirement visé
      if (p.state === 'drag' && dt > 0) {
        p.fvx += ((p.tx - p.ptx) / dt - p.fvx) * velocityMix;
        p.fvy += ((p.ty - p.pty) / dt - p.fvy) * velocityMix;
      }
      for (let s = 0; s < steps; s++) {
        if (!Number.isNaN(springX)) {
          p.vx += (follow.k * (springX - p.x) - follow.c * p.vx) * h;
          p.vy += (follow.k * (springY - p.y) - follow.c * p.vy) * h;
          p.x += p.vx * h;
          p.y += p.vy * h;
        }
        swiftStep(p.grip, gripTarget, press.k, press.c, h);
      }
      if (p.state !== 'drag' && dt > 0) {
        p.fvx += ((p.x - p.lastX) / dt - p.fvx) * velocityMix;
        p.fvy += ((p.y - p.lastY) / dt - p.fvy) * velocityMix;
      }
      const speed = Math.hypot(p.fvx, p.fvy);
      if (speed > 12) {
        p.dirX += (p.fvx / speed - p.dirX) * angleMix;
        p.dirY += (p.fvy / speed - p.dirY) * angleMix;
        const len = Math.hypot(p.dirX, p.dirY) || 1;
        p.dirX /= len;
        p.dirY /= len;
      }
      // Tenseur visé : mouvement (et aspiration vers le col) le long de sa direction, plus les contacts
      const moving = Math.log(1 + Math.min(speed / Math.max(d.jellySpeed, 1), Math.max(d.jellyMax, 0)) + suck);
      const phi = 2 * Math.atan2(p.dirY, p.dirX);
      const ta = contactA[i] + Math.cos(phi) * moving;
      const tb = contactB[i] + Math.sin(phi) * moving;
      for (let s = 0; s < steps; s++) {
        swiftStep(p.defA, ta, jelly.k, jelly.c, h);
        swiftStep(p.defB, tb, jelly.k, jelly.c, h);
      }
      // Borné : la goutte reste une goutte
      const mag = Math.hypot(p.defA.x, p.defB.x);
      if (mag > MAX_LOG_STRETCH) {
        p.defA.x *= MAX_LOG_STRETCH / mag;
        p.defB.x *= MAX_LOG_STRETCH / mag;
      }
    }
    // Étirement et axe (le dépassement du ressort passe de l'autre côté : écrasée le long du mouvement)
    const m = Math.hypot(p.defA.x, p.defB.x);
    p.stretch = Math.exp(m) - 1;
    p.angle = m > 1e-5 ? 0.5 * Math.atan2(p.defB.x, p.defA.x) : Math.atan2(p.dirY, p.dirX);
    p.ptx = p.tx;
    p.pty = p.ty;
    p.lastX = p.x;
    p.lastY = p.y;
    p.focus += ((p.focusVisible ? 1 : 0) - p.focus) * (1 - Math.exp(-18 * dt));

    const raise = reduced ? 0 : lift * p.hover.x;
    p.drawX = p.x + p.pullX;
    p.drawY = p.y - raise + p.pullY;
    p.drawScale = scale * p.grip.x * (1 + 0.06 * p.over.x) * (1 - Math.max(d.insideShrink, 0) * p.inside);
    p.alpha = alpha;
    p.ground = ground;

    // DOM : le bouton suit le verre ; le libellé prend une part de l'étirement ; dans la fiole, caché
    const el = p.el;
    if (!el) return;
    const half = L.size / 2;
    const sunk = p.state === 'melt' && domAlpha >= 0 && domAlpha <= 0.001;
    const hidden = p.state === 'in' || sunk || (appear <= 0.001 && p.state !== 'drag');
    if (!sunk) {
      writeStyle(el, 'transform', `translate3d(${(p.drawX - half).toFixed(2)}px, ${(p.drawY - half).toFixed(2)}px, 0) scale(${p.drawScale.toFixed(4)})`);
      writeStyle(el, 'opacity', (domAlpha >= 0 ? domAlpha : alpha).toFixed(3));
    }
    writeStyle(el, 'visibility', hidden ? 'hidden' : 'visible');
    if (el.dataset.state !== p.state) el.dataset.state = p.state;
    const labelStretch = Math.max(d.labelStretch, 0) * p.stretch;
    if (p.label && !sunk) {
      // Dans la fiole : vu au travers du verre et du liquide
      writeStyle(p.label, 'opacity', p.inside > 0.001 ? (1 - 0.45 * p.inside).toFixed(3) : '');
      const deg = (p.angle * 180) / Math.PI;
      writeStyle(
        p.label,
        'transform',
        labelStretch < 0.002
          ? ''
          : `rotate(${deg.toFixed(1)}deg) scale(${(1 + labelStretch).toFixed(4)}, ${(1 / (1 + labelStretch)).toFixed(4)}) rotate(${(-deg).toFixed(1)}deg)`,
      );
    }
  });
}

/** Branche les pastilles du DOM (`[data-bz-pill]` dans `container`) : glisser, clic, clavier, survol. */
export function attachPills(container: HTMLElement) {
  root = container;
  rootSize = rootFont = '';
  const r = pillRuntime;
  const cursor = useCursor.getState;
  const off: (() => void)[] = [];
  const listen = <K extends keyof HTMLElementEventMap>(target: HTMLElement, type: K, fn: (event: HTMLElementEventMap[K]) => void) => {
    target.addEventListener(type, fn);
    off.push(() => target.removeEventListener(type, fn));
  };
  const onWindowMove = (event: PointerEvent) => {
    r.pointer.x = event.clientX;
    r.pointer.y = event.clientY;
  };
  window.addEventListener('pointermove', onWindowMove, { passive: true });
  off.push(() => window.removeEventListener('pointermove', onWindowMove));

  for (const p of r.pills) {
    const el = container.querySelector<HTMLButtonElement>(`[data-bz-pill="${p.id}"]`);
    p.el = el;
    p.label = el?.querySelector<HTMLElement>('.bz-pill__label') ?? null;
    if (!el) continue;
    const endDrag = (drop: boolean, x: number, y: number) => {
      p.pointerId = -1;
      p.pressed = false;
      if (!p.moved) return;
      p.moved = false;
      p.dropOver = false;
      p.skipClick = true;
      cursor().setGrip(null);
      if (drop && (overFlask(x, y) || overFlask(p.tx, p.ty) || p.touching || p.inside > 0.2)) {
        // Déjà dans la fiole (ou à son contact) : elle s'y dissout ; sans WebGL, versée par le col
        if (flaskRuntime.visible && flaskShape.on) startMelt(p);
        else startAbsorb(p);
      } else {
        // Elle reste là où on l'a lâchée (le ressort finit le trajet, la gelée rebondit)
        p.state = 'slot';
        setHome(p, p.tx, p.ty);
      }
    };
    listen(el, 'pointerdown', (event) => {
      p.skipClick = false;
      if (event.button !== 0 || p.state !== 'slot') return;
      p.pointerId = event.pointerId;
      el.setPointerCapture(event.pointerId);
      p.downX = event.clientX;
      p.downY = event.clientY;
      p.grabX = event.clientX - p.x;
      p.grabY = event.clientY - p.y;
      p.moved = false;
      p.pressed = true;
    });
    listen(el, 'pointermove', (event) => {
      if (event.pointerId !== p.pointerId) return;
      if (!p.moved && Math.hypot(event.clientX - p.downX, event.clientY - p.downY) > SLOP) {
        p.moved = true;
        p.pressed = false;
        p.state = 'drag';
        p.tx = p.ptx = p.x;
        p.ty = p.pty = p.y;
        cursor().setGrip('ingredient');
      }
      if (!p.moved) return;
      p.tx = event.clientX - p.grabX;
      p.ty = event.clientY - p.grabY;
      p.dropOver = overFlask(event.clientX, event.clientY) || overFlask(p.tx, p.ty);
      cursor().setDropOver(p.dropOver);
    });
    listen(el, 'pointerup', (event) => {
      if (event.pointerId === p.pointerId) endDrag(true, event.clientX, event.clientY);
    });
    listen(el, 'pointercancel', (event) => {
      if (event.pointerId === p.pointerId) endDrag(false, 0, 0);
    });
    listen(el, 'lostpointercapture', (event) => {
      if (event.pointerId === p.pointerId) endDrag(false, 0, 0);
    });
    listen(el, 'click', () => {
      if (p.skipClick) {
        p.skipClick = false;
        return;
      }
      if (p.state === 'slot') startAbsorb(p);
    });
    listen(el, 'pointerenter', (event) => {
      if (event.pointerType === 'mouse') p.hovered = true;
    });
    listen(el, 'pointerleave', () => {
      p.hovered = false;
      if (p.pointerId < 0) p.pressed = false;
    });
    listen(el, 'keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') p.pressed = true;
    });
    listen(el, 'keyup', () => {
      p.pressed = false;
    });
    listen(el, 'focus', () => {
      p.focusVisible = el.matches(':focus-visible');
    });
    listen(el, 'blur', () => {
      p.focusVisible = false;
      p.pressed = false;
    });
  }

  return () => {
    for (const fn of off) fn();
    for (const p of r.pills) {
      if (p.pointerId >= 0) cursor().setGrip(null);
      if (p.state === 'drag') {
        p.state = 'slot';
        setHome(p, p.x, p.y);
      }
      p.el = null;
      p.label = null;
      p.pointerId = -1;
      p.moved = false;
      p.hovered = p.pressed = p.focusVisible = p.dropOver = false;
    }
    root = null;
  };
}
