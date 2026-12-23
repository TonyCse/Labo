import { FLASK_BALL, REF, WORD } from './config';
import { HALFTONE_MAPS, HALFTONE_PITCH } from './halftone.constants';

// Composition de l'accueil en px d'écran, partagée par le canvas (mot, fiole) ; le CSS
// (`bizarre.css`, variable --yb, requête portrait) suit les mêmes règles : les garder alignés (en
// portrait, --yb dépend de la place du ballon au-dessus de la ligne de base).
// Paysage : la maquette mise à l'échelle (x selon la largeur, y selon la hauteur). Portrait : mot
// sur 82 % de la largeur, fiole à 27 % de la largeur, groupe centré sous l'en-tête.

/** Jusqu'à ce rapport largeur / hauteur, composition portrait (CSS : max-aspect-ratio 6/5). */
export const PORTRAIT_RATIO = 1.2;

/** Portrait : écarts ligne de base → accroche → bouton, et marges (px). */
export const PORTRAIT = { header: 80, bottom: 24, taglineGap: 56, buttonGap: 76, flaskWidth: 0.27 } as const;

/** Ballon de la maquette : centre à 0,909 rayon au-dessus de la ligne de base du mot. */
const BALL_ABOVE_BASELINE = (WORD.box.baseline - FLASK_BALL.y) / FLASK_BALL.radius;
/** Du centre du ballon au haut de la lèvre (col incliné), en rayons. */
const LIP_ABOVE_BALL = 1.94;

export interface HeroLayout {
  portrait: boolean;
  /** Ligne de base du mot. */
  baseline: number;
  wordLeft: number;
  wordWidth: number;
  /** Hauteur des capitales si le mot garde les proportions de la maquette. */
  capHeight: number;
  /** Centre et rayon du ballon. */
  flask: { x: number; y: number; radius: number };
}

export function heroLayout(width: number, height: number): HeroLayout {
  const sx = width / REF.width;
  const sy = height / REF.height;
  const portrait = width / Math.max(height, 1) <= PORTRAIT_RATIO;
  const refWordWidth = WORD.box.right - WORD.box.left;
  const wordWidth = refWordWidth * sx;
  const capHeight = wordWidth * ((WORD.box.baseline - WORD.box.capTop) / refWordWidth);

  let radius: number;
  let baseline: number;
  if (portrait) {
    radius = width * PORTRAIT.flaskWidth;
    const above = (BALL_ABOVE_BASELINE + LIP_ABOVE_BALL) * radius;
    const below = PORTRAIT.taglineGap + PORTRAIT.buttonGap + PORTRAIT.bottom;
    baseline = (PORTRAIT.header + height - PORTRAIT.bottom) / 2 + (above - below) / 2;
  } else {
    radius = FLASK_BALL.radius * Math.max(Math.min(sx, sy), sy * 0.45);
    baseline = WORD.box.baseline * sy;
  }
  return {
    portrait,
    baseline,
    wordLeft: WORD.box.left * sx,
    wordWidth,
    capHeight,
    flask: { x: FLASK_BALL.x * sx, y: baseline - BALL_ABOVE_BASELINE * radius, radius },
  };
}

/**
 * Centres des amas de trame à l'écran (ordre de HALFTONE_MAPS : grand amas, petit à gauche, à droite,
 * au bout du mot). Paysage : la maquette mise à l'échelle. Portrait : autour de la composition,
 * hors du chemin de la fiole et du texte (grand amas sous l'en-tête, deux de part et d'autre du
 * ballon, le dernier sous le bouton). `scale` : échelle des amas.
 */
export function clusterAnchors(layout: HeroLayout, width: number, height: number, scale: number) {
  if (!layout.portrait) {
    const sx = width / REF.width;
    const sy = height / REF.height;
    return HALFTONE_MAPS.map((map) => ({ x: map.x * sx, y: map.y * sy }));
  }
  const { x, y, radius } = layout.flask;
  const halfHeight = (i: number) => (HALFTONE_MAPS[i].rows.length * HALFTONE_PITCH * scale) / 2;
  const buttonBottom = layout.baseline + PORTRAIT.taglineGap + PORTRAIT.buttonGap + 35;
  return [
    { x: width * 0.27, y: PORTRAIT.header + halfHeight(0) + 8 },
    { x: (x - radius) / 2, y: y - radius * 0.35 },
    { x: (x + radius + width) / 2, y: y - radius * 0.6 },
    { x: width * 0.8, y: Math.min(height - halfHeight(3), (buttonBottom + height) / 2) },
  ];
}
