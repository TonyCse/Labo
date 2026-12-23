// Bizarre Studio, univers 1 (/bizarre) : réglages visuels. Maquettes `docs/da-v3/` (1670 × 942) ;
// mesures relevées sur la maquette bleue, identique à la lilas (référence de composition).
// Aucun import de three : ce module sert aussi au DOM et au script d'amorçage.

/** Maquette de référence, en px. */
export const REF = { width: 1670, height: 942 } as const;

export type ColorKey = 'jaune' | 'lilas' | 'bleu' | 'noir';

/** Ordre des coloris au clic sur la fiole (en boucle). */
export const COLOR_ORDER: readonly ColorKey[] = ['jaune', 'lilas', 'bleu', 'noir'];

export interface Coloris {
  label: string;
  /** Point de la nav, liseré du verre, lueur au sol, halo du bouton. */
  accent: string;
  /** Liquide : bords épais (absorption), cœur, parties traversées par la lumière. */
  dark: string;
  mid: string;
  light: string;
}

/** Palette échantillonnée sur les maquettes, à ajuster à l'overlay. */
export const PALETTE: Record<ColorKey, Coloris> = {
  jaune: { label: 'Jaune citron', accent: '#B9FD0F', dark: '#72B901', mid: '#A0EF04', light: '#CDFC4E' },
  lilas: { label: 'Lilas', accent: '#D187FE', dark: '#A14DC0', mid: '#C164E8', light: '#CA73F7' },
  bleu: { label: 'Bleu', accent: '#0061FE', dark: '#002EC1', mid: '#004EFC', light: '#03A3FE' },
  noir: { label: 'Noir encre', accent: '#061335', dark: '#09111F', mid: '#202D43', light: '#384761' },
};

/** Durée d'un changement de coloris (interpolation OKLCH), en secondes. */
export const COLOR_TRANSITION = 0.7;

/** Éléments isolables par `?focus=` (`page` = tout). */
export const FOCUS_PARTS = ['fond', 'typo', 'bouton', 'fiole'] as const;
export type FocusPart = (typeof FOCUS_PARTS)[number];

/** Fond de page (maquette : #FEFEFE). */
export const PAGE_BG = '#FEFEFE';

/** Caméra de la scène (la fiole est à z = 0). */
export const CAMERA = { fov: 30, z: 10 } as const;

/**
 * Mot géant BIZARRE, dans la scène WebGL (réfracté par la fiole). Texture canvas 2D en résolution
 * de l'écran, régénérée au redimensionnement.
 */
export const WORD = {
  text: 'BIZARRE',
  // Ratfern Heavy (licence commerciale à acheter) n'est pas encore fournie : Unbounded en attendant
  family: '"Unbounded Variable", "Unbounded", sans-serif',
  weight: 900,
  /** Interlettrage, en em. */
  tracking: -0.025,
  /** Encre du mot dans la maquette (px) : bords gauche / droit, haut des capitales, ligne de base. */
  box: { left: 187, right: 1560, capTop: 429, baseline: 664 },
  /**
   * `box` : proportions du mot de la maquette (la police provisoire, plus large, est un peu étirée en
   * hauteur) ; `width` : proportions propres de la police, calée sur la largeur.
   */
  fit: 'box' as 'box' | 'width',
  /** Dégradé vertical opaque : [part de la hauteur des capitales (0 = haut), part d'encre sur le papier]. */
  fade: [
    [0, 1],
    [0.3, 1],
    [0.43, 0.92],
    [0.64, 0.64],
    [0.85, 0.29],
    [1, 0.07],
  ] as ReadonlyArray<readonly [number, number]>,
  /** Couleur de l'encre. */
  ink: '#000000',
  /** Profondeur du plan (derrière la fiole). */
  depth: -1.2,
  /** Résolution maximale de la texture (rapport de pixels). */
  maxDpr: 2,
} as const;

/**
 * Verre du bouton selon le coloris (mesuré sur les maquettes) : part de la teinte réglée (`button.tint`),
 * voile gris, bande sous le bord (accent → ton clair, puis vers le blanc). Le noir garde un verre
 * presque blanc et une bande bleu-gris ; le jaune, un verre gris-vert. `glowWhite` : lueur du survol éclaircie
 * vers le blanc (le bleu nuit du noir ferait une tache sombre).
 */
export const GLASS_BY_COLOR: Record<ColorKey, { tint: number; shade: number; bandMix: number; bandLift: number; glowWhite: number }> = {
  jaune: { tint: 0.3, shade: 0.07, bandMix: 0, bandLift: 0, glowWhite: 0.45 },
  lilas: { tint: 1, shade: 0.02, bandMix: 0, bandLift: 0.3, glowWhite: 0.45 },
  bleu: { tint: 1, shade: 0, bandMix: 0.35, bandLift: 0, glowWhite: 0.45 },
  noir: { tint: 0.05, shade: 0.015, bandMix: 1, bandLift: 0.2, glowWhite: 0.9 },
};

export type QualityTier = 'low' | 'medium' | 'high';

/** Qualité (détectée au chargement, réglable en ?debug) : résolution du fluide du curseur. */
export const BZ_QUALITY: Record<QualityTier, { fluid: boolean; sim: number; dye: number; iterations: number }> = {
  high: { fluid: true, sim: 128, dye: 256, iterations: 10 },
  medium: { fluid: true, sim: 128, dye: 192, iterations: 8 },
  low: { fluid: true, sim: 128, dye: 128, iterations: 6 },
};

/** Réglages vivants (Leva en ?debug), copiés dans `useBizarreTuning`. */
export const BZ_TUNING = {
  dots: {
    /** Grille de la maquette : pas et phase (px CSS, depuis le haut à gauche). */
    pitch: 18.3,
    offsetX: 17.8,
    offsetY: 9.7,
    /** Point de base : rayon (px CSS) et teinte. */
    baseRadius: 0.97,
    baseColor: '#d2d2d2',
    inkColor: '#050505',
  },
  clusters: {
    /**
     * Amas de trame relevés sur la maquette (`halftone.constants.ts`, `npm run bizarre:halftone`).
     * Multiplicateurs du rayon des points et de la taille des amas.
     */
    dotScale: 1,
    size: 1,
    /** Respiration (part du rayon, période en s) et dérive (px, période en s). */
    breath: 0.035,
    breathPeriod: 11,
    drift: 5,
    driftPeriod: 19,
    /** Scintillement : rayon de chaque point qui varie lentement (part du rayon, période en s). */
    shimmer: 0.08,
    shimmerPeriod: 7,
    /** Échelle minimale des amas sur petit écran (la grille, elle, garde son pas). */
    minScale: 0.55,
  },
  trail: {
    /** Traînée du curseur : fluide 2D en mode « décalage » (rg : remous, a : densité). */
    enabled: true,
    /** Force du geste (1 = suit la vitesse du pointeur), rayon de la touche (% de l'écran). */
    force: 0.9,
    radius: 0.035,
    /** Densité déposée pour 100 px parcourus, tourbillons, amortissements (1/s). */
    emit: 2.5,
    curl: 45,
    velocityDissipation: 0.8,
    dissipation: 0.45,
    /** Rendu de la densité : gain, rayon maximal des points (px), encre, fumée (densité déchirée). */
    gain: 2.2,
    maxRadius: 3.2,
    ink: 1,
    breakup: 0.6,
    /** Amas remués par le courant (part du décalage advecté). */
    stir: 0.6,
    /** Arrêt du fluide après ce temps sans geste (s). */
    idle: 12,
  },
  button: {
    /**
     * Bouton « Explorer le lab » en Liquid Glass (WebGL, quad calé sur le bouton DOM). Biseau (px),
     * réfraction du fond au bord (px, positive = loupe), dispersion chromatique (part de la réfraction).
     */
    bevel: 18,
    refraction: 16,
    dispersion: 0.14,
    /**
     * Verre laiteux : part de blanc, flou du fond vu au travers (px), teinte du coloris (plat, bouts
     * arrondis), lumière du dessous (le bas du verre blanchit).
     */
    frost: 0.55,
    frostBlur: 2.5,
    glassColor: '#f9fbff',
    tint: 0.15,
    edgeTint: 0.22,
    bottomLight: 0.42,
    /** Reflets : filet du bord (intensité, épaisseur px), reflets des biseaux (haut, bas), éclats. */
    rim: 0.95,
    rimWidth: 2.4,
    specular: 0.95,
    specularLow: 0.85,
    glint: 0.85,
    /** Bande saturée sous le bord bas (intensité, épaisseur px), halo du coloris (intensité, portée px). */
    band: 0.97,
    bandWidth: 7.5,
    halo: 0.3,
    haloSpread: 18,
    /** Ombre neutre (opacité, flou px, décalage px). */
    shadow: 0.1,
    shadowBlur: 16,
    shadowOffset: 9,
    /** Survol : soulèvement (px), lueur sous le pointeur, reflets renforcés. Appui : écrasement. */
    lift: 2.5,
    hoverGlow: 0.35,
    hoverRim: 0.6,
    squashX: 0.03,
    squashY: 0.04,
    /** Anneau de focus clavier : écart au bord et épaisseur (px). */
    focusGap: 5,
    focusWidth: 2,
  },
};
export type BizarreTuning = typeof BZ_TUNING;

/** Repère provisoire de la fiole (étape 5) : centre du ballon, rayon, inclinaison du col. */
export const FLASK_PLACEHOLDER = { x: 830, y: 470, radius: 212, tilt: 27 } as const;

/**
 * Recalage de l'overlay : la maquette est posée sur la composition de référence (bleu) par
 * x' = scale × x + tx, y' = scale × y + ty (px de la maquette). Ajusté par moindres carrés sur la
 * nav, le logo, le mot, l'accroche et le bouton. Écart restant : lilas ≤ 4 px, jaune ≤ 7 px,
 * noir jusqu'à 43 px (son accroche et son bouton sont plus haut).
 */
export const MOCKUP_FIT: Record<ColorKey, { scale: number; tx: number; ty: number }> = {
  bleu: { scale: 1, tx: 0, ty: 0 },
  lilas: { scale: 0.9994, tx: -0.3, ty: 1 },
  jaune: { scale: 1.0222, tx: 0.7, ty: 0.9 },
  noir: { scale: 1.0613, tx: 11.9, ty: -3.8 },
};

/** Maquettes servies pour l'overlay (WebP). */
export const MOCKUP_URL = (color: ColorKey) => `/bizarre/mockups/${color}.webp`;
