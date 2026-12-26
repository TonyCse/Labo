/**
 * Calculs longs découpés en tranches (générateurs) et joués sur le temps libre entre deux images
 * (`requestIdleCallback`) : la préparation de l'éclatement ne fait jamais sauter d'image. Sans three.
 */

/** Calcul découpé : chaque `yield` est un point d'arrêt possible. */
export type Steps<T> = Generator<void, T, void>;

/** Joue un calcul découpé d'un trait. */
export function drain<T>(steps: Steps<T>): T {
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/** Calcul découpé en cours : `step` avance d'une tranche, `finish` termine d'un trait. */
export class Job<T> {
  done = false;
  result: T | undefined;
  private readonly steps: Steps<T>;

  constructor(steps: Steps<T>) {
    this.steps = steps;
  }

  step() {
    if (this.done) return;
    const next = this.steps.next();
    if (next.done) {
      this.done = true;
      this.result = next.value;
    }
  }

  finish(): T {
    while (!this.done) this.step();
    return this.result as T;
  }
}

/** Marge gardée sur le temps libre annoncé (ms) ; temps donné sans `requestIdleCallback` (Safari). */
const MARGIN = 1;
const FALLBACK = 3;

type Idle = { timeRemaining(): number; didTimeout: boolean };

/**
 * Joue `work` (une tranche par appel, `true` tant qu'il en reste) sur le temps libre du fil
 * principal : une tranche ne part que si le temps qui reste couvre son coût (le plus long des
 * derniers, mesuré : un téléphone lent attend des creux plus longs). Un coût exceptionnel s'oublie peu
 * à peu (sinon aucun creux ne le couvrirait plus et tout s'arrêterait), et au moins une tranche part
 * chaque seconde quoi qu'il arrive. Rend l'annulation.
 */
export function runIdle(work: () => boolean): () => void {
  let handle = 0;
  let stopped = false;
  const hasIdle = typeof window.requestIdleCallback === 'function';
  let cost = 1;
  let last = performance.now();
  const unit = () => {
    const start = performance.now();
    const more = work();
    last = performance.now();
    cost = Math.max(cost * 0.95, last - start);
    return more;
  };
  const tick = (deadline: Idle) => {
    if (stopped) return;
    let more = true;
    if (deadline.didTimeout || performance.now() - last > 1000) more = unit();
    else if (deadline.timeRemaining() <= cost + MARGIN) cost *= 0.9;
    while (more && deadline.timeRemaining() > cost + MARGIN) more = unit();
    if (more) schedule();
    else handle = 0;
  };
  const schedule = () => {
    if (hasIdle) {
      handle = window.requestIdleCallback(tick, { timeout: 1000 });
    } else {
      handle = window.setTimeout(() => {
        const end = performance.now() + FALLBACK + MARGIN;
        tick({ timeRemaining: () => end - performance.now(), didTimeout: false });
      }, 16);
    }
  };
  schedule();
  return () => {
    stopped = true;
    if (!handle) return;
    if (hasIdle) window.cancelIdleCallback(handle);
    else window.clearTimeout(handle);
  };
}
