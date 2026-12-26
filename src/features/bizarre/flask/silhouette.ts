import { flaskRuntime } from './flaskRuntime';
import { flaskMotion } from './motion';

// Silhouette vivante de la fiole à l'écran (sans three, px CSS) : ballon (cercle), col (capsule du centre
// du ballon jusque sous la lèvre), lèvre roulée (capsule en travers du col), unis par des minimums lisses.
// Elle suit la fiole qui flotte, penche (pivot) et gonfle. Lue par les gouttes de la formule (contact,
// fusion tant qu'on en tient une) ; la même distance est calculée par dropletShader.

export const flaskShape = {
  on: false,
  /** Ballon : centre, rayon. */
  x: 0,
  y: 0,
  r: 0,
  /** Col : segment, rayon. */
  neckAx: 0,
  neckAy: 0,
  neckBx: 0,
  neckBy: 0,
  neckR: 0,
  /** Lèvre : segment en travers, rayon. */
  lipAx: 0,
  lipAy: 0,
  lipBx: 0,
  lipBy: 0,
  lipR: 0,
  /** Congé du col sur le ballon (px). */
  join: 0,
};

/** Recalcule la silhouette (parts du rayon du ballon : col, demi-largeur et hauteur de la lèvre). */
export function updateFlaskShape(neck: number, lip: number, lipDepth: number) {
  const f = flaskRuntime;
  const s = flaskShape;
  s.on = f.visible && f.radius > 0;
  if (!s.on) return s;
  const swell = 1 + flaskMotion.swell;
  const r = f.radius * swell;
  // Lèvre de repos tournée de l'inclinaison ajoutée (dans le plan de l'écran, sens horaire)
  const a = (flaskMotion.angle * Math.PI) / 180;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const ox = (f.lipX - f.restX) * swell;
  const oy = (f.lipY - f.restY) * swell;
  const lx = f.x + ox * c - oy * sn;
  const ly = f.y + ox * sn + oy * c;
  const len = Math.hypot(lx - f.x, ly - f.y) || 1;
  const ux = (lx - f.x) / len;
  const uy = (ly - f.y) / len;
  s.x = f.x;
  s.y = f.y;
  s.r = r;
  s.neckR = neck * r;
  s.neckAx = f.x;
  s.neckAy = f.y;
  // Le col s'arrête sous le haut de la lèvre (sa calotte ne dépasse pas)
  s.neckBx = lx - ux * Math.max(s.neckR - lipDepth * r, 0);
  s.neckBy = ly - uy * Math.max(s.neckR - lipDepth * r, 0);
  s.lipR = lipDepth * r;
  const half = Math.max(lip - lipDepth, 0) * r;
  s.lipAx = lx + uy * half;
  s.lipAy = ly - ux * half;
  s.lipBx = lx - uy * half;
  s.lipBy = ly + ux * half;
  s.join = 0.15 * r;
  return s;
}

function segment(px: number, py: number, ax: number, ay: number, bx: number, by: number, radius: number, out: number[]) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay) / Math.max(bax * bax + bay * bay, 1e-4)));
  const qx = pax - bax * h;
  const qy = pay - bay * h;
  const l = Math.hypot(qx, qy);
  out[0] = l - radius;
  out[1] = l > 1e-4 ? qx / l : 0;
  out[2] = l > 1e-4 ? qy / l : -1;
}

/** Minimum lisse (k px) avec son gradient, dans `a`. */
function smin(a: number[], b: number[], k: number) {
  const h = Math.max(k - Math.abs(a[0] - b[0]), 0) / Math.max(k, 1e-3);
  const w = a[0] < b[0] ? 0.5 * h : 1 - 0.5 * h;
  a[0] = Math.min(a[0], b[0]) - h * h * k * 0.25;
  a[1] += (b[1] - a[1]) * w;
  a[2] += (b[2] - a[2]) * w;
}

const ball = [0, 0, 0];
const part = [0, 0, 0];

/** Distance signée (px) du point à la silhouette et direction sortante (unitaire), dans `out`. */
export function flaskDistance(px: number, py: number, out: number[]) {
  const s = flaskShape;
  const dx = px - s.x;
  const dy = py - s.y;
  const l = Math.hypot(dx, dy);
  ball[0] = l - s.r;
  ball[1] = l > 1e-4 ? dx / l : 0;
  ball[2] = l > 1e-4 ? dy / l : -1;
  segment(px, py, s.neckAx, s.neckAy, s.neckBx, s.neckBy, s.neckR, part);
  smin(ball, part, s.join);
  segment(px, py, s.lipAx, s.lipAy, s.lipBx, s.lipBy, s.lipR, part);
  smin(ball, part, s.join * 0.4);
  const g = Math.hypot(ball[1], ball[2]) || 1;
  out[0] = ball[0];
  out[1] = ball[1] / g;
  out[2] = ball[2] / g;
  return out;
}
