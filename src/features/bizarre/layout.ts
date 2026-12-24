import { FLASK_BALL, REF, WORD, type BizarreTuning } from './config';
import { HALFTONE_MAPS, HALFTONE_PITCH } from './halftone.constants';

// Composition de l'accueil en px d'écran, partagée par le canvas (mot, fiole) ; le CSS
// (`bizarre.css`, variables --r, --ball-y, --yb, requête portrait) suit les mêmes règles : les garder
// alignés.
// Paysage : la maquette mise à l'échelle (x selon la largeur, y selon la hauteur). Portrait : mot
// sur 82 % de la largeur, ballon de rayon 27 % de la largeur (borné par la hauteur), haut du mot à
// hauteur du centre du ballon (le verre en montre les lettres, comme sur la maquette), accroche et
// bouton sous le ballon ; groupe centré entre l'en-tête et le bas de l'écran.

/** Jusqu'à ce rapport largeur / hauteur, composition portrait (CSS : max-aspect-ratio 6/5). */
export const PORTRAIT_RATIO = 1.2;

/** Portrait : place de l'en-tête et marge basse, écarts sous le ballon (px), fiole. */
export const PORTRAIT = {
  header: 80,
  bottom: 24,
  /** Rayon du ballon en part de la largeur (borné par la hauteur disponible). */
  flaskWidth: 0.27,
  /** Haut des capitales du mot sous le centre du ballon, en rayons (maquette : -0,215, au-dessus). */
  capTop: 0.05,
  /** Bas du ballon → haut des capitales de l'accroche, en rayons (maquette : 0,37). */
  taglineGap: 0.4,
  /** Haut des capitales de l'accroche → centre du bouton, demi-hauteur du bouton (px). */
  buttonGap: 76,
  buttonHalf: 24,
} as const;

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
  let ballY: number;
  if (portrait) {
    const { header, bottom, flaskWidth, capTop, taglineGap, buttonGap, buttonHalf } = PORTRAIT;
    radius = Math.min(width * flaskWidth, (height - header - bottom - buttonGap - buttonHalf) / (LIP_ABOVE_BALL + 1 + taglineGap));
    // Groupe de la lèvre au bas du bouton, centré entre l'en-tête et la marge basse
    const below = taglineGap * radius + buttonGap + buttonHalf;
    ballY = (header + height - bottom) / 2 + ((LIP_ABOVE_BALL - 1) * radius - below) / 2;
    baseline = ballY + capTop * radius + capHeight;
  } else {
    radius = FLASK_BALL.radius * Math.max(Math.min(sx, sy), sy * 0.45);
    baseline = WORD.box.baseline * sy;
    ballY = baseline - BALL_ABOVE_BASELINE * radius;
  }
  return {
    portrait,
    baseline,
    wordLeft: WORD.box.left * sx,
    wordWidth,
    capHeight,
    flask: { x: FLASK_BALL.x * sx, y: ballY, radius },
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
  const buttonBottom = y + radius * (1 + PORTRAIT.taglineGap) + PORTRAIT.buttonGap + PORTRAIT.buttonHalf + 11;
  return [
    { x: width * 0.27, y: PORTRAIT.header + halfHeight(0) + 8 },
    { x: (x - radius) / 2, y: y - radius * 0.35 },
    { x: (x + radius + width) / 2, y: y - radius * 0.6 },
    { x: width * 0.8, y: Math.min(height - halfHeight(3), (buttonBottom + height) / 2) },
  ];
}

/** Accroche et légendes (px) : haut des capitales (paysage : y 760 de la maquette ; portrait : 0,4 rayon sous le ballon). */
export function captionTop(layout: HeroLayout, height: number) {
  return layout.portrait ? layout.flask.y + 1.4 * layout.flask.radius : 760 * (height / REF.height);
}

export interface PillLayout {
  /** Diamètre des pastilles et corps du texte (px). */
  size: number;
  font: number;
  /** Centres des pastilles à leur place (ordre de INGREDIENTS). */
  slots: { x: number; y: number }[];
}

/**
 * Pastilles de la formule, sous la fiole à la place du bouton : paysage, une rangée centrée sur le
 * ballon sous la consigne (y `rowY` de la maquette), resserrée si l'écran est étroit ; portrait, deux
 * rangées (3 puis 2) sous la consigne, rapetissées si la hauteur manque.
 */
export function pillLayout(
  layout: HeroLayout,
  width: number,
  height: number,
  count: number,
  r: BizarreTuning['recipe'],
): PillLayout {
  const s = Math.min(width / REF.width, height / REF.height);
  const font = Math.max(16, r.font * s);
  const slots: { x: number; y: number }[] = [];
  if (!layout.portrait) {
    let size = Math.max(64, r.size * s);
    let gap = Math.max(12, r.gap * s);
    const fit = (width * 0.92) / (count * size + (count - 1) * gap);
    if (fit < 1) {
      size *= fit;
      gap *= fit;
    }
    const y = Math.min(r.rowY * (height / REF.height), height - size / 2 - 12);
    const span = count * size + (count - 1) * gap;
    const left = Math.min(Math.max(layout.flask.x - span / 2, 8), width - span - 8);
    for (let i = 0; i < count; i++) slots.push({ x: left + size / 2 + i * (size + gap), y });
    return { size, font, slots };
  }
  const gap = Math.max(10, r.portraitGap * width);
  // Consigne sur deux lignes au plus (interligne 1,4), puis les deux rangées
  const top = captionTop(layout, height) + 2 * 1.4 * font + gap;
  const room = (height - 16 - top - gap) / 2;
  const size = Math.max(56, Math.min(r.portraitSize * width, 120, room));
  const rows = [Math.ceil(count / 2), Math.floor(count / 2)];
  let index = 0;
  rows.forEach((n, row) => {
    const y = top + size / 2 + row * (size + gap);
    const span = n * size + (n - 1) * gap;
    for (let i = 0; i < n; i++, index++) slots.push({ x: layout.flask.x - span / 2 + size / 2 + i * (size + gap), y });
  });
  return { size, font, slots };
}
