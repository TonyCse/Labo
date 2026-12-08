import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { seededRandom } from '@/lib/math';

// Variante « ballon » : état partagé entre la scène 3D (canvas) et la scène DOM, sans three.
// Le canvas écrit les positions écran à chaque frame (`balloonRuntime`) et annonce l'explosion
// (`useBalloon`, rare) ; le DOM y pose les éclaboussures, la note manuscrite et « Merci ! ».

export { balloonColor } from './balloonColor';

export const balloonRuntime = {
  /** Ballon à l'écran (px CSS) : centre, rayon ; `visible` tant qu'il n'a pas éclaté. */
  anchor: { x: 0, y: 0, r: 0, visible: false },
  /** Pointe de la punaise à l'écran (px CSS). */
  pin: { x: 0, y: 0 },
  /** Ficelle à l'écran (px CSS), pour la saisir à la souris : points projetés. */
  string: new Float32Array(64),
  stringCount: 0,
  /** Étiquette « Merci ! » au bout de la ficelle du petit ballon (succès d'envoi). */
  tag: { x: 0, y: 0, angle: 0, visible: false },
};

export interface PopInfo {
  /** Centre (px CSS) et rayon (px) du ballon au moment de l'explosion. */
  x: number;
  y: number;
  r: number;
  /** Sans animation (saut direct, mouvement réduit) : la tache est posée d'emblée. */
  instant: boolean;
}

interface BalloonState {
  popped: boolean;
  pop: PopInfo | null;
  /** Incrémenté à chaque explosion (rejoue l'éclaboussure). */
  popId: number;
}

export const useBalloon = create<BalloonState>()(
  subscribeWithSelector((): BalloonState => ({ popped: false, pop: null, popId: 0 })),
);

export function announcePop(pop: PopInfo) {
  useBalloon.setState((s) => ({ popped: true, pop, popId: s.popId + 1 }));
}

export function resetBalloonState() {
  if (useBalloon.getState().popped) useBalloon.setState({ popped: false, pop: null });
  balloonRuntime.anchor.visible = false;
  balloonRuntime.tag.visible = false;
  balloonRuntime.stringCount = 0;
}

/** Nombre de branches de l'étoile (gouttes 3D et tache 2D). */
export const SPLASH_RAYS = 18;

/** Une branche de l'éclaboussure : direction, distance (en rayons) et taille de la goutte. */
export interface SplashRay {
  angle: number;
  distance: number;
  size: number;
  /** Goutte en larme (tête loin du centre) ou simple point. */
  tear: boolean;
}

/**
 * Étoile de l'éclaboussure, tirée d'une graine : partagée par les gouttes 3D (qui partent dans
 * ces directions) et la tache 2D (qui se pose au bout), pour que l'une prolonge l'autre.
 */
export function splashRays(count: number, seed = 7): SplashRay[] {
  const random = seededRandom(seed);
  const rays: SplashRay[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 + (random() - 0.5) * (Math.PI / count) * 1.2;
    const tear = random() < 0.62;
    rays.push({
      angle,
      distance: tear ? 1.15 + random() * 0.95 : 0.9 + random() * 1.5,
      size: tear ? 0.11 + random() * 0.12 : 0.03 + random() * 0.05,
      tear,
    });
  }
  return rays;
}
