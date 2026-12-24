import { organicNoise } from '@/lib/math';
import type { BizarreTuning } from '../config';

// Animation de la fiole (sans three) : flottaison organique autour de la pose de repos, inclinaison au
// contact du pointeur (ressort à dépassement, pilotée par la position horizontale du pointeur sur la
// fiole), secousse du clic, ballottement de la surface (oscillateur poussé par l'accélération angulaire
// de la fiole, borné sous la lèvre), goutte qui perle quand le liquide affleure la lèvre, gerbe de
// bulles. Écrit dans `flaskMotion`, lu par la fiole, les bulles et le sol.

type Motion = BizarreTuning['motion'];
type Burst = BizarreTuning['burst'];

/** Gel (`?freeze`) : pose de repos exacte ; mouvement réduit : flottaison minimale, rien d'autre. */
export type MotionMode = 'frozen' | 'reduced' | 'full';

interface Spring {
  x: number;
  v: number;
}

export const flaskMotion = {
  time: 0,
  /** Inclinaison ajoutée au contact (°). */
  hover: { x: 0, v: 0 } as Spring,
  /** Âges (s) de la secousse et de la gerbe du dernier clic (Infinity : aucune). */
  shakeAge: Number.POSITIVE_INFINITY,
  burstAge: Number.POSITIVE_INFINITY,
  /** Pente de la surface (rad, monte vers la droite de l'écran). */
  slosh: { x: 0, v: 0 } as Spring,
  /** Goutte à la lèvre (0 → 1). */
  drop: 0,
  /** Soulèvement par le défilement (rayons, ressort qui suit la vitesse de la page). */
  lift: { x: 0, v: 0 } as Spring,
  /** Montée en pression : phases du tremblement et de la pulsation (rad), gonflement (part du rayon). */
  trembling: 0,
  pulse: 0,
  swell: 0,
  /** Sorties : inclinaison ajoutée à la pose (°, sens horaire : le col plonge vers la droite), son
   *  accélération (rad/s²), décalage du centre du ballon (rayons, y vers le haut). */
  angle: 0,
  alpha: 0,
  dx: 0,
  dy: 0,
};

const DEG = Math.PI / 180;

function clamp(x: number, a: number, b: number) {
  return Math.min(b, Math.max(a, x));
}

/** Pas d'un ressort amorti vers `target` ; rend l'accélération du dernier sous-pas. */
function stepSpring(s: Spring, target: number, stiffness: number, damping: number, dt: number) {
  const steps = Math.max(1, Math.ceil(dt * 240));
  const h = dt / steps;
  let a = 0;
  for (let i = 0; i < steps; i++) {
    a = stiffness * (target - s.x) - damping * s.v;
    s.v += a * h;
    s.x += s.v * h;
  }
  return a;
}

/** Enveloppe de la gerbe (1 au clic → 0). */
export function burstEnvelope(age: number, duration: number) {
  return age < duration ? Math.exp(-age / (duration * 0.35)) * (1 - age / duration) : 0;
}

/**
 * Pose : flottaison, inclinaison au contact (`contact`, `u` = position horizontale du pointeur sur la
 * fiole, -1 à gauche → 1 à droite), secousse, soulèvement visé par le défilement (`lift`, rayons),
 * montée en pression de la fin (`pressure` 0 → 1 : tremblement de plus en plus vif, gonflement pulsé).
 * `dt` en s.
 */
export function stepFlaskPose(dt: number, mode: MotionMode, contact: boolean, u: number, m: Motion, lift = 0, pressure = 0, b?: Burst, strain = 0) {
  const f = flaskMotion;
  if (mode === 'frozen') {
    f.time = 0;
    f.hover = { x: 0, v: 0 };
    f.lift = { x: 0, v: 0 };
    f.shakeAge = Number.POSITIVE_INFINITY;
    f.burstAge = Number.POSITIVE_INFINITY;
    f.angle = f.alpha = f.dx = f.dy = 0;
    f.trembling = f.pulse = 0;
    f.swell = b ? b.swell * pressure : 0;
    return;
  }
  f.time += dt;
  const t = f.time;
  const amp = mode === 'reduced' ? m.reduced : 1;
  const bob = m.bob * amp * organicNoise(t * m.bobSpeed, 1);
  const drift = m.drift * amp * organicNoise(t * m.bobSpeed * 0.6, 7);
  const sway = m.sway * amp * organicNoise(t * m.swaySpeed, 2);

  // Contact : le col plonge quand le pointeur passe à droite, se redresse à gauche (ressort à dépassement)
  let hoverAlpha = 0;
  if (mode === 'reduced') {
    f.hover = { x: 0, v: 0 };
    f.lift = { x: 0, v: 0 };
    f.shakeAge = Number.POSITIVE_INFINITY;
  } else {
    const target = contact ? m.hoverLeft + ((clamp(u, -1, 1) + 1) / 2) * (m.hoverRight - m.hoverLeft) : 0;
    hoverAlpha = stepSpring(f.hover, target, m.stiffness, contact ? m.damping : m.returnDamping, dt);
    // La page qui défile entraîne un peu la fiole, qui revient en flottant (léger dépassement)
    stepSpring(f.lift, lift, 26, 6, dt);
  }

  // Secousse du clic : oscillation amortie (et son accélération, qui fait ballotter le liquide)
  f.shakeAge += dt;
  let shake = 0;
  let shakeAlpha = 0;
  if (Number.isFinite(f.shakeAge) && f.shakeAge < m.shakeDecay * 8) {
    const a = f.shakeAge;
    const w = 2 * Math.PI * m.shakeFreq;
    const e = m.shake * Math.exp(-a / m.shakeDecay);
    shake = e * Math.sin(w * a);
    shakeAlpha = e * ((1 / (m.shakeDecay * m.shakeDecay) - w * w) * Math.sin(w * a) - ((2 * w) / m.shakeDecay) * Math.cos(w * a));
  }
  f.burstAge += dt;

  // Pression : tremblement (phase intégrée, la fréquence monte avec elle ; le liquide ne le suit pas) et
  // gonflement pulsé ; mouvement réduit : gonflement seul, sans pulsation
  let tremble = 0;
  let shiftX = 0;
  let shiftY = 0;
  f.swell = 0;
  if (b && pressure > 0) {
    if (mode === 'full') {
      f.trembling += dt * 2 * Math.PI * b.trembleFreq * (0.6 + 0.8 * pressure);
      f.pulse += dt * 2 * Math.PI * 1.6 * (1 + pressure);
      // Tension : chaque poussée dans la zone de résistance secoue et gonfle la fiole un peu plus
      const amp = pressure * pressure * (1 + 1.6 * strain);
      const w = f.trembling;
      tremble = b.tremble * amp * (Math.sin(w) + 0.45 * Math.sin(2.37 * w + 1.3));
      shiftX = b.trembleShift * amp * Math.sin(1.71 * w + 0.4);
      shiftY = b.trembleShift * amp * 0.6 * Math.sin(2.13 * w + 2.1);
      f.swell = b.swell * (pressure * (0.75 + 0.25 * Math.sin(f.pulse)) + 0.6 * strain);
    } else {
      f.swell = b.swell * pressure;
    }
  }

  f.angle = sway + f.hover.x + shake + tremble;
  // Secousse rapide : le liquide n'en suit qu'une part (la sphère tourne sans le pousser)
  f.alpha = (hoverAlpha + m.shakeSlosh * shakeAlpha) * DEG;
  // Rotation autour d'un pivot sous le centre du ballon : le centre suit l'arc
  const delta = f.angle * DEG;
  f.dx = drift + m.pivot * Math.sin(delta) + shiftX;
  f.dy = bob + m.pivot * (Math.cos(delta) - 1) + f.lift.x + shiftY;
}

/**
 * Ballottement : pente de la surface. `lip` : point le plus bas de l'ouverture du col (x, y dans le repère
 * du liquide, unités du modèle, depuis le centre du ballon) ; `level` : hauteur de la surface au centre.
 * La surface ne dépasse jamais la lèvre (moins `lipMargin`) ; quand elle l'affleure, une goutte perle.
 */
export function stepSlosh(dt: number, mode: MotionMode, lip: { x: number; y: number }, level: number, m: Motion) {
  const f = flaskMotion;
  const s = f.slosh;
  if (mode !== 'full') {
    s.x = s.v = 0;
    f.drop = 0;
    return;
  }
  const w = 2 * Math.PI * m.sloshFreq;
  const steps = Math.max(1, Math.ceil(dt * 240));
  const h = dt / steps;
  // Bornes : pente maximale, et surface sous la lèvre du côté où le col descend
  const max = m.sloshMax * DEG;
  let lo = -max;
  let hi = max;
  if (Math.abs(lip.x) > 1e-3) {
    const bound = Math.atan((lip.y - m.lipMargin - level) / lip.x);
    if (lip.x > 0) hi = Math.min(hi, bound);
    else lo = Math.max(lo, bound);
  }
  for (let i = 0; i < steps; i++) {
    // La fiole accélère dans un sens : le liquide traîne, puis repart vers l'autre bord
    const a = -w * w * s.x - 2 * m.sloshDamping * w * s.v - m.sloshGain * f.alpha;
    s.v += a * h;
    s.x += s.v * h;
    if (s.x > hi) {
      s.x = hi;
      s.v = Math.min(s.v, 0);
    } else if (s.x < lo) {
      s.x = lo;
      s.v = Math.max(s.v, 0);
    }
  }
  // Goutte : le liquide affleure la lèvre (elle perle vite, puis se résorbe)
  const gap = lip.y - (level + Math.tan(s.x) * lip.x);
  const wet = lip.x > 1e-3 ? 1 - clamp((gap - m.lipMargin) / Math.max(m.dropGap, 1e-4), 0, 1) : 0;
  if (wet > f.drop) f.drop = Math.min(wet, f.drop + dt * 6);
  else f.drop = Math.max(wet, f.drop - dt / Math.max(m.dropHold, 0.05));
}

/** Clic sur la fiole : secousse et gerbe de bulles (jamais au gel ni en mouvement réduit). */
export function kickFlask() {
  flaskMotion.shakeAge = 0;
  flaskMotion.burstAge = 0;
}
