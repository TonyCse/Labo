// Configuration centrale de l'expérience : palette, mots, presets qualité et
// réglages visuels. Les valeurs de TUNING_DEFAULTS sont exposées dans Leva (?debug).

export type ThemeName = 'light' | 'dark';
export type QualityTier = 'low' | 'medium' | 'high';
export type LiquidVariant = 'shader' | 'physical';

export const PALETTE = {
  paper: '#F8F8F6',
  ink: '#0E0E12',
  night: '#050507',
  neonCyan: '#00F0FF',
  neonMagenta: '#FF2BD6',
  // Pastels du cahier de DA (aurora)
  lavender: '#CDBDF6',
  sky: '#B4DCF6',
  peach: '#F9CFB8',
  mint: '#BDEAD4',
  // Tons profonds de l'aurora en mode sombre
  deepViolet: '#1C1040',
  deepTeal: '#06303A',
  deepMagenta: '#33103A',
} as const;

/** Formules du liquide (cycle au clic). La première est celle de l'accueil (storyboard : jaune). */
export const LIQUID_FORMULAS = [
  { color: '#FFD21F', name: 'Jaune solaire' },
  { color: '#FF2E9A', name: 'Magenta électrique' },
  { color: '#39E75F', name: 'Vert acide' },
  { color: '#18C5F0', name: 'Cyan glacier' },
  { color: '#9B5CFF', name: 'Violet ultra' },
] as const;

export const LIQUID_PALETTE = LIQUID_FORMULAS.map((formula) => formula.color);

/**
 * Mots du manifeste (placeholders), couleur que prend le liquide à leur passage et phrase
 * d'accompagnement (texte DOM, lisible par tous). Lettres latines uniquement (police troika).
 */
export const MANIFESTO_WORDS = [
  { text: 'CRÉATIF', color: '#FF2E9A', line: 'Des idées qui pétillent, jamais des formules toutes faites.' },
  { text: 'ENGAGÉ', color: '#39E75F', line: 'Des marques qui prennent position, et le temps de bien faire.' },
  { text: 'CURIEUX', color: '#18C5F0', line: 'On teste, on mesure, on recommence : c’est ça, un labo.' },
  { text: 'AUDACIEUX', color: '#9B5CFF', line: 'Les mélanges improbables donnent les plus belles réactions.' },
] as const;

/** Hauteur de défilement par mot (en vh) dans la section épinglée du manifeste. */
export const MANIFESTO_VH_PER_WORD = 250;
/** Défilement supplémentaire (vh) : le dernier mot reste posé au-dessus de la fiole avant la recette. */
export const MANIFESTO_TAIL_VH = 100;

/**
 * Ingrédients de la recette (scène 3, placeholders) : couleur versée dans la fiole et place
 * autour d'elle sur grand écran (storyboard : HTML et JS à gauche, SQL, UX et UI à droite).
 */
export const RECIPE_INGREDIENTS = [
  { id: 'html', label: 'HTML', role: 'Structure', color: '#FF6B2C', side: 'left', x: 13, y: 25 },
  { id: 'js', label: 'JS', role: 'Réaction', color: '#FFD21F', side: 'left', x: 21, y: 45 },
  { id: 'sql', label: 'SQL', role: 'Mémoire', color: '#18C5F0', side: 'right', x: 14, y: 17 },
  { id: 'ux', label: 'UX', role: 'Empathie', color: '#FF2E9A', side: 'right', x: 23, y: 34 },
  { id: 'ui', label: 'UI', role: 'Éclat', color: '#39E75F', side: 'right', x: 13, y: 51 },
] as const;

export type RecipeIngredientId = (typeof RECIPE_INGREDIENTS)[number]['id'];

/**
 * Mots du tunnel (scène 4, placeholders) : pilules de verre accrochées aux parois. `at` est la
 * progression du tunnel (en écrans) à laquelle la pilule passe à hauteur de la caméra, `y` sa
 * hauteur (unités scène, relative à l'axe du tunnel). Lettres latines uniquement.
 */
export const TUNNEL_WORDS = [
  { text: 'Stratégie', note: 'Positionnement, plateforme de marque', side: 'left', y: 0.85, at: 2.0 },
  { text: 'Identité', note: 'Logo, typographie, couleurs', side: 'right', y: -0.8, at: 2.6 },
  { text: 'Sites web', note: 'Expériences immersives', side: 'left', y: -0.75, at: 3.2 },
  { text: 'Motion', note: 'Animation, vidéo, 3D', side: 'right', y: 0.9, at: 3.8 },
  { text: 'Réseaux sociaux', note: 'Ligne éditoriale, community', side: 'left', y: 0.75, at: 4.4 },
  { text: 'Contenus', note: 'Photo, rédaction, podcasts', side: 'right', y: -0.7, at: 5.0 },
  { text: 'Événements', note: 'Lancements, scénographie', side: 'left', y: -0.8, at: 5.6 },
] as const;

/** Hauteur de la section du tunnel (vh) : un écran d'entrée puis la traversée épinglée. */
export const TUNNEL_VH = 640;

/** Police du texte 3D (troika ne lit pas le woff2). */
export const DISPLAY_FONT_URL = '/fonts/unbounded-800.woff';

export interface QualityPreset {
  dpr: [number, number];
  /** Échantillons et résolution (largeur du FBO, undefined = plein écran) du verre. */
  glassSamples: number;
  glassResolution: number | undefined;
  bubbles: number;
  foam: number;
  vapor: number;
  fluted: boolean;
  /** Post-traitement : toujours, seulement en sombre, ou jamais. */
  postprocessing: 'always' | 'dark' | 'off';
  multisampling: number;
  auroraScale: number;
  stars: number;
  /** Simulation de fluide de l'explosion : résolution de la grille, de la teinture, itérations de pression. */
  fluidSim: number;
  fluidDye: number;
  fluidIterations: number;
  /** Points néon flottant dans le tunnel. */
  tunnelSparks: number;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  high: {
    dpr: [1, 2],
    glassSamples: 10,
    glassResolution: undefined,
    bubbles: 72,
    foam: 56,
    vapor: 44,
    fluted: true,
    postprocessing: 'always',
    multisampling: 4,
    auroraScale: 0.3,
    stars: 1400,
    fluidSim: 128,
    fluidDye: 768,
    fluidIterations: 20,
    tunnelSparks: 520,
  },
  medium: {
    dpr: [1, 1.5],
    glassSamples: 6,
    glassResolution: 1024,
    bubbles: 52,
    foam: 36,
    vapor: 28,
    fluted: true,
    postprocessing: 'always',
    multisampling: 2,
    auroraScale: 0.25,
    stars: 900,
    fluidSim: 112,
    fluidDye: 512,
    fluidIterations: 16,
    tunnelSparks: 360,
  },
  low: {
    dpr: [1, 1.25],
    glassSamples: 4,
    glassResolution: 512,
    bubbles: 32,
    foam: 20,
    vapor: 14,
    fluted: false,
    postprocessing: 'dark',
    multisampling: 0,
    auroraScale: 0.2,
    stars: 500,
    fluidSim: 80,
    fluidDye: 320,
    fluidIterations: 12,
    tunnelSparks: 200,
  },
};

/** Réglages visuels (unités scène : fiole de 2 unités, origine au centre du ballon). */
export const TUNING_DEFAULTS = {
  camera: {
    fov: 30,
    /** Part de la hauteur / largeur de l'écran occupée par la fiole. */
    fillHeight: 0.56,
    fillWidth: 0.74,
    /** Déplacement de la caméra avec le pointeur (parallaxe des plans). */
    parallax: 0.22,
    /** Écran portrait : fiole plus petite et remontée (parts de la hauteur d'écran) pour libérer le bas au texte. */
    portraitFillHeight: 0.44,
    portraitLift: 0.17,
  },
  float: {
    bobAmplitude: 0.07,
    bobSpeed: 0.5,
    swayAmplitude: 0.045,
    swaySpeed: 0.33,
    /** Orientation vers le pointeur (radians) au repos et au survol. */
    lookAtPointer: 0.16,
    hoverLean: 0.22,
  },
  glass: {
    thickness: 0.38,
    /** 0 = verre cristallin ; toute rugosité étire la réfraction (flou ∝ rugosité^0,33). */
    roughness: 0,
    ior: 1.47,
    chromaticAberration: 0.05,
    anisotropicBlur: 0.08,
    distortion: 0.06,
    distortionScale: 0.5,
    temporalDistortion: 0.06,
    backside: false,
    backsideThickness: 0.12,
    envMapIntensity: 1.15,
    clearcoat: 0.6,
    attenuationColor: '#eef4ff',
    attenuationDistance: 3,
    /** Supplément d'aberration chromatique au survol. */
    hoverAberration: 0.07,
  },
  liquid: {
    variant: 'shader' as LiquidVariant,
    /** Rayon du liquide / rayon intérieur du ballon. */
    radiusRatio: 0.978,
    opacity: 0.9,
    fresnelPower: 2.4,
    meniscusWidth: 0.018,
    meniscusIntensity: 0.6,
    /** Durée de transition de couleur (s). */
    colorDuration: 1.2,
    noiseScale: 3.2,
    noiseStrength: 0.08,
  },
  wobble: {
    /** Fréquence propre (Hz) et taux d'amortissement du ballottement. */
    frequency: 1.45,
    damping: 0.11,
    accelerationGain: 0.085,
    maxTilt: 0.34,
    clickImpulse: 1.6,
    ripple: 0.0035,
    boilRipple: 0.011,
  },
  bubbles: {
    speed: 0.32,
    size: 0.02,
    boilMultiplier: 3,
    boilSpeed: 1.8,
    foamSize: 0.013,
  },
  vapor: {
    rate: 16,
    life: 3.4,
    size: 0.3,
    gravity: -0.26,
    opacity: 0.38,
    /** Teinte gris lavande en mode clair (une brume blanche serait invisible sur le fond). */
    tint: 0.5,
  },
  aurora: {
    /** Durée d'un cycle (s). */
    cycle: 52,
    scale: 1.35,
    warp: 0.85,
    /** Part de blanc (0–1) et intensité des halos. */
    whiteness: 0.84,
    intensity: 1,
    liquidHalo: 0.5,
    pointerParallax: 0.025,
  },
  fluted: {
    enabled: true,
    flutes: 24,
    strength: 0.055,
    frost: 0.3,
    highlight: 0.35,
  },
  caustic: {
    /** Opacité de l'ombre portée, intensité de la caustique colorée. */
    opacity: 0.3,
    strength: 0.9,
    /** Rayon de l'ombre (unités scène), part floue du bord, écart sous la fiole. */
    radius: 0.66,
    softness: 0.45,
    gap: 0.16,
    speed: 0.55,
  },
  graduations: {
    enabled: true,
    opacity: 0.8,
  },
  intro: {
    /** Durée de l'entrée en scène (montée de la fiole puis remplissage). */
    duration: 2.6,
  },
  words: {
    /** Profondeur du plan des mots (derrière le ballon, devant les panneaux). */
    depth: -1.25,
    /** Largeur occupée par un mot (part de l'écran), paysage / portrait ; hauteur max. */
    widthFill: 0.8,
    widthFillPortrait: 0.92,
    maxHeight: 0.2,
    /** Effet loupe : surcroît d'épaisseur et d'indice du verre quand un mot traverse le ballon. */
    magnify: 0.18,
    magnifyIor: 0.02,
    /** Pendant la traversée : moins de flou et d'aberration, pour que les lettres restent lisibles. */
    clarity: 0.75,
    /** Le liquide s'éclaircit au passage du mot (on le devine au travers). */
    liquidReveal: 0.24,
    /** Secousse au changement de mot. */
    impulse: 0.55,
  },
  recipe: {
    /** Eau claire de départ (la fiole est vidée à l'entrée de la recette). */
    waterColor: '#A8DCEF',
    /** Opacité relative de l'eau claire ; nombre de doses pour saturer la couleur. */
    waterOpacity: 0.42,
    saturation: 2,
    /** Niveau de l'eau (relatif au centre du ballon) et hausse par ingrédient versé. */
    baseLevel: -0.24,
    levelStep: 0.075,
    /** Chute de la goutte dans le col (unités scène / s²), taille, gouttelettes à l'impact. */
    gravity: 7.5,
    dropSize: 0.05,
    droplets: 9,
    /** Secousse à l'impact et à la validation de la recette. */
    splashImpulse: 0.45,
    finishImpulse: 1.4,
  },
  explosion: {
    /** Durée de vie de l'explosion (s) ; la teinture s'efface sur la fin. */
    duration: 7,
    /** Force des jets (texels de la grille / s), rayon des taches (part de l'écran), tourbillons. */
    force: 820,
    radius: 0.3,
    curl: 12,
    /** Dissipation de la vitesse et de la teinture (par seconde), puis effacement final. */
    velocityDissipation: 0.35,
    dyeDissipation: 0.32,
    fadeDissipation: 1.6,
    /** Opacité de la peinture (densité → couverture), relief lumineux, éclat HDR dans l'espace. */
    coverage: 4,
    shading: 0.55,
    glow: 0.35,
    /** Éclair blanc au cœur (bloom). */
    flash: 1.4,
  },
  tunnel: {
    /** Arches néon : nombre, espacement (unités scène), demi-largeur, sol et naissance de la voûte. */
    rings: 26,
    spacing: 1.65,
    halfWidth: 2.45,
    halfWidthPortrait: 1.35,
    floorY: -1.45,
    springY: 0.35,
    tube: 0.016,
    intensity: 2.2,
    /** Distance parcourue par écran de défilement, profondeur visible. */
    travel: 5.2,
    depth: 46,
    /** Lumière au bout du tunnel (rayon, intensité). */
    lightRadius: 2.6,
    lightIntensity: 2.2,
    /** Départ de la fiole vers la lumière (unités scène). */
    flaskDistance: 34,
  },
  neon: {
    offset: 0.012,
    power: 2.2,
    intensity: 2.6,
  },
  bloom: {
    intensityLight: 0.15,
    intensityDark: 1.35,
    threshold: 0.95,
    smoothing: 0.3,
  },
  debug: {
    fitSphere: false,
  },
};

export type Tuning = typeof TUNING_DEFAULTS;
