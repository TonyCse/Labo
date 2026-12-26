import { useCursor } from '@/store/useCursor';
import { flaskRuntime } from './flaskRuntime';
import { flaskArriving } from './motion';

// Pointeur sur la fiole (sans three) : lu sur `window` (le DOM passe par-dessus le canvas), testé
// contre la silhouette de repos (ballon + capsule du col jusqu'à la lèvre), avec hystérésis : la fiole
// qui penche ne sort pas d'elle-même de sous le pointeur. Souris : contact au survol ; toucher : tant
// que le doigt est posé. Clic (appui bref sans glisser) : `onPress`. Déclare la cible du curseur.

/** Éléments du DOM qui gardent le pointeur pour eux. */
const INTERACTIVE = 'a[href], button, input, select, textarea, label, [data-ui], [data-bz-ui]';
const CLICK_SLOP = 8;
const CLICK_TIME = 500;

export const flaskPointer = {
  x: -1e5,
  y: -1e5,
  /** Le pointeur est au-dessus d'un élément du DOM interactif. */
  blocked: false,
  touch: false,
  /** Appui en cours commencé sur la fiole. */
  press: null as { x: number; y: number; t: number; id: number } | null,
  inside: false,
  /** Contact (survol, doigt posé) et position horizontale sur la fiole (-1 → 1). */
  contact: false,
  u: 0,
};

/** Point (px) sur la silhouette de repos de la fiole (`grow` : marge, 0 à 1). */
export function hitFlask(x: number, y: number, grow: number) {
  const { restX, restY, radius: r, lipX, lipY, visible } = flaskRuntime;
  // Pas encore posée (elle tombe à l'arrivée) : ni survol ni clic
  if (!visible || r <= 0 || flaskArriving()) return false;
  if (Math.hypot(x - restX, y - restY) < r * (1 + 0.1 * grow)) return true;
  const ax = lipX - restX;
  const ay = lipY - restY;
  const length2 = ax * ax + ay * ay;
  if (length2 < 1) return false;
  const k = Math.min(1, Math.max(0, ((x - restX) * ax + (y - restY) * ay) / length2));
  return Math.hypot(x - restX - ax * k, y - restY - ay * k) < r * (0.3 + 0.15 * grow);
}

/** Met à jour le contact (au mouvement du pointeur et à chaque image : la mise en page peut changer). */
export function updateFlaskContact() {
  const p = flaskPointer;
  p.inside = !p.blocked && hitFlask(p.x, p.y, p.inside ? 1 : 0);
  p.contact = p.inside && (!p.touch || p.press !== null);
  p.u = flaskRuntime.radius > 0 ? Math.min(1, Math.max(-1, (p.x - flaskRuntime.restX) / flaskRuntime.radius)) : 0;
  const target = useCursor.getState().target;
  if (p.inside && target !== 'flask') useCursor.getState().setTarget('flask');
  else if (!p.inside && target === 'flask') useCursor.getState().setTarget(null);
}

/** Branche les écouteurs ; `onPress` au clic (ou tap) sur la fiole. */
export function attachFlaskPointer(onPress: () => void) {
  const p = flaskPointer;
  const read = (event: PointerEvent) => {
    p.x = event.clientX;
    p.y = event.clientY;
    p.touch = event.pointerType !== 'mouse';
    p.blocked = event.target instanceof Element && event.target.closest(INTERACTIVE) !== null;
  };
  const onMove = (event: PointerEvent) => {
    read(event);
    updateFlaskContact();
  };
  const onDown = (event: PointerEvent) => {
    read(event);
    updateFlaskContact();
    if (event.button === 0 && p.inside) p.press = { x: p.x, y: p.y, t: event.timeStamp, id: event.pointerId };
    updateFlaskContact();
  };
  const onUp = (event: PointerEvent) => {
    read(event);
    const press = p.press;
    p.press = null;
    updateFlaskContact();
    if (!press || press.id !== event.pointerId) return;
    const still = Math.hypot(p.x - press.x, p.y - press.y) < CLICK_SLOP && event.timeStamp - press.t < CLICK_TIME;
    if (still && hitFlask(p.x, p.y, 1)) onPress();
  };
  const onCancel = () => {
    p.press = null;
    updateFlaskContact();
  };
  const onLeave = () => {
    p.x = p.y = -1e5;
    p.press = null;
    updateFlaskContact();
  };
  const html = document.documentElement;
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  window.addEventListener('pointercancel', onCancel, { passive: true });
  window.addEventListener('blur', onLeave);
  html.addEventListener('pointerleave', onLeave);
  return () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('blur', onLeave);
    html.removeEventListener('pointerleave', onLeave);
    onLeave();
  };
}
