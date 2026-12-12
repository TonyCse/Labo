import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';

// Défilement doux (Lenis) cadencé par le ticker GSAP, qui alimente ScrollTrigger.
// Les valeurs qui changent à chaque frame vivent dans `scrollRuntime` (lu dans useFrame),
// jamais dans un état React.

export const scrollRuntime = {
  /** Vitesse de défilement lissée par Lenis (px par frame, signée). */
  velocity: 0,
  /**
   * Progression du manifeste en « mots » : 0 quand la section touche le haut de l'écran,
   * i quand le mot i commence sa traversée. Négative avant la section.
   */
  manifesto: -1,
  /**
   * Arrivée de la recette en écrans : 0 quand son haut touche le bas de l'écran, 1 quand il
   * atteint le haut. Négative avant.
   */
  recipe: -1,
  /**
   * Progression du tunnel en écrans : 0 quand son haut touche le bas de l'écran, 1 quand il
   * atteint le haut (début de la traversée épinglée). Négative avant.
   */
  tunnel: -1,
  /**
   * Arrivée dans le nouvel univers, en écrans : 0 quand son haut touche le bas de l'écran,
   * 1 quand il atteint le haut. Négative avant.
   */
  universe: -1,
  /** Arrivée de la scène des cartes (après le ballon), en écrans (même convention). */
  cards: -1,
  /** Arrivée du contact, en écrans (même convention). */
  contact: -1,
};

let lenis: Lenis | null = null;
let registered = false;

export function registerScrollPlugins() {
  if (registered) return;
  gsap.registerPlugin(ScrollTrigger);
  registered = true;
}

export function getLenis() {
  return lenis;
}

/** Accélération douce (pic de vitesse modéré) : la plongée dans le tunnel laisse voir la peinture s'ouvrir. */
export const easeInOutSine = (t: number) => 0.5 - 0.5 * Math.cos(Math.PI * t);

/** Événement molette ou toucher normalisé par Lenis. */
export type VirtualScrollData = { deltaX: number; deltaY: number; event: WheelEvent | TouchEvent };

/**
 * Filtre posé par le défilement cranté : appelé avant que Lenis ne traite un geste. Renvoyer
 * `false` l'écarte (Lenis ne fait rien, pas même `preventDefault`).
 */
let virtualScrollFilter: ((data: VirtualScrollData) => boolean) | null = null;

export function setVirtualScrollFilter(filter: ((data: VirtualScrollData) => boolean) | null) {
  virtualScrollFilter = filter;
}

/**
 * Démarre Lenis ; renvoie la fonction de nettoyage. Lenis respecte prefers-reduced-motion.
 * `anchors` : Lenis gère les liens d'ancre (défilement libre, `?free`) ; sinon le cran s'en charge.
 */
export function initSmoothScroll({ anchors = true }: { anchors?: boolean } = {}): () => void {
  registerScrollPlugins();
  const instance = new Lenis({
    lerp: 0.1,
    anchors,
    stopInertiaOnNavigate: true,
    virtualScroll: (data) => virtualScrollFilter?.(data as VirtualScrollData) ?? true,
  });
  lenis = instance;
  if (process.env.NODE_ENV !== 'production') (window as Window & { __lenis?: Lenis }).__lenis = instance;
  const onScroll = () => {
    scrollRuntime.velocity = instance.velocity;
    ScrollTrigger.update();
  };
  instance.on('scroll', onScroll);
  const tick = (time: number) => {
    instance.raf(time * 1000);
    // Lenis ne signale pas l'arrêt : la vitesse retombe d'elle-même
    if (!instance.isScrolling) scrollRuntime.velocity *= 0.85;
  };
  gsap.ticker.add(tick);
  gsap.ticker.lagSmoothing(0);
  return () => {
    gsap.ticker.remove(tick);
    instance.destroy();
    lenis = null;
    scrollRuntime.velocity = 0;
  };
}
