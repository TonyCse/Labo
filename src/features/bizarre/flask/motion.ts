import { organicNoise } from '@/lib/math';
import type { BizarreTuning } from '../config';

// Animation de la fiole (sans three) : flottaison organique autour de la pose de repos, inclinaison au
// contact du pointeur (ressort à dépassement, pilotée par la position horizontale du pointeur sur la
// fiole : penchée à gauche ou à droite jusqu'à ce que le liquide affleure la lèvre), secousse du clic,
// ballottement de la surface (oscillateur poussé par l'accélération angulaire de la fiole, borné sous la
// lèvre), goutte qui perle quand le liquide affleure la lèvre puis s'en détache et tombe, gerbe de
// bulles. Écrit dans `flaskMotion`, lu par la fiole, les bulles et le sol.

type Motion = BizarreTuning['motion'];
type Burst = BizarreTuning['burst'];

/** Gel (`?freeze`) : pose de repos exacte ; mouvement réduit : flottaison minimale, rien d'autre. */
export type MotionMode = 'frozen' | 'reduced' | 'full';

interface Spring {
  x: number;
  v: number;
}

/** Gouttes qui tombent de la lèvre en même temps, au plus. */
export const FALLS = 4;

export const flaskMotion = {
  time: 0,
  /** Inclinaison ajoutée au contact (°). */
  hover: { x: 0, v: 0 } as Spring,
  /** Âges (s) de la secousse et de la gerbe du dernier clic (Infinity : aucune). */
  shakeAge: Number.POSITIVE_INFINITY,
  burstAge: Number.POSITIVE_INFINITY,
  /** Pente de la surface (rad, monte vers la droite de l'écran). */
  slosh: { x: 0, v: 0 } as Spring,
  /**
   * Liquide qui gagne le col quand la lèvre approche de la surface (fiole presque à verser) : hausse de
   * la surface dans le col seulement (unités du modèle).
   */
  creep: 0,
  /** Goutte à la lèvre (0 → 1) ; temps passé pleine (s : elle se détache au bout de `dropDetach`). */
  drop: 0,
  dropFull: 0,
  /**
   * Gouttes détachées de la lèvre qui tombent (repère de la scène) : position, vitesse verticale, rayon
   * (unités de la scène ; 0 : aucune), âge depuis l'arrivée au sol (s ; < 0 : en l'air).
   */
  falls: Array.from({ length: FALLS }, () => ({ x: 0, y: 0, z: 0, vy: 0, r: 0, landed: -1 })),
  /** Soulèvement par le défilement (rayons, ressort qui suit la vitesse de la page). */
  lift: { x: 0, v: 0 } as Spring,
  /** Montée en pression : phases du tremblement et de la pulsation (rad), gonflement (part du rayon). */
  trembling: 0,
  pulse: 0,
  swell: 0,
  /**
   * Arrivée (`stepArrival`) : `idle` (scène pas prête), `wait` (au-dessus de l'écran), `fall` (chute,
   * rebonds, culbuto), `done`. Hauteur et vitesse (rayons, y vers le haut), inclinaison et sa vitesse (°),
   * accélération angulaire (°/s²), roulement (rayons), premier contact passé.
   */
  arrive: { phase: 'idle' as 'idle' | 'wait' | 'fall' | 'done', age: 0, y: 0, v: 0, a: 0, av: 0, alpha: 0, x: 0, landed: false },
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
 * Inclinaison visée au contact (°, ajoutée à la pose) : `u` = position horizontale du pointeur sur la
 * fiole (-1 à gauche → 1 à droite) ; douce près du centre, jusqu'à `hoverLeft` / `hoverRight` aux bords.
 */
export function hoverTarget(u: number, m: Motion) {
  const k = clamp(u, -1, 1);
  // Au plus dès 85 % du rayon (le pointeur n'a pas à viser le bord exact)
  const e = Math.pow(Math.min(1, Math.abs(k) / 0.85), m.hoverCurve);
  return k < 0 ? e * m.hoverLeft : e * m.hoverRight;
}

/** La fiole n'a pas encore touché sa place (ni survol ni clic : elle tombe). */
export function flaskArriving() {
  const p = flaskMotion.arrive.phase;
  return p === 'wait' || (p === 'fall' && !flaskMotion.arrive.landed);
}

function endArrival() {
  const a = flaskMotion.arrive;
  a.phase = 'done';
  a.y = a.v = a.a = a.av = a.alpha = a.x = 0;
}

/**
 * Arrivée : une fois la scène prête (`ready`), la fiole attend au-dessus de l'écran (`height` rayons au-
 * dessus de sa place, recalculé à chaque image), puis tombe au ralenti, penchée, sans se redresser en l'air ;
 * elle touche sa place sur un appui mou (ressort et amortisseur raides : un rebond net sans choc d'une
 * image), rebondit de moins en moins, et son ballon rond la fait osciller en roulant comme un culbuto ;
 * l'accélération angulaire fait ballotter le liquide. Gel, mouvement réduit, scène déjà éclatée : posée
 * d'emblée. Écrit `flaskMotion.arrive`, ajouté à la pose par `stepFlaskPose`.
 */
export function stepArrival(dt: number, mode: MotionMode, ready: boolean, height: number, skip: boolean, m: Motion) {
  const a = flaskMotion.arrive;
  if (a.phase === 'done') return;
  if (mode !== 'full' || skip) {
    endArrival();
    return;
  }
  if (a.phase === 'idle' || a.phase === 'wait') {
    a.y = height;
    a.v = 0;
    a.a = m.arriveTilt;
    a.av = a.alpha = a.x = 0;
    if (a.phase === 'idle') {
      if (ready) {
        a.phase = 'wait';
        a.age = 0;
      }
      return;
    }
    a.age += dt;
    if (a.age < m.arriveDelay) return;
    a.phase = 'fall';
    a.av = m.arriveSpin;
    return;
  }

  // Chute : pesanteur, appui mou sous la place (restitution `arriveBounce` : amortissement tiré de la
  // décroissance d'une demi-oscillation), culbuto une fois posée
  const w = Math.max(m.arriveFloor, 1);
  const lnE = Math.log(Math.min(Math.max(m.arriveBounce, 0.02), 0.95));
  const zeta = -lnE / Math.sqrt(Math.PI * Math.PI + lnE * lnE);
  const wr = 2 * Math.PI * m.arriveRock;
  const steps = Math.max(1, Math.ceil(dt * 240));
  const h = dt / steps;
  let alpha = 0;
  for (let i = 0; i < steps; i++) {
    let acc = -m.arriveGravity;
    let spin = 0;
    if (a.y < 0) {
      // Appui (jamais collant : la fiole quitte le sol librement)
      const push = Math.max(0, -w * w * a.y - 2 * zeta * w * a.v);
      acc += push;
      if (!a.landed) {
        a.landed = true;
        // Premier contact : gerbe de bulles (le liquide est secoué)
        flaskMotion.burstAge = 0;
      }
      // Coup de redressement : le centre de gravité (le liquide) est sous le centre du ballon
      spin = -a.a * m.arriveKick * push;
    }
    if (a.landed) spin += -wr * wr * a.a - 2 * m.arriveRockDamping * wr * a.av;
    a.v += acc * h;
    a.y += a.v * h;
    a.av += spin * h;
    a.a += a.av * h;
    alpha = spin;
  }
  a.alpha = alpha;
  // Le ballon roule sur sa place (sens horaire : vers la droite)
  a.x = a.a * DEG * m.arriveRoll;
  if (a.landed && Math.abs(a.y) < 0.006 && Math.abs(a.v) < 0.05 && Math.abs(a.a) < 0.15 && Math.abs(a.av) < 0.6) endArrival();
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

  // Contact : la fiole penche du côté du pointeur (ressort à dépassement), jusqu'à presque verser ; le
  // dépassement est borné aux extrémités (le liquide ne passe pas la lèvre)
  let hoverAlpha = 0;
  if (mode === 'reduced') {
    f.hover = { x: 0, v: 0 };
    f.lift = { x: 0, v: 0 };
    f.shakeAge = Number.POSITIVE_INFINITY;
  } else {
    const target = contact ? hoverTarget(u, m) : 0;
    hoverAlpha = stepSpring(f.hover, target, m.stiffness, contact ? m.damping : m.returnDamping, dt);
    const lo = m.hoverLeft - m.hoverOver;
    const hi = m.hoverRight + m.hoverOver;
    if (f.hover.x < lo || f.hover.x > hi) {
      f.hover.x = clamp(f.hover.x, lo, hi);
      f.hover.v *= -0.3;
    }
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

  // Arrivée (chute, rebonds, culbuto : `stepArrival`), ajoutée à tout le reste
  const arrive = f.arrive;
  f.angle = sway + f.hover.x + shake + tremble + arrive.a;
  // Secousse rapide : le liquide n'en suit qu'une part (la sphère tourne sans le pousser)
  f.alpha = (hoverAlpha + m.shakeSlosh * shakeAlpha + m.arriveSlosh * arrive.alpha) * DEG;
  // Rotation autour d'un pivot sous le centre du ballon : le centre suit l'arc
  const delta = f.angle * DEG;
  f.dx = drift + m.pivot * Math.sin(delta) + shiftX + arrive.x;
  f.dy = bob + m.pivot * (Math.cos(delta) - 1) + f.lift.x + shiftY + arrive.y;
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
    f.creep = 0;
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
  // Fiole presque à verser (lèvre près de la surface penchée) : le liquide coule dans le col jusqu'à la
  // lèvre, avec un temps de retard
  const above = lip.y - (level + Math.tan(s.x) * lip.x);
  const near = 1 - clamp(above / Math.max(m.creep, 1e-3), 0, 1);
  const creep = near * Math.max(above + 0.02, 0);
  f.creep += (creep - f.creep) * (1 - Math.exp(-dt / Math.max(m.creepLag, 1e-3)));
  // Goutte : le liquide affleure la lèvre (elle perle vite, puis se résorbe)
  const gap = above - f.creep;
  const wet = Math.abs(lip.x) > 1e-3 ? 1 - clamp((gap - m.lipMargin) / Math.max(m.dropGap, 1e-4), 0, 1) : 0;
  if (wet > f.drop) f.drop = Math.min(wet, f.drop + dt * 6);
  else f.drop = Math.max(wet, f.drop - dt / Math.max(m.dropHold, 0.05));
}

/**
 * Gouttes de la lèvre : pleine depuis `dropDetach` s, la goutte qui perle (`pendant`, repère de la scène,
 * rayon en unités de la scène) se détache et tombe (`gravity` unités / s²) jusqu'au sol (`floor`), s'y
 * écrase et disparaît ; celle de la lèvre repart petite.
 */
export function stepFalls(dt: number, mode: MotionMode, pendant: { x: number; y: number; z: number; r: number }, floor: number, gravity: number, m: Motion) {
  const f = flaskMotion;
  if (mode !== 'full') {
    f.dropFull = 0;
    for (const d of f.falls) d.r = 0;
    return;
  }
  if (f.drop > 0.95 && pendant.r > 0) {
    f.dropFull += dt;
    const free = f.falls.find((d) => d.r <= 0);
    if (f.dropFull > m.dropDetach && free) {
      free.x = pendant.x;
      free.y = pendant.y;
      free.z = pendant.z;
      free.vy = 0;
      free.r = pendant.r;
      free.landed = -1;
      f.drop = 0.25;
      f.dropFull = 0;
    }
  } else {
    f.dropFull = 0;
  }
  for (const d of f.falls) {
    if (d.r <= 0) continue;
    if (d.landed < 0) {
      d.vy -= gravity * dt;
      d.y += d.vy * dt;
      if (d.y - d.r < floor) {
        d.y = floor + d.r;
        d.landed = 0;
      }
    } else {
      // Écrasée au sol : elle s'étale et s'efface vite
      d.landed += dt;
      if (d.landed > 0.16) d.r = 0;
    }
  }
}

/** Clic sur la fiole : secousse et gerbe de bulles (jamais au gel ni en mouvement réduit). */
export function kickFlask() {
  flaskMotion.shakeAge = 0;
  flaskMotion.burstAge = 0;
}
