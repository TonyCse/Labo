import { FLASK } from './flask.constants';

// Volume du liquide et niveau de la surface selon l'inclinaison de la fiole, sans three. La cavité est
// celle que trace le shader du liquide : sphère du ballon + cylindre du col, du ballon jusqu'à la lèvre.
// Fiole droite, le niveau du parcours (`fill`, relatif au centre du ballon) fixe le volume ; penchée, la
// surface (horizontale) se place là où ce volume tient : le liquide gagne le col, et déborde par la lèvre
// quand la surface la dépasse.

/** La surface libre ne monte pas jusqu'au ras de la lèvre (bord roulé). */
export const LIP_INSET = 0.012;
/** Tranches du col pour l'intégration. */
const SLICES = 24;

export interface FlaskCavity {
  /** Rayon du ballon et du col (liquide, marge comprise). */
  ball: number;
  neck: number;
  /** Début du col (sortie de la sphère) et ouverture, le long de l'axe depuis le centre. */
  neckStart: number;
  neckEnd: number;
}

export function flaskCavity(radiusRatio: number): FlaskCavity {
  const ball = FLASK.ball.innerRadius * radiusRatio;
  const neck = FLASK.neck.innerRadius - (1 - radiusRatio) * FLASK.ball.innerRadius;
  return { ball, neck, neckStart: Math.sqrt(ball * ball - neck * neck), neckEnd: FLASK.topY - LIP_INSET };
}

/** Aire d'un disque de rayon r sous une corde placée à la distance signée d du centre. */
export function segmentArea(d: number, r: number) {
  if (d >= r) return Math.PI * r * r;
  if (d <= -r) return 0;
  return r * r * Math.acos(-d / r) + d * Math.sqrt(r * r - d * d);
}

/**
 * Volume sous le plan horizontal de hauteur h (relative au centre du ballon), fiole inclinée : `cos` / `sin`
 * de l'angle entre son axe et la verticale.
 */
export function volumeBelow(c: FlaskCavity, h: number, cos: number, sin: number) {
  const a = Math.min(Math.max(c.ball + h, 0), 2 * c.ball);
  let volume = (Math.PI * a * a * (3 * c.ball - a)) / 3;
  const step = (c.neckEnd - c.neckStart) / SLICES;
  const r = c.neck;
  for (let i = 0; i < SLICES; i++) {
    const s = c.neckStart + (i + 0.5) * step;
    const center = s * cos;
    // Tranche du col : disque incliné, la pente de la hauteur sur le disque vaut sin
    const area = sin < 1e-4 ? (h > center ? Math.PI * r * r : 0) : segmentArea((h - center) / sin, r);
    volume += area * step;
  }
  return volume;
}

/** Niveau (relatif au centre du ballon) qui contient ce volume, fiole inclinée. */
export function levelForVolume(c: FlaskCavity, volume: number, cos: number, sin: number) {
  let lo = -c.ball;
  let hi = Math.max(c.ball, c.neckEnd * Math.abs(cos) + c.neck * sin);
  if (volume <= 0) return lo;
  for (let i = 0; i < 26; i++) {
    const mid = 0.5 * (lo + hi);
    if (volumeBelow(c, mid, cos, sin) < volume) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}
