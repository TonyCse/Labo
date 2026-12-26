import { kickFlask } from './flask/motion';
import { autoPour, unpourAuto } from './pills';
import { useBizarre } from './store';
import { useBizarreTuning } from './tuning';

// Fin de /bizarre (sans three) : la fiole monte en pression au défilement (tremblement, gonflement,
// secousses de plus en plus rapprochées, fêlures), éclate au seuil, et son liquide, répandu à la place
// de son ombre, forme un mot géant. L'éclatement se joue en temps réel une fois le seuil passé (le
// défilement retenu pendant ce temps l'accélère : `boost`, écrit par `scroll.ts`) et se rejoue à rebours
// (plus vite) quand on remonte : tout ce qui en dépend est une fonction de `t`.
// Appelé par le pas du défilement (`stepScroll`) : DOM et canvas en phase.

export const burstRuntime = {
  /** Pression (0 → 1, défilement lissé). */
  pressure: 0,
  /**
   * Fêlures (part de pression) : la plus haute atteinte depuis l'entrée dans la zone de résistance (la
   * page repoussée ne les referme pas ; remonter au-dessus de la zone, si).
   */
  crack: 0,
  /** Tension (0 → 1) : chaque poussée dans la zone de résistance, retombe en quelques dixièmes de s. */
  strain: 0,
  /** Seuil de l'éclatement passé. */
  past: false,
  /** Temps de l'éclatement (s) : 0 fiole entière, `duration` mot formé. */
  t: 0,
  /** Avance en réserve (s) : le défilement vers le bas pendant l'éclatement pousse le liquide. */
  boost: 0,
  /** Horloge des ondulations et reflets (s, arrêtée au gel et en mouvement réduit). */
  clock: 0,
  /** Pastilles restées hors de la fiole : effacées (0 → 1). */
  leave: 0,
  /** Développement (captures) : temps de l'éclatement imposé (s), négatif : libre. */
  hold: -1,
};

let autoDone = false;
/** Pastilles versées d'elles-mêmes à cette montée : elles ressortent en remontant sous le seuil. */
let autoPoured = false;
/** Écart sous `autoAt` (part de pression) où le versement automatique se rejoue à rebours. */
const UNPOUR_GAP = 0.04;
let sinceKick = 0;

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Pas de la fin. `pressure` : part du défilement (0 → 1) ; `started` : faux à la première image (position
 * restaurée au rechargement : l'éclatement est alors déjà joué ou pas).
 */
export function stepBurst(dt: number, pressure: number, started: boolean) {
  const r = burstRuntime;
  const state = useBizarre.getState();
  const b = useBizarreTuning.getState().burst;
  const still = state.freeze || state.reducedMotion;
  const duration = Math.max(b.duration, 0.1);
  r.pressure = pressure;
  r.crack = pressure < b.crackFrom ? pressure : Math.max(r.crack, pressure);
  r.strain = still || pressure >= 1 ? 0 : r.strain * Math.exp(-3 * dt);
  r.past = pressure >= 1;
  if (still || !started) r.t = r.past ? duration : 0;
  else if (r.past) {
    const extra = Math.min(r.boost, dt * Math.max(b.boostRate, 0));
    r.boost -= extra;
    r.t = Math.min(duration, r.t + dt + extra);
  } else r.t = Math.max(0, r.t - dt * Math.max(b.rewind, 0.1));
  if (still || !r.past || r.t >= duration) r.boost = 0;
  if (r.hold >= 0) r.t = r.hold;
  if (!still) r.clock += dt;
  const gone = r.t > 0;
  if (gone !== state.burst) useBizarre.setState({ burst: gone });

  // Formule vide : les pastilles s'y versent d'elles-mêmes (tout de suite si la fiole a déjà éclaté) ;
  // une fois par montée en pression. Sinon celles qui restent s'effacent (et reviennent en remontant).
  if (pressure <= 0) autoDone = false;
  else if (!autoDone && pressure >= b.autoAt) {
    autoDone = true;
    if (!state.recipe.length) {
      autoPour(gone || still);
      autoPoured = true;
    }
  }
  // En remontant sous le seuil, la fiole reconstituée : elles ressortent du col et regagnent leur place
  // (redescendre les y versera de nouveau)
  if (autoPoured && pressure < b.autoAt - UNPOUR_GAP && !gone) {
    autoPoured = false;
    autoDone = false;
    unpourAuto();
  }
  r.leave = smoothstep(b.autoAt + 0.05, b.autoAt + 0.35, pressure);

  // Secousses de plus en plus rapprochées
  if (!still && !gone && !r.past && pressure >= b.kickFrom) {
    sinceKick += dt;
    const k = (pressure - b.kickFrom) / Math.max(1 - b.kickFrom, 0.01);
    if (sinceKick >= b.kickSlow + (b.kickFast - b.kickSlow) * k) {
      sinceKick = 0;
      kickFlask();
    }
  } else {
    sinceKick = 0;
  }
}

/**
 * Mot de la fin lisible (lettres nappées, éclats retombés) : la page n'est plus retenue, le zoom dans le R
 * peut partir (`scroll.ts`, `portal.ts`) ; le liquide continue de couler jusqu'au bout de `duration`.
 */
export function burstReleased(b: { duration: number; releaseAt: number }) {
  const duration = Math.max(b.duration, 0.1);
  return burstRuntime.past && burstRuntime.t >= duration * Math.min(Math.max(b.releaseAt, 0), 1) - 1e-3;
}

/**
 * Étapes de l'éclatement à l'instant `t` (s ; durée propre `duration`, réglée pour 5,5 s) : parts 0 → 1,
 * partagées par le canvas et le DOM (alerte, titre, légende).
 */
export function burstShape(t: number, duration: number) {
  const v = t / Math.max(duration, 0.1);
  return {
    /** La fiole pleine, juste avant que la masse liquide ne parte en gerbe. */
    core: 1 - smoothstep(0, 0.045, v),
    /** Légende du mot (dès qu'il est lisible : la page n'est plus retenue, `releaseAt`). */
    caption: smoothstep(0.24, 0.38, v),
    /** Ombre de la fiole au sol, effacée sous la flaque. */
    ground: 1 - smoothstep(0, 0.12, v),
    /** Embrun fin de l'éclatement. */
    mist: smoothstep(0, 0.01, v) * (1 - smoothstep(0.02, 0.2, v)),
  };
}
