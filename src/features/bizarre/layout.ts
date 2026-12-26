import { ASTRE_FLOAT, FLASK_BALL, REF, WORD, type BizarreTuning } from './config';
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
export const BALL_ABOVE_BASELINE = (WORD.box.baseline - FLASK_BALL.y) / FLASK_BALL.radius;
/** Du centre du ballon au haut de la lèvre (col incliné), en rayons. */
export const LIP_ABOVE_BALL = 1.94;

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
  /** Zone où une pastille peut être posée (centres, px) : dans l'écran, sous l'en-tête. */
  bounds: { left: number; right: number; top: number; bottom: number };
}

/**
 * Places des pastilles (ordre de INGREDIENTS). Paysage : px de la maquette (× --sx / --sy), en couronne
 * libre autour de la fiole (deux à gauche, trois à droite, hors du col). Portrait : parts de la largeur
 * et de la hauteur sous l'en-tête (colonnes libres de part et d'autre du ballon, deux sous la consigne).
 */
const PILL_SPOTS = [
  { x: 360, y: 300 },
  { x: 228, y: 650 },
  { x: 1335, y: 190 },
  { x: 1438, y: 478 },
  { x: 1212, y: 780 },
];
const PILL_SPOTS_PORTRAIT = [
  { x: 0.16, y: 0.14 },
  { x: 0.87, y: 0.47 },
  { x: 0.12, y: 0.58 },
  { x: 0.26, y: 0.92 },
  { x: 0.76, y: 0.89 },
];

type Point = { x: number; y: number };

/** Écarte `pt` du disque (`cx`, `cy`, `radius`). */
function pushFromDisc(pt: Point, cx: number, cy: number, radius: number) {
  const dx = pt.x - cx;
  const dy = pt.y - cy;
  const d = Math.hypot(dx, dy);
  if (d >= radius) return;
  if (d < 1e-3) {
    pt.x = cx + radius;
    return;
  }
  pt.x = cx + (dx / d) * radius;
  pt.y = cy + (dy / d) * radius;
}

/** Écarte `pt` du segment épaissi (a → b, demi-largeur `radius`). */
function pushFromSegment(pt: Point, a: Point, b: Point, radius: number) {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const k = Math.min(1, Math.max(0, ((pt.x - a.x) * ex + (pt.y - a.y) * ey) / Math.max(ex * ex + ey * ey, 1e-6)));
  pushFromDisc(pt, a.x + ex * k, a.y + ey * k, radius);
}

/**
 * Pastilles de la formule, dispersées sur la page autour de la fiole (places `PILL_SPOTS`), puis
 * écartées du ballon, du col, de la consigne et les unes des autres, et gardées dans l'écran (sous
 * l'en-tête).
 */
export function pillLayout(
  layout: HeroLayout,
  width: number,
  height: number,
  count: number,
  r: BizarreTuning['recipe'],
  fuse = 0,
): PillLayout {
  const sx = width / REF.width;
  const sy = height / REF.height;
  const s = Math.min(sx, sy);
  const { x: cx, y: cy, radius: R } = layout.flask;
  const size = layout.portrait
    ? Math.max(56, Math.min(r.portraitSize * width, 0.1 * height, 110))
    : Math.max(56, Math.min(Math.max(r.size * s, r.sizeMin), r.sizeMax, 0.14 * height));
  const font = Math.max(16, (size * r.font) / r.size);
  const half = size / 2;
  // Au repos, deux gouttes ne fusionnent pas (pont dès que l'écart passe sous la moitié de la fusion)
  const gap = Math.max(fuse / 2 + 6, r.gap * s);

  const slots: Point[] = [];
  for (let i = 0; i < count; i++) {
    if (layout.portrait) {
      const spot = PILL_SPOTS_PORTRAIT[i % PILL_SPOTS_PORTRAIT.length];
      const top = PORTRAIT.header;
      slots.push({ x: spot.x * width, y: top + spot.y * (height - PORTRAIT.bottom - top) });
    } else {
      const spot = PILL_SPOTS[i % PILL_SPOTS.length];
      slots.push({ x: spot.x * sx, y: spot.y * sy });
    }
  }

  // Col (du ballon à la lèvre, incliné vers la droite) et consigne (une ligne en paysage, deux en portrait)
  const neckFrom = { x: cx + 0.39 * R, y: cy - 0.84 * R };
  const lip = { x: cx + 0.82 * R, y: cy - 1.76 * R };
  // Consigne : corps des légendes (bizarre.css, .bz-word__line), largeur estimée (36 signes, Megrim espacée)
  const top = captionTop(layout, height);
  const lines = layout.portrait ? 2 : 1;
  const captionFont = Math.max(16, 21 * s);
  const captionHalf = Math.min(layout.portrait ? width * 0.44 : 390 * sx, 14 * captionFont);
  const caption = { left: cx - captionHalf, right: cx + captionHalf, top: top - 0.4 * captionFont, bottom: top + lines * 1.4 * captionFont };
  const minY = PORTRAIT.header + half + 4;
  const maxY = height - half - 16;
  // Interrupteur clair / sombre flottant (téléphone) : en bas à droite
  const astre = width <= ASTRE_FLOAT.maxWidth ? ASTRE_FLOAT.size / 2 : 0;
  const astreX = width - ASTRE_FLOAT.right - astre;
  const astreY = height - ASTRE_FLOAT.bottom - astre;

  for (let pass = 0; pass < 6; pass++) {
    for (const pt of slots) {
      pushFromDisc(pt, cx, cy, R + half + gap);
      pushFromSegment(pt, neckFrom, lip, 0.36 * R + half + gap);
      if (astre > 0) pushFromDisc(pt, astreX, astreY, astre + half + gap);
      // Consigne : la pastille passe au-dessus ou au-dessous, du côté le plus proche
      if (pt.x > caption.left - half - gap && pt.x < caption.right + half + gap && pt.y > caption.top - half - gap && pt.y < caption.bottom + half + gap) {
        const up = caption.top - half - gap;
        const down = caption.bottom + half + gap;
        pt.y = pt.y - up < down - pt.y || down > maxY ? up : down;
      }
    }
    // Les unes des autres
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const a = slots[i];
        const b = slots[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const want = size + gap;
        if (d >= want) continue;
        const push = (want - d) / 2;
        const ux = d > 1e-3 ? dx / d : 1;
        const uy = d > 1e-3 ? dy / d : 0;
        a.x -= ux * push;
        a.y -= uy * push;
        b.x += ux * push;
        b.y += uy * push;
      }
    }
    for (const pt of slots) {
      pt.x = Math.min(Math.max(pt.x, half + 12), width - half - 12);
      pt.y = Math.min(Math.max(pt.y, minY), Math.max(minY, maxY));
    }
  }
  return { size, font, slots, bounds: { left: half + 12, right: width - half - 12, top: minY, bottom: Math.max(minY, maxY) } };
}
