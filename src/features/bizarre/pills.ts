import { useCursor } from '@/store/useCursor';
import { INGREDIENTS, type IngredientId } from './config';
import { writeStyle } from './domWrite';
import { flaskRuntime } from './flask/flaskRuntime';
import { kickFlask } from './flask/motion';
import { hitFlask } from './flask/pointer';
import { pillLayout, type HeroLayout } from './layout';
import { addIngredient, clearRecipe, useBizarre } from './store';
import { useBizarreTuning } from './tuning';

// Formule (sans three) : pastilles DOM (vrais boutons : glisser, clic, clavier) dont le canvas dessine le
// verre (canvas/GlassPills), calé sur l'état écrit ici à chaque image (`stepPills`, appelé par le pas
// du défilement : DOM et canvas en phase).
// Une pastille est à sa place (elle flotte), tenue (elle suit le pointeur), de retour (ressort), versée
// (arc jusqu'au col, elle rapetisse et s'efface ; à l'arrivée le liquide prend le mélange, secousse et
// gerbe), dans la fiole (cachée, sa place reste vide) ou en sortie (du col à sa place : la fiole vidée).
// Clic ou touche sans glisser : versée d'elle-même. Clic sur la fiole qui en contient : vidée
// (`emptyFlask`), toutes ressortent.

type PillState = 'slot' | 'drag' | 'return' | 'absorb' | 'in' | 'out';

interface Spring {
  x: number;
  v: number;
}

export interface Pill {
  id: IngredientId;
  el: HTMLButtonElement | null;
  state: PillState;
  /** Centre (px), vitesse du retour, cible du glisser. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  /** Versement et sortie : départ (px), temps écoulé (s). */
  fromX: number;
  fromY: number;
  t: number;
  /** Dessin (lu par le canvas) : centre soulevé, rayon × échelle, écrasement, opacité du verre. */
  drawX: number;
  drawY: number;
  drawScale: number;
  squashX: number;
  squashY: number;
  alpha: number;
  /** Ombre de couleur posée dessous (0 → 1 : elle s'efface quand la pastille vole vers le col). */
  ground: number;
  /** Tenue (0 → 1), au-dessus de la fiole, survol, appui, focus clavier (ressorts et fondus). */
  held: Spring;
  over: Spring;
  hover: Spring;
  press: Spring;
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
    state: 'slot',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    fromX: 0,
    fromY: 0,
    t: 0,
    drawX: 0,
    drawY: 0,
    drawScale: 1,
    squashX: 1,
    squashY: 1,
    alpha: 0,
    ground: 1,
    held: { x: 0, v: 0 },
    over: { x: 0, v: 0 },
    hover: { x: 0, v: 0 },
    press: { x: 0, v: 0 },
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
  /** Pointeur (px) : lumière du verre au survol. */
  pointer: { x: -1e4, y: -1e4 },
  /** Ballon de la mise en page (sans WebGL : cible du lâcher). */
  ball: { x: 0, y: 0, radius: 0 },
  time: 0,
};

/** Seuil du glisser (px) : en deçà, l'appui reste un clic. */
const SLOP = 6;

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

function stepSpring(spring: Spring, target: number, stiffness: number, damping: number, dt: number) {
  spring.v += (stiffness * (target - spring.x) - damping * spring.v) * dt;
  spring.x += spring.v * dt;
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

function easeOutBack(t: number) {
  const c = 1.4;
  const x = clamp01(t) - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

/** Focus d'une pastille qui part dans la fiole : passe à la suivante encore à sa place, sinon à la fiole. */
function handFocus(p: Pill) {
  if (!p.el || document.activeElement !== p.el) return;
  const { pills } = pillRuntime;
  const from = pills.indexOf(p);
  const next = pills
    .map((_, k) => pills[(from + 1 + k) % pills.length])
    .find((other) => other !== p && other.el && (other.state === 'slot' || other.state === 'return'));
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
    if (!p || p.state !== 'in') continue;
    p.state = 'out';
    p.t = reducedMotion ? 0 : -0.09 * order++;
  }
  clearRecipe();
  if (!freeze && !reducedMotion) kickFlask();
  return true;
}

/**
 * Fin de la page avec une formule vide : toutes les pastilles encore à leur place sont versées, une à
 * une (`instant` : d'un coup, la fiole a déjà éclaté ; mouvement réduit aussi).
 */
export function autoPour(instant: boolean) {
  const { reducedMotion } = useBizarre.getState();
  const waiting = pillRuntime.pills.filter((p) => p.state === 'slot' || p.state === 'return');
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
 * Pas des pastilles (px d'écran) : place selon la mise en page, apparition (`share`, défilement), départ
 * de celles restées dehors à la fin (`leave`), états, dessin. Écrit le DOM (seulement ce qui change) ; le
 * canvas lit `pillRuntime`.
 */
export function stepPills(dt: number, share: number, layout: HeroLayout, width: number, height: number, leave = 0) {
  const r = pillRuntime;
  const state = useBizarre.getState();
  const t = useBizarreTuning.getState().recipe;
  const button = useBizarreTuning.getState().button;
  const still = state.freeze || state.reducedMotion;
  const reduced = state.reducedMotion;
  const n = r.pills.length;
  const L = pillLayout(layout, width, height, n, t);
  r.size = L.size;
  r.font = L.font;
  r.share = share;
  r.ball = layout.flask;
  if (!still) r.time += dt;
  const recipe = state.recipe;

  if (root) {
    const size = `${L.size.toFixed(2)}px`;
    const font = `${L.font.toFixed(2)}px`;
    if (size !== rootSize) root.style.setProperty('--bz-pill-size', (rootSize = size));
    if (font !== rootFont) root.style.setProperty('--bz-pill-font', (rootFont = font));
  }

  const stagger = Math.min(t.stagger, 0.9 / Math.max(n - 1, 1));
  const absorbTime = reduced ? 0 : Math.max(t.absorb, 0.05);
  const outTime = absorbTime * 0.85;
  r.pills.forEach((p, i) => {
    // Une pastille versée ailleurs (état rechargé, autre onglet du store) : dans la fiole
    if (recipe.includes(p.id) && (p.state === 'slot' || p.state === 'return')) p.state = 'in';
    if (!recipe.includes(p.id) && p.state === 'in') p.state = 'slot';
    const period = Math.max(t.floatPeriod, 0.5) * (1 + 0.14 * ((i % 3) - 1));

    const slot = L.slots[i];
    // À la fin, celles restées dehors s'effacent comme elles sont venues (la dernière parue d'abord)
    const away = p.state === 'slot' || p.state === 'return' ? smooth((leave - (n - 1 - i) * stagger) / (1 - (n - 1) * stagger)) : 0;
    const appear = smooth((share - i * stagger) / (1 - (n - 1) * stagger)) * (1 - away);
    const phase = (r.time / period) * Math.PI * 2 + i * 1.7;
    const restX = slot.x + (still ? 0 : Math.cos(phase * 0.7) * t.float * 0.6);
    const restY = slot.y + (still ? 0 : Math.sin(phase) * t.float) + (1 - appear) * t.rise;
    if (!p.placed) {
      p.x = restX;
      p.y = restY;
      p.placed = true;
    }

    // Apparition : elle grossit avec un léger rebond (lié au défilement, réversible)
    let scale = reduced ? 1 : t.pop + (1 - t.pop) * easeOutBack(appear);
    let alpha = appear;
    let ground = 1;
    switch (p.state) {
      case 'slot':
      case 'in':
        p.x = restX;
        p.y = restY;
        if (p.state === 'in') alpha = 0;
        break;
      case 'drag': {
        const follow = 1 - Math.exp(-35 * dt);
        p.x += (p.tx - p.x) * follow;
        p.y += (p.ty - p.y) * follow;
        alpha = Math.max(appear, 0.6);
        break;
      }
      case 'return':
        p.vx += (t.returnStiffness * (restX - p.x) - t.returnDamping * p.vx) * dt;
        p.vy += (t.returnStiffness * (restY - p.y) - t.returnDamping * p.vy) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (reduced || (Math.hypot(restX - p.x, restY - p.y) < 0.5 && Math.hypot(p.vx, p.vy) < 6)) p.state = 'slot';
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
        if (k >= 1) {
          handFocus(p);
          p.state = 'in';
          alpha = 0;
          addIngredient(p.id);
          if (!still) kickFlask();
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
        if (k >= 1) p.state = 'slot';
        break;
      }
    }

    // Tenue, au-dessus de la fiole, survol, appui, focus
    const holding = p.state === 'drag' ? 1 : 0;
    const visible = p.state !== 'in';
    if (reduced) {
      p.held = { x: holding, v: 0 };
      p.over = { x: p.dropOver ? 1 : 0, v: 0 };
      p.hover = { x: p.hovered || p.focusVisible ? 1 : 0, v: 0 };
      p.press = { x: 0, v: 0 };
    } else {
      stepSpring(p.held, holding, 260, 24, dt);
      stepSpring(p.over, p.dropOver ? 1 : 0, 300, 22, dt);
      stepSpring(p.hover, visible && (p.hovered || p.focusVisible) ? 1 : 0, 170, 21, dt);
      stepSpring(p.press, p.pressed ? 1 : 0, 520, 15, dt);
    }
    p.focus += ((p.focusVisible ? 1 : 0) - p.focus) * (1 - Math.exp(-18 * dt));
    const lift = reduced ? 0 : button.lift * p.hover.x;
    const grab = 1 + (t.grab - 1) * p.held.x + 0.06 * p.over.x;
    p.drawX = p.x;
    p.drawY = p.y - lift;
    p.drawScale = scale * grab;
    p.squashX = 1 + button.squashX * p.press.x;
    p.squashY = 1 - button.squashY * p.press.x;
    p.alpha = alpha;
    p.ground = ground;

    // DOM : le bouton suit le verre ; dans la fiole, caché (sa place reste vide)
    const el = p.el;
    if (!el) return;
    const half = L.size / 2;
    const sx = p.drawScale * p.squashX;
    const sy = p.drawScale * p.squashY;
    const hidden = p.state === 'in' || (appear <= 0.001 && p.state !== 'drag');
    writeStyle(el, 'transform', `translate3d(${(p.drawX - half).toFixed(2)}px, ${(p.drawY - half).toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`);
    writeStyle(el, 'opacity', alpha.toFixed(3));
    writeStyle(el, 'visibility', hidden ? 'hidden' : 'visible');
    if (el.dataset.state !== p.state) el.dataset.state = p.state;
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
    if (!el) continue;
    const endDrag = (drop: boolean, x: number, y: number) => {
      p.pointerId = -1;
      p.pressed = false;
      if (!p.moved) return;
      p.moved = false;
      p.dropOver = false;
      p.skipClick = true;
      cursor().setGrip(null);
      if (drop && (overFlask(x, y) || overFlask(p.x, p.y))) startAbsorb(p);
      else {
        p.state = 'return';
        p.vx = p.vy = 0;
      }
    };
    listen(el, 'pointerdown', (event) => {
      p.skipClick = false;
      if (event.button !== 0 || !(p.state === 'slot' || p.state === 'return')) return;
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
      if (p.state === 'slot' || p.state === 'return') startAbsorb(p);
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
      p.el = null;
      p.pointerId = -1;
      p.moved = false;
      p.hovered = p.pressed = p.focusVisible = p.dropOver = false;
      if (p.state === 'drag') p.state = 'return';
    }
    root = null;
  };
}
