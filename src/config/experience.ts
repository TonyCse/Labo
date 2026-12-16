// Configuration centrale de l'expérience : palette, mots, presets qualité et
// réglages visuels. Les valeurs de TUNING_DEFAULTS sont exposées dans Leva (?debug).

import { BALLOON_DEFAULTS } from '@/components/contact/variants/balloon/balloon.config';
import { CARDS_DEFAULTS } from '@/components/contact/variants/cards/cards.config';

export type ThemeName = 'light' | 'dark';
export type QualityTier = 'low' | 'medium' | 'high';
export type LiquidVariant = 'shader' | 'physical';
/** Jauge de progression : A filet au bord droit, B niveau du liquide sur les graduations. */
export type GaugeMode = 'A' | 'B';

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
  // Étincelles du nouvel univers (storyboard, planche 5)
  violet: '#8E3DEB',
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
 * Chargement : le mot « Labo » se remplit du liquide de l'accueil (dégradé, surface vue d'en haut, ménisque,
 * bulles, volutes), au rythme de la progression réelle ; plein, il plonge vers l'écran et la scène apparaît.
 * Hors Leva (il est parti avant que le panneau ne charge).
 */
export const LOADER = {
  word: 'Labo',
  /** Couleur du liquide (formule « Violet ultra ») ; teintes profonde et claire dérivées comme dans la fiole. */
  liquid: LIQUID_FORMULAS[4].color,
  /** Durée minimale d'un remplissage complet (s) : même en cache, on voit le liquide monter. */
  minFill: 1.9,
  /** Poursuite de la progression réelle (par seconde). */
  follow: 3.5,
  /** Vagues : amplitude au repos et supplément pendant la montée (parts de la hauteur du mot), vitesse. */
  wave: 0.03,
  slosh: 0.07,
  waveSpeed: 2.2,
  /** Bulles : nombre, vitesse de montée (hauteurs de mot par seconde), rayon (part de la hauteur). */
  bubbles: 16,
  bubbleSpeed: 0.38,
  bubbleSize: 0.026,
  /** Sortie : pause une fois plein (s), échelle de la plongée, durée (s). */
  hold: 0.3,
  zoom: 7,
  exit: 1.2,
} as const;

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

/** Hauteur de défilement par mot (en vh) dans la section épinglée du manifeste (≈ le mot suit le doigt). */
export const MANIFESTO_VH_PER_WORD = 160;
/** Défilement supplémentaire (vh) : le dernier mot reste posé au-dessus de la fiole avant la recette. */
export const MANIFESTO_TAIL_VH = 100;

/**
 * Ingrédients de la recette (scène 3, placeholders) : couleur versée dans la fiole et place
 * autour d'elle sur grand écran (storyboard : HTML et JS à gauche, SEO, UX et UI à droite).
 */
export const RECIPE_INGREDIENTS = [
  { id: 'html', label: 'HTML', color: '#FF6B2C', side: 'left', x: 13, y: 25 },
  { id: 'js', label: 'JS', color: '#FFD21F', side: 'left', x: 21, y: 45 },
  { id: 'seo', label: 'SEO', color: '#18C5F0', side: 'right', x: 14, y: 17 },
  { id: 'ux', label: 'UX', color: '#FF2E9A', side: 'right', x: 23, y: 34 },
  { id: 'ui', label: 'UI', color: '#39E75F', side: 'right', x: 13, y: 51 },
] as const;

export type RecipeIngredientId = (typeof RECIPE_INGREDIENTS)[number]['id'];

/**
 * Mots du tunnel (scène 4, placeholders) : grands mots au centre de la galaxie, nés en vapeur puis
 * condensés lettre par lettre, traversés par la caméra. `at` est la progression du tunnel (en écrans)
 * à laquelle la caméra passe le mot, `note` sa légende. Lettres latines uniquement.
 */
export const TUNNEL_WORDS = [
  { text: 'Stratégie', note: 'Positionnement, plateforme de marque', at: 3.45 },
  { text: 'Identité', note: 'Logo, typographie, couleurs', at: 4.0 },
  { text: 'Sites web', note: 'Expériences immersives', at: 4.55 },
  { text: 'Motion', note: 'Animation, vidéo, 3D', at: 5.1 },
  { text: 'Réseaux sociaux', note: 'Ligne éditoriale, community', at: 5.65 },
  { text: 'Contenus', note: 'Photo, rédaction, podcasts', at: 6.2 },
  { text: 'Événements', note: 'Lancements, scénographie', at: 6.75 },
] as const;

/** Sujets proposés par le formulaire de contact (scène 5) : les métiers croisés dans le tunnel. */
export const CONTACT_TOPICS: readonly string[] = [...TUNNEL_WORDS.map((word) => word.text), 'Autre chose'];

/**
 * Hauteur de la section du tunnel (vh) : la transition T1 (la fiole éclate, la fumée noircit puis
 * s'ouvre sur le tunnel), puis la traversée épinglée.
 */
export const TUNNEL_VH = 770;

/**
 * Hauteur de la section du nouvel univers (scène 5, vh) : un écran d'arrivée (passage de la
 * lumière) puis une courte pause épinglée, les yeux éveillés : le contact arrive aussitôt après.
 */
export const UNIVERSE_VH = 125;

/** Cadrage d'un œil : [x, y, taille]. x et y en fractions de l'écran au plan de l'œil (-1 → 1). */
export type EyeFrame = readonly [x: number, y: number, size: number];

/**
 * Yeux du nouvel univers (storyboard, planche 5 : idée à confirmer, d'où ce module à part).
 * `size` : demi-largeur de l'œil en part de la demi-hauteur visible à sa profondeur `z`.
 * `hue` : décalage de teinte de l'iris par rapport à la formule (0 = la formule elle-même).
 * Deux cadrages (accueil de la scène, puis contact à droite ou en bas) dans les deux formats.
 */
export const UNIVERSE_EYES: readonly {
  z: number;
  hue: number;
  landscape: { hero: EyeFrame; contact: EyeFrame };
  portrait: { hero: EyeFrame; contact: EyeFrame };
}[] = [
  {
    z: -0.6,
    hue: 0,
    landscape: { hero: [-0.38, 0.22, 0.46], contact: [-0.5, 0.3, 0.4] },
    portrait: { hero: [-0.2, 0.42, 0.3], contact: [-0.34, 0.7, 0.17] },
  },
  {
    z: 0.7,
    hue: 22,
    landscape: { hero: [0.24, -0.12, 0.31], contact: [-0.2, -0.3, 0.28] },
    portrait: { hero: [0.26, -0.04, 0.22], contact: [0.36, 0.6, 0.13] },
  },
  {
    z: -4,
    hue: 150,
    landscape: { hero: [0.72, 0.5, 0.13], contact: [-0.06, 0.74, 0.11] },
    portrait: { hero: [0.56, 0.7, 0.09], contact: [0.66, 0.62, 0.07] },
  },
  {
    z: -5,
    hue: -48,
    landscape: { hero: [-0.86, -0.08, 0.1], contact: [-0.88, -0.62, 0.1] },
    portrait: { hero: [-0.7, -0.14, 0.08], contact: [-0.74, 0.44, 0.06] },
  },
  {
    z: -3,
    hue: 96,
    landscape: { hero: [0.84, -0.4, 0.11], contact: [0.8, -0.46, 0.11] },
    portrait: { hero: [0.7, -0.36, 0.08], contact: [0.06, 0.92, 0.06] },
  },
];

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
  /** Post-traitement : toujours, seulement en sombre, ou jamais. */
  postprocessing: 'always' | 'dark' | 'off';
  multisampling: number;
  /** Occlusion ambiante N8AO (contacts entre objets). */
  ao: boolean;
  auroraScale: number;
  /** Fond remué par le curseur (fluide de l'aurora). */
  smoke: boolean;
  stars: number;
  /** Fumée de la transition T1 (fluide) : résolution de la grille, de la teinture, itérations de pression. */
  fluidSim: number;
  fluidDye: number;
  fluidIterations: number;
  /** Bris de la fiole (T1) : éclats de verre, gouttes de la gerbe de liquide. */
  shards: number;
  sprayDrops: number;
  /** Galaxie : étoiles lointaines (sphère), étoiles proches (parallaxe), grains de poussière. */
  galaxyStars: number;
  tunnelStars: number;
  tunnelDust: number;
  /** Points et étincelles du nouvel univers. */
  universeDust: number;
  /** Variante ballon : gouttes et lambeaux de l'explosion, ShockWave. */
  balloonDrops: number;
  balloonShreds: number;
  shockwave: boolean;
  /** Profondeur de champ des cartes (mise au point sur CONTACT) : jamais sur téléphone. */
  dof: boolean;
  /** Cartes : figurantes, confettis, traînées par carte, largeur d'une case de l'atlas des faces (px). */
  cardsExtras: number;
  cardsConfetti: number;
  cardsTrails: number;
  cardsCell: number;
}

export const QUALITY_PRESETS: Record<QualityTier, QualityPreset> = {
  high: {
    dpr: [1, 2],
    glassSamples: 10,
    glassResolution: undefined,
    bubbles: 72,
    foam: 56,
    vapor: 44,
    postprocessing: 'always',
    multisampling: 4,
    ao: true,
    auroraScale: 0.3,
    smoke: true,
    stars: 1400,
    fluidSim: 128,
    fluidDye: 768,
    fluidIterations: 20,
    shards: 56,
    sprayDrops: 260,
    galaxyStars: 9000,
    tunnelStars: 1600,
    tunnelDust: 700,
    universeDust: 150,
    balloonDrops: 36,
    balloonShreds: 12,
    shockwave: true,
    dof: true,
    cardsExtras: 22,
    cardsConfetti: 40,
    cardsTrails: 2,
    cardsCell: 384,
  },
  medium: {
    dpr: [1, 1.5],
    glassSamples: 6,
    glassResolution: 1024,
    bubbles: 52,
    foam: 36,
    vapor: 28,
    postprocessing: 'always',
    multisampling: 2,
    ao: true,
    auroraScale: 0.25,
    smoke: true,
    stars: 900,
    fluidSim: 112,
    fluidDye: 512,
    fluidIterations: 16,
    shards: 44,
    sprayDrops: 170,
    galaxyStars: 6000,
    tunnelStars: 1100,
    tunnelDust: 500,
    universeDust: 110,
    balloonDrops: 26,
    balloonShreds: 9,
    shockwave: true,
    dof: false,
    cardsExtras: 17,
    cardsConfetti: 28,
    cardsTrails: 1,
    cardsCell: 320,
  },
  low: {
    dpr: [1, 1.25],
    glassSamples: 4,
    glassResolution: 512,
    bubbles: 32,
    foam: 20,
    vapor: 14,
    postprocessing: 'always',
    multisampling: 0,
    ao: false,
    auroraScale: 0.2,
    smoke: false,
    stars: 500,
    fluidSim: 80,
    fluidDye: 320,
    fluidIterations: 12,
    shards: 30,
    sprayDrops: 90,
    galaxyStars: 3000,
    tunnelStars: 600,
    tunnelDust: 280,
    universeDust: 70,
    balloonDrops: 14,
    balloonShreds: 6,
    shockwave: false,
    dof: false,
    cardsExtras: 11,
    cardsConfetti: 16,
    cardsTrails: 0,
    cardsCell: 256,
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
    /** Plongée de la caméra dans le labo (degrés) : la surface du liquide et la lèvre se lisent d'en haut. */
    elevation: 8,
  },
  float: {
    bobAmplitude: 0.045,
    bobSpeed: 0.5,
    swayAmplitude: 0.045,
    swaySpeed: 0.33,
    /** Orientation vers le pointeur (radians) au repos et au survol. */
    lookAtPointer: 0.16,
    hoverLean: 0.22,
  },
  glass: {
    /** Épaisseur de la lentille simulée : faible, la paroi est fine et le liquide se lit sans détour. */
    thickness: 0.1,
    /** 0 = verre cristallin ; toute rugosité étire la réfraction (flou ∝ rugosité^0,33). */
    roughness: 0,
    ior: 1.47,
    chromaticAberration: 0.05,
    anisotropicBlur: 0.02,
    distortion: 0.01,
    distortionScale: 0.5,
    temporalDistortion: 0.02,
    /** Faces arrière réfractées aussi : double paroi lisible, contours intérieurs. */
    backside: true,
    backsideThickness: 0.3,
    envMapIntensity: 1.15,
    clearcoat: 0,
    attenuationColor: '#eef4ff',
    attenuationDistance: 3,
    /** Supplément d'aberration chromatique au survol. */
    hoverAberration: 0.07,
    /** Lèvre roulée du col : rayon de l'anneau, rayon du boudin, hauteur (unités scène). */
    lipRadius: 0.178,
    lipTube: 0.03,
    lipY: 1.362,
    /** Micro-traces sur la paroi (doigts, essuyages, poussières), à peine visibles. */
    traces: 0.7,
  },
  liquid: {
    variant: 'shader' as LiquidVariant,
    /** Rayon du liquide / rayon intérieur du ballon. */
    radiusRatio: 0.978,
    opacity: 0.9,
    fresnelPower: 2.4,
    meniscusWidth: 0.018,
    meniscusIntensity: 0.6,
    /** Surface vue par la tranche (1 : jamais par-dessus, fiole de profil ; 0 : plan horizontal, dessus visible). */
    edgeOn: 1,
    /** Œil un peu sous le plan de la surface (rad) : on en voit le dessous, miroir de réflexion totale (maquette). */
    underView: 0.08,
    /** Filets clairs des plis de vagues vus d'en dessous (regard tangent à la surface). */
    underGlint: 1,
    /** Vagues de profil (part de la houle) : silhouette ondulée de la surface vue par la tranche. */
    profile: 1.2,
    /** Durée de transition de couleur (s). */
    colorDuration: 1.2,
    noiseScale: 3.2,
    noiseStrength: 0.08,
    /**
     * Translucidité (variante A) : densité d'absorption, épaisseur à laquelle la transmittance vaut
     * la couleur du liquide, diffusion interne, reflets du studio sur la surface, lueur en sombre,
     * caustiques sur la paroi du fond, foyer lumineux au fond du ballon, éclat des crêtes.
     */
    density: 1,
    refThickness: 0.75,
    scatter: 0.12,
    envIntensity: 1,
    glow: 1.7,
    caustics: 0.15,
    focus: 1.6,
    specular: 3,
    /** Assombrissement doré du bord du liquide, là où le regard rase la paroi. */
    rim: 1,
    /**
     * Nappe vue d'en haut : part de lumière transmise (le regard plonge vers le fond, plus sombre) et
     * épaisseur traversée retenue (unités scène) : la nappe reste dorée.
     */
    bandShade: 0.9,
    bandDepth: 0.8,
  },
  wobble: {
    /** Fréquence propre (Hz) et taux d'amortissement du ballottement. */
    frequency: 1.45,
    damping: 0.11,
    accelerationGain: 0.085,
    maxTilt: 0.34,
    clickImpulse: 1.6,
    ripple: 0.0008,
    boilRipple: 0.011,
    /** Houle de la surface au repos (grandes vagues lentes, unités scène). */
    swell: 0.03,
  },
  /**
   * Fiole manipulable (étape E, `flask/flaskPhysics.ts`) : corps rigide maison relié à sa pose de
   * flottaison par des ressorts. Masse et inertie unitaires, unités de la scène.
   */
  physics: {
    /** Ressort de position vers la pose de flottaison, et son amortissement. */
    stiffness: 26,
    damping: 3.4,
    /** Laisse élastique : rayon (part de la hauteur d'écran) et raideur au-delà. */
    leash: 0.13,
    leashStiffness: 260,
    /** Rappel de rotation (culbuto) : peu amorti, il dépasse la verticale avant de s'y poser. */
    angularStiffness: 44,
    angularDamping: 1.9,
    /** Pivot sous le centre du ballon : la fiole bascule comme un objet posé. */
    pivot: 0.3,
    /** Saisie : ressort entre le point saisi et le pointeur, force maximale. */
    grabStiffness: 70,
    grabDamping: 7,
    grabMaxForce: 46,
    /** Col : gros couple, peu de translation ; ballon : translation, peu de couple. */
    neckTorque: 1.7,
    ballTorque: 0.35,
    neckForce: 0.35,
    /** Part du couple autour de la verticale (elle ne tourne presque pas sur elle-même). */
    yaw: 0.2,
    /** « Presque tomber » : angle de bascule (rad), creux du rappel juste après, butée (rad, au-delà de l'horizontale). */
    tipAngle: 0.66,
    tipDip: 0.86,
    maxAngle: 1.75,
    /** Au-delà du point de bascule, part du rappel retirée : tenue par le col, elle passe l'horizontale. */
    tipHold: 0.55,
    /** Penchée pour verser, elle se soulève d'autant (le col ne plonge pas vers le sol). */
    pourLift: 0.35,
    /** Vacillement au point de bascule, élan du liquide vers le col. */
    teeter: 2.2,
    surge: 1.4,
    /** Goutte qui perle à la lèvre quand le liquide l'affleure ou vient de couler (rayon, unités scène). */
    dropSize: 0.026,
    /** Secouer en tenant : vitesse du pointeur (px/s) pour compter un aller-retour. */
    shakeSpeed: 700,
    /** Impulsion de rotation d'un clic ou d'un mot (rad/s). */
    impulse: 0.55,
  },
  /**
   * Écoulement par le col : penchée, la fiole garde son volume ; le liquide gagne le col et coule par la lèvre
   * dès que la surface la dépasse (débit selon la hauteur au-dessus de la lèvre), en filet qui se rompt en gouttes
   * et forme une flaque au sol.
   */
  pour: {
    /** Coefficient de débit : section du filet / section immergée de l'ouverture. */
    discharge: 0.6,
    /** Gravité du filet et des gouttes (unités/s², celle de la gerbe de T1). */
    gravity: 6.2,
    /** Épaisseur du filet (facteur sur la section donnée par le débit). */
    width: 1,
    /** Densité apparente du filet : fin, il paraîtrait incolore. */
    density: 6,
    /** Âge (s) où le filet se rompt en gouttes. */
    breakup: 0.3,
    /** Éclaboussures au sol. */
    splash: 1,
    /** Flaque : épaisseur (rayon = √(volume / π / épaisseur)), rayon max, délai avant de sécher (s), séchage (s). */
    puddleDepth: 0.02,
    puddleMax: 0.5,
    puddleDelay: 5,
    puddleLife: 3,
    /** Flaque : teinte du film (épaisseur relative), reflet du studio. */
    puddleTint: 0.35,
    puddleReflect: 1,
    /** Liquide perdu rendu une fois la fiole redressée : délai (s), vitesse. */
    refillDelay: 2.5,
    refill: 0.9,
  },
  bubbles: {
    speed: 0.32,
    size: 0.018,
    /** Part des bulles actives au repos (petites et rares) ; à l'ébullition, toutes montent. */
    rest: 0.07,
    boilSpeed: 1.8,
    foamSize: 0.013,
    /** Mousse au repos (collerette le long de la paroi) ; elle vient avec l'ébullition. */
    restFoam: 0,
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
    /** Respiration des halos : variation de leur rayon (part) et période (s). */
    breath: 0.14,
    breathPeriod: 14,
    scale: 1.35,
    warp: 0.38,
    /** Part de blanc (0–1) et intensité des halos. */
    whiteness: 0.84,
    intensity: 1,
    liquidHalo: 0.5,
    pointerParallax: 0.025,
  },
  smoke: {
    /**
     * Fond remué par le curseur comme une fumée : fluide 2D (grille `sim`, champ de décalage `dye`)
     * dont le champ advecte les coordonnées de l'aurora ; les volutes se referment lentement.
     * Force du geste (1 = suit la vitesse du curseur), rayon de la touche, tourbillons, amortissement
     * de la vitesse, retour au repos des volutes (1/s), ampleur affichée, couleurs ravivées.
     */
    enabled: true,
    force: 0.45,
    radius: 0.3,
    curl: 24,
    velocityDissipation: 0.9,
    relax: 0.4,
    amount: 1,
    wisp: 0.3,
    sim: 128,
    dye: 256,
    iterations: 12,
  },
  caustic: {
    /**
     * Opacité de l'ombre portée, de l'ombre de contact (sous le fond, elle s'efface quand la fiole
     * décolle), intensité de la flaque dorée et de son réseau de lignes.
     */
    opacity: 0.32,
    contact: 0.4,
    strength: 0.8,
    lines: 0.75,
    /** Rayon de l'ombre (unités scène), part floue du bord, écart sous la fiole au plus bas du flottement. */
    radius: 0.62,
    softness: 0.6,
    gap: 0.055,
    speed: 0.55,
    /** Teinte du papier sous la fiole (le filtre doré s'y applique). */
    floor: '#DCD8D2',
  },
  graduations: {
    enabled: true,
    opacity: 0.92,
  },
  /**
   * Jauge de progression (étape E), au choix avec la cliente : A, filet de 1 px au bord droit (toute la
   * page) ; B, le liquide monte sur les graduations de la fiole pendant l'accueil et le manifeste.
   */
  gauge: {
    mode: 'A' as GaugeMode,
    /** A : fondu après le dernier défilement (s). */
    linger: 1.2,
  },
  intro: {
    /** Durée de l'entrée en scène (montée de la fiole puis remplissage). */
    duration: 2.6,
  },
  words: {
    /** Profondeur du plan des mots (derrière le ballon). */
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
    /** Secousse à l'impact d'un ingrédient. */
    splashImpulse: 0.45,
  },
  shatter: {
    /** Surchauffe de la recette complète : tremblement (unités scène), lueur interne du liquide. */
    tremble: 0.006,
    heatGlow: 1.6,
    /** Éclatement : éclair (bloom), secousse de la caméra, onde de choc. */
    flash: 1.4,
    shake: 0.045,
    shock: 0.08,
    /** Gerbe de liquide : taille des gouttes (unités scène). */
    dropSize: 0.026,
    /**
     * Fumée : force des jets (texels de la grille / s), rayon des bouffées (part de l'écran),
     * tourbillons, force des remous tournants (part de `smokeForce`), dissipations, opacité.
     */
    smokeForce: 380,
    smokeRadius: 0.24,
    smokeCurl: 12,
    swirl: 0.55,
    velocityDissipation: 0.22,
    dyeDissipation: 0.05,
    coverage: 1.6,
    /** Fumée claire de départ, ombre de ses parties épaisses ; part de la formule dans sa teinte. */
    smokeLight: '#f2f0f4',
    smokeShade: '#a6a3ad',
    tint: 0.22,
    /** Trou de fumée : tourbillon (rad), zoom (on le traverse), lisière lumineuse. */
    spin: 2.6,
    zoom: 0.9,
    rim: 0.6,
  },
  steps: {
    /**
     * Défilement cranté : durée (s) de la transition qui mène à chaque cran depuis le précédent.
     * Introduction (accueil + manifeste, libre : sert aux liens internes, ex. accueil → manifeste),
     * recette, voyage (T1 : la fiole éclate, la fumée noircit ; puis libre jusqu'aux cartes), contact,
     * pied de page.
     */
    intro: 1.6,
    recipe: 1.8,
    journey: 4.2,
    contact: 2.4,
    footer: 0.8,
    /** Remontée : même transition jouée à l'envers, un peu plus vite. */
    upFactor: 0.85,
    /** Lissage de la molette dans l'introduction (lerp de Lenis, 0.1 ailleurs) : plus bas = plus souple. */
    introLerp: 0.075,
    /** Saut de plusieurs crans (menu, liens) : fondu (s). */
    fade: 0.35,
    /** Molette : cumul avant un cran (px) ; silence qui sépare deux gestes (ms). Toucher : glissé minimal (px). */
    wheelThreshold: 30,
    quietGap: 180,
    swipe: 48,
  },
  tunnel: {
    /**
     * Trajectoire de la caméra (galaxie) : amplitude de l'hélice et sa torsion (rad par unité), phase de
     * départ, regard porté en avant (unités), inertie (amorti du défilement), regard à la souris (rad),
     * inclinaison dans les virages (rad).
     */
    helix: 0.9,
    /** Part de l'amplitude gardée en portrait (champ horizontal étroit). */
    helixPortrait: 0.35,
    twist: 0.11,
    twistPhase: 0.785,
    lookAhead: 7,
    inertia: 3.2,
    mouseLook: 0.055,
    bank: 0.035,
    /** Distance parcourue par écran de défilement, profondeur visible. */
    travel: 5.2,
    depth: 64,
    /**
     * Anneaux : profondeur du premier, espacement, rayon (unités) ; épaisseur (unités) et minimale (px) ;
     * éclat de la ligne discrète et des arcs ; longueur de la traîne d'un arc (rad), décalage d'un anneau
     * à l'autre (rad), rotation (rad/s) ; part de la teinte de la formule.
     */
    firstRing: 4,
    spacing: 4.4,
    ringRadius: 1.95,
    ringWidth: 0.0045,
    ringPixels: 1.1,
    ringBase: 0.09,
    arcIntensity: 7,
    arcLength: 1.0,
    arcStep: 0.95,
    arcSpeed: 0.05,
    formulaTint: 0.25,
    /** Lumière au bout du tunnel (profondeur sur la trajectoire, rayon, intensité). */
    lightAt: 44,
    lightRadius: 2.6,
    lightIntensity: 2.2,
    /**
     * Ciel : bleu nuit, Voie lactée (éclat, demi-largeur en radians, inclinaison à l'écran en degrés,
     * décalage du regard de départ, bulbe décalé le long de la bande), couleur, bandes de poussière.
     */
    sky: '#0A1022',
    milkyWay: 1,
    bandWidth: 0.085,
    bandTilt: 28,
    bandOffset: 0.04,
    bulgeShift: 0.12,
    bandColor: '#5a74c8',
    dustLanes: 0.8,
    /** Étoiles proches (éclat) et scintillement de toutes les étoiles. */
    starsNear: 1,
    twinkle: 0.35,
    /** Poussière : traînée selon la vitesse (s d'exposition), épaisseur (px), éclat. */
    dustExposure: 0.06,
    dustWidth: 1.4,
    dustIntensity: 2.4,
    /**
     * Mots (unités de profondeur devant la caméra) : naissance en vapeur, repos (condensés, échelle 1),
     * début de la traversée (flou, fondu), disparition ; part du chemin vers le centre de l'écran.
     */
    wordsBorn: 3.4,
    wordsRest: 1.9,
    wordsFade: 1.05,
    wordsGone: 0.4,
    wordsCenter: 0.6,
  },
  universe: {
    /** Traits à l'encre (clair) ou au néon (sombre) : épaisseur en unités de l'œil (demi-largeur 1). */
    line: 0.044,
    neon: 2.4,
    halo: 0.45,
    /** Iris : rayon, débattement du regard (horizontal, vertical), vitesse des saccades. */
    iris: 0.4,
    gazeX: 0.42,
    gazeY: 0.2,
    gazeSpeed: 9,
    /** L'œil pivote vers ce qu'il regarde (radians). */
    turn: 0.3,
    /** Clignements : intervalle (s) et part de doubles clignements. */
    blinkMin: 2.2,
    blinkMax: 6.5,
    doubleBlink: 0.2,
    /** Flottaison (part de la taille de l'œil). */
    float: 0.035,
    /** Points et étincelles du décor. */
    dust: 1,
    /** Voile blanc du passage de la lumière (opacité au plus fort). */
    whiteout: 1,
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
  /**
   * Éclairage d'environnement : HDRI de studio (Poly Haven, CC0), fenêtres et bandes (Lightformers)
   * pour les reflets nets, drapeaux noirs pour les bords sombres du verre. `hdri` : intensité du
   * studio, `turn` : rotation (tours), `lights` : intensité des Lightformers.
   */
  environment: {
    hdri: 0.35,
    turn: 0,
    lights: 1,
    /** Fenêtres à carreaux (reflets nets) et opacité des drapeaux noirs (bords sombres du verre). */
    windows: 10,
    flags: 1,
    /** Intensité de l'environnement sur les matériaux PBR. */
    intensity: 1,
  },
  /**
   * Post-traitement commun. Tone mapping : Neutral (Khronos PBR, couleurs produit fidèles) mélangé
   * à un filmique (`filmic` par univers) : AgX ou ACES (`aces` à 1). Grain fin partagé, aberration
   * chromatique légère sur les bords, occlusion ambiante N8AO.
   */
  post: {
    aces: 0,
    grain: 0.034,
    /** Images par seconde du grain (il « vit » sans scintiller). */
    grainRate: 24,
    /** Décalage des canaux sur les bords (part de l'écran) et rayon sans aberration. */
    aberration: 0.0009,
    aberrationStart: 0.42,
    aoIntensity: 1.6,
    aoRadius: 0.32,
    aoFalloff: 0.55,
    /** T2 : surexposition à la sortie du tunnel (gain d'exposition au plus fort de la ruée). */
    overexpose: 2.2,
    /**
     * Profondeur de champ des cartes (qualité haute) : force, taille du bokeh et plage nette (unités de
     * la scène) autour du plan du mot ; les cartes qui volent devant ou derrière sont floues.
     */
    dof: 1,
    dofBokeh: 3.4,
    dofRange: 0.7,
  },
  // Étalonnage par univers (mêlé selon le parcours, cf. lib/journey.ts). exposure, filmic (0 Neutral
  // → 1 AgX/ACES), contrast et saturation (autour de 1), temperature / tint (-1 → 1, froid → chaud,
  // vert → magenta), lift (noirs relevés), teintes des ombres et des hautes lumières (split toning).
  gradeLabo: {
    exposure: 1.02,
    filmic: 0,
    contrast: 1.05,
    saturation: 1.05,
    temperature: 0,
    tint: 0.02,
    lift: 0.012,
    shadows: '#6b5fb0',
    shadowAmount: 0.05,
    highlights: '#ffe7cf',
    highlightAmount: 0.04,
  },
  gradeGalaxy: {
    exposure: 1.1,
    filmic: 0.85,
    contrast: 1.08,
    saturation: 1.12,
    temperature: -0.12,
    tint: 0.04,
    lift: 0.004,
    shadows: '#1b2a78',
    shadowAmount: 0.09,
    highlights: '#ffd6f0',
    highlightAmount: 0.03,
  },
  gradeBalloon: {
    exposure: 1.02,
    filmic: 0,
    contrast: 1.06,
    saturation: 1.06,
    temperature: 0.05,
    tint: 0.06,
    lift: 0.012,
    shadows: '#7a5aa6',
    shadowAmount: 0.05,
    highlights: '#fff0ec',
    highlightAmount: 0.04,
  },
  gradeCards: {
    exposure: 1.02,
    filmic: 0.1,
    contrast: 1.07,
    saturation: 1.05,
    temperature: -0.02,
    tint: 0.05,
    lift: 0.01,
    shadows: '#5f52b0',
    shadowAmount: 0.07,
    highlights: '#fff3e2',
    highlightAmount: 0.03,
  },
  // Aurora par univers (maquettes v2) : fond de studio (haut, bas), trois grands halos (rose en haut
  // à gauche, vert acide à droite, lavande en bas à droite) et un accent discret en bas à gauche.
  // `amount` : force des halos.
  auroraLabo: {
    top: '#efebee',
    bottom: '#dcdadd',
    a: '#df7fb0',
    b: '#e2f39a',
    c: '#b6a8e6',
    d: '#e6dfe8',
    amount: 1,
  },
  auroraBalloon: {
    top: '#ece7ee',
    bottom: '#d6d2d8',
    a: '#d77ab2',
    b: '#eefa9e',
    c: '#b3a6dc',
    d: '#f0c4cf',
    amount: 1.05,
  },
  auroraCards: {
    top: '#e3dcf0',
    bottom: '#d9d2e6',
    a: '#eaa2d0',
    b: '#e6f5a0',
    c: '#a9a0dc',
    d: '#d7c6f2',
    amount: 1.1,
  },
  /** Variante « ballon » du contact (voir variants/balloon/balloon.config.ts). */
  balloon: { ...BALLOON_DEFAULTS },
  cards: { ...CARDS_DEFAULTS },
  debug: {
    fitSphere: false,
  },
};

export type Tuning = typeof TUNING_DEFAULTS;
