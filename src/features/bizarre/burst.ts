import { kickFlask } from './flask/motion';
import { autoPour } from './pills';
import { useBizarre } from './store';
import { useBizarreTuning } from './tuning';

// Fin de /bizarre (sans three) : la fiole monte en pression au défilement (tremblement, gonflement,
// secousses de plus en plus rapprochées, fêlures), éclate au seuil, et son liquide, répandu à la place
// de son ombre, forme un mot géant. L'éclatement se joue en temps réel une fois le seuil passé et se
// rejoue à rebours (plus vite) quand on remonte : tout ce qui en dépend est une fonction de `t`.
// Appelé par le pas du défilement (`stepScroll`) : DOM et canvas en phase.

export const burstRuntime = {
  /** Pression (0 → 1, défilement lissé). */
  pressure: 0,
  /** Seuil de l'éclatement passé. */
  past: false,
  /** Temps de l'éclatement (s) : 0 fiole entière, `duration` mot formé. */
  t: 0,
  /** Horloge des ondulations et reflets (s, arrêtée au gel et en mouvement réduit). */
  clock: 0,
  /** Pastilles restées hors de la fiole : effacées (0 → 1). */
  leave: 0,
  /** Développement (captures) : temps de l'éclatement imposé (s), négatif : libre. */
  hold: -1,
};

let autoDone = false;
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
  r.past = pressure >= 1;
  if (still || !started) r.t = r.past ? duration : 0;
  else if (r.past) r.t = Math.min(duration, r.t + dt);
  else r.t = Math.max(0, r.t - dt * Math.max(b.rewind, 0.1));
  if (r.hold >= 0) r.t = r.hold;
  if (!still) r.clock += dt;
  const gone = r.t > 0;
  if (gone !== state.burst) useBizarre.setState({ burst: gone });

  // Formule vide : les pastilles s'y versent d'elles-mêmes (tout de suite si la fiole a déjà éclaté) ;
  // une fois par montée en pression. Sinon celles qui restent s'effacent.
  if (pressure <= 0) autoDone = false;
  else if (!autoDone && pressure >= b.autoAt) {
    autoDone = true;
    if (!state.recipe.length) autoPour(gone || still);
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
 * Formes du liquide répandu à l'instant `t` (s ; temps propre `duration`) : parts 0 → 1 de chaque étape,
 * partagées par le canvas (calques) et le DOM (légende).
 */
export function burstShape(t: number, duration: number) {
  const u = (t / Math.max(duration, 0.1)) * 2.7;
  return {
    /** Coeur du liquide (la fiole pleine) qui se vide en gouttes. */
    core: 1 - smoothstep(0, 0.2, u),
    /** Onde colorée. */
    ring: smoothstep(0, 0.45, u),
    ringFade: 1 - smoothstep(0.05, 0.45, u),
    /** Flaque : étalement, centre (de la fiole au mot), épaisseur, puis amincie en fin. */
    spread: smoothstep(0.12, 1.0, u),
    settle: smoothstep(1.5, 2.6, u),
    swell: smoothstep(0.08, 0.45, u),
    thin: smoothstep(1.4, 2.6, u),
    /**
     * Lettres : ouverture horizontale (la flaque gagne tout le mot), puis remplissage depuis la ligne de
     * base, à niveau (les lettres communiquent par la flaque).
     */
    open: smoothstep(0.15, 1.0, u),
    rise: smoothstep(0.75, 2.45, u),
    /** Ondulation du front (nulle une fois le mot rempli). */
    wobble: 1 - smoothstep(2.0, 2.6, u),
    /** Légende du mot. */
    caption: smoothstep(1.9, 2.6, u),
    /** Ombre de la fiole au sol, effacée sous la flaque. */
    ground: 1 - smoothstep(0.02, 0.5, u),
  };
}
