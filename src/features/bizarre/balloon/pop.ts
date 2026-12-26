import type { BizarreTuning } from '../config';

// Éclatement du ballon (sans three) : une fois le ballon gonflé au maximum (fin de `inflateSpan`), une
// aiguille tombe d'en haut sur son pôle, enfonce le latex puis le perce ; la déchirure court du pôle vers le
// nœud au ralenti (comme filmé à grande vitesse), les lambeaux s'envolent en s'enroulant, puis le temps
// reprend : aiguille, nœud et ficelle tombent hors du cadre. Joué en temps réel une fois armé (`t`), à
// rebours plus vite quand on remonte (`rewind`) : tout le rendu est fonction de `t` (réversible). Gel,
// mouvement réduit ou premier pas : état final d'emblée (armé : plus de ballon). Appelé par le pas du
// défilement (`stepScroll`).

type Balloon = BizarreTuning['balloon'];

export const popRuntime = {
  /** Temps réel depuis l'armement (s) : 0 ballon entier, `popDuration` tout est parti. */
  t: 0,
  /** Ballon gonflé au maximum : l'aiguille tombe. */
  armed: false,
  /** Développement (captures) : temps imposé (s), négatif : libre. */
  hold: -1,
};

/** Temps de la scène (τ) au perçage : attente, chute de l'aiguille, latex enfoncé. */
export function punctureTime(b: Balloon) {
  return Math.max(b.popDelay, 0) + Math.max(b.needleFall, 0.05) + Math.max(b.dimple, 0.01);
}

/**
 * Temps de la scène (τ) au temps réel `t` : égal jusqu'au perçage, puis ralenti (`slow` pendant `slowHold`
 * s) et retour progressif à la vitesse normale (`slowRamp` s) ; continu et croissant.
 */
export function popTime(t: number, b: Balloon) {
  const tp = punctureTime(b);
  if (t <= tp) return t;
  const slow = Math.min(Math.max(b.slow, 0.02), 1);
  const hold = Math.max(b.slowHold, 0);
  const ramp = Math.max(b.slowRamp, 0.01);
  const u = t - tp;
  if (u <= hold) return tp + slow * u;
  const v = Math.min(u - hold, ramp);
  let tau = tp + slow * hold + slow * v + ((1 - slow) * v * v) / (2 * ramp);
  if (u > hold + ramp) tau += u - hold - ramp;
  return tau;
}

/** Durée réelle de l'éclatement (s) : au-delà, tout est sorti du cadre. */
export function popDuration(b: Balloon) {
  return Math.max(b.popDuration, punctureTime(b) + 0.5);
}

/**
 * Pas de l'éclatement. `armed` : ballon gonflé au maximum ; `instant` : gel, mouvement réduit ou premier pas
 * (position restaurée au rechargement : déjà éclaté ou pas).
 */
export function stepPop(dt: number, armed: boolean, instant: boolean, b: Balloon) {
  const r = popRuntime;
  const duration = popDuration(b);
  r.armed = armed;
  if (instant) r.t = armed ? duration : 0;
  else if (armed) r.t = Math.min(duration, r.t + dt);
  else r.t = Math.max(0, r.t - dt * Math.max(b.popRewind, 0.1));
  if (r.hold >= 0) r.t = r.hold;
}

if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
  (window as unknown as { __bizarrePop: typeof popRuntime }).__bizarrePop = popRuntime;
}
