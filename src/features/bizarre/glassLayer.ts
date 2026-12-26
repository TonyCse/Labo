// Calque de verre (sans three) : formes en Liquid Glass dessinées en une passe par
// canvas/glassLayer/GlassLayer, par-dessus l'image de la scène rendue dans une cible (le verre réfracte
// la vraie scène : points, mots, fiole). Les formes d'un même groupe fusionnent (minimum lisse : pont de
// verre continu) ; celles de groupes différents se recouvrent sans fusionner. Écrites à chaque image par
// leurs propriétaires (pastilles de la formule : `pillGlass.ts`), dans l'ordre du dessin (la dernière
// pose son ombre par-dessus les autres).

/** Formes au plus. */
export const GLASS_MAX = 16;
/** Groupes : le bouton ne fusionne avec rien ; les gouttes de la formule fusionnent entre elles. */
export const GLASS_GROUP = { button: 0, droplets: 1 } as const;
/** Texels RGBA par forme (texture de données lue par `texelFetch`). */
export const SHAPE_TEXELS = 13;

type Rgb = [number, number, number];

export interface GlassShape {
  /** Centre et demi-taille avant étirement (px CSS), rayon des coins (px), exposant des coins. */
  x: number;
  y: number;
  hx: number;
  hy: number;
  corner: number;
  power: number;
  /** Gelée : direction (rad, écran) et part de l'étirement (surface conservée). */
  angle: number;
  stretch: number;
  group: number;
  /** Opacité, survol, focus clavier (0 → 1). */
  alpha: number;
  hover: number;
  focus: number;
  /** Lumière (direction à l'écran, y vers le bas) ; teinte du verre (OKLab, part). */
  lightX: number;
  lightY: number;
  tint: Rgb;
  tintAmount: number;
  /**
   * Mélange au contact d'une autre goutte (0 → 1) : couleur reçue (OKLab), marbrée dans la sienne ;
   * graine de la marbrure. Fusion avec la silhouette de la fiole (0 → 1 : celle qu'on tient).
   */
  mix: number;
  mixColor: Rgb;
  seed: number;
  flask: number;
  /**
   * Dans la fiole (1 : la goutte qu'on tient ou qui s'y dissout) : là où elle recouvre la silhouette de la
   * fiole, elle n'est pas dessinée ici (la fiole la dessine, sous son verre).
   */
  enter: number;
  /** Halo de sa couleur, filet sous le bord bas (couleur, intensité). */
  accent: Rgb;
  halo: number;
  band: Rgb;
  bandAmount: number;
  /** Ombre neutre (opacité, flou px, décalage vers le bas px). */
  shadow: number;
  shadowBlur: number;
  shadowOffset: number;
  /** Ombre de couleur posée dessous : lueur, contact, caustique (couleur, intensité). */
  glow: Rgb;
  glowAmount: number;
  contact: Rgb;
  contactAmount: number;
  caustic: Rgb;
  causticAmount: number;
  /** Ellipse de l'ombre de couleur : centre (décalage depuis le centre, px), demi-axes (px). */
  glowX: number;
  glowY: number;
  glowW: number;
  glowH: number;
}

function newShape(): GlassShape {
  return {
    x: 0,
    y: 0,
    hx: 1,
    hy: 1,
    corner: 1,
    power: 2,
    angle: 0,
    stretch: 0,
    group: GLASS_GROUP.droplets,
    alpha: 0,
    hover: 0,
    focus: 0,
    lightX: -0.29,
    lightY: -0.96,
    tint: [1, 0, 0],
    tintAmount: 0,
    mix: 0,
    mixColor: [1, 0, 0],
    seed: 0,
    flask: 0,
    enter: 0,
    accent: [1, 1, 1],
    halo: 0,
    band: [1, 1, 1],
    bandAmount: 0,
    shadow: 0,
    shadowBlur: 1,
    shadowOffset: 0,
    glow: [1, 1, 1],
    glowAmount: 0,
    contact: [0, 0, 0],
    contactAmount: 0,
    caustic: [1, 1, 1],
    causticAmount: 0,
    glowX: 0,
    glowY: 0,
    glowW: 1,
    glowH: 1,
  };
}

export const glassLayer = {
  shapes: Array.from({ length: GLASS_MAX }, newShape),
  /** Formes écrites pour l'image en cours. */
  count: 0,
  /** Pointeur (px CSS) : la lumière du verre le suit. */
  pointer: { x: -1e4, y: -1e4 },
  /** Horloge de la marbrure (s ; arrêtée au gel et en mouvement réduit). */
  time: 0,
};

/** Début d'une image : plus aucune forme. */
export function clearGlassShapes() {
  glassLayer.count = 0;
}

/** Forme suivante (null au-delà de `GLASS_MAX`), à remplir entièrement par l'appelant. */
export function nextGlassShape(): GlassShape | null {
  if (glassLayer.count >= GLASS_MAX) return null;
  return glassLayer.shapes[glassLayer.count++];
}

function toLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** sRGB (0 → 1) → OKLab (L, a, b), écrit dans `target` (les teintes se mêlent en OKLab dans le verre). */
export function srgbToOklab(rgb: Rgb, target: Rgb): Rgb {
  const r = toLinear(rgb[0]);
  const g = toLinear(rgb[1]);
  const b = toLinear(rgb[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  target[0] = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  target[1] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  target[2] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return target;
}

/** Valeurs sRGB (0 → 1) d'un `#rrggbb`, écrites dans `target`. */
export function hexRgb(hex: string, target: Rgb): Rgb {
  const n = Number.parseInt(hex.slice(1, 7), 16);
  target[0] = ((n >> 16) & 255) / 255;
  target[1] = ((n >> 8) & 255) / 255;
  target[2] = (n & 255) / 255;
  return target;
}

/**
 * Cadre des formes (px CSS) avec leurs ombres, plus `margin` (fusion, halo, anneau de focus) : la passe
 * ne calcule le verre que là. Faux s'il n'y a rien à dessiner.
 */
export function glassBounds(margin: number, out: { left: number; top: number; right: number; bottom: number }) {
  let any = false;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < glassLayer.count; i++) {
    const s = glassLayer.shapes[i];
    if (s.alpha <= 0.001) continue;
    any = true;
    const reach = Math.max(s.hx, s.hy) * (1 + Math.abs(s.stretch)) + margin;
    left = Math.min(left, s.x - reach, s.x + s.glowX - 2.2 * s.glowW);
    right = Math.max(right, s.x + reach, s.x + s.glowX + 2.2 * s.glowW);
    top = Math.min(top, s.y - reach);
    bottom = Math.max(bottom, s.y + reach + s.shadowOffset + 2 * s.shadowBlur, s.y + s.glowY + 2.2 * s.glowH);
  }
  out.left = left;
  out.top = top;
  out.right = right;
  out.bottom = bottom;
  return any;
}
