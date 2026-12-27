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

/**
 * Éléments isolables par `?focus=` (`page` = tout). `pastilles` : banc d'essai des pastilles de la
 * formule, posées d'emblée sur l'accueil (seule, avec tout l'accueil derrière ; avec d'autres parties,
 * sur celles-là seulement).
 */
export const FOCUS_PARTS = ['fond', 'typo', 'bouton', 'fiole', 'pastilles'] as const;
export type FocusPart = (typeof FOCUS_PARTS)[number];

/** Fond de page (maquette : #FEFEFE). */
export const PAGE_BG = '#FEFEFE';

/** Mode clair / sombre choisi à l'interrupteur de l'en-tête (`theme.ts`), gardé entre les visites. */
export const THEME_KEY = 'bz-theme';

/**
 * Curseur pendant qu'on tient une pastille de la formule : main fermée (demandé le 2026-12-25) ; faux :
 * les verbes animés « Glisser » puis « Verser » au-dessus de la fiole (code gardé, `bizarre.css`).
 */
export const CURSOR_GRAB_HAND = true;

/** Caméra de la scène (la fiole est à z = 0). */
export const CAMERA = { fov: 30, z: 10 } as const;

/**
 * Mot géant BIZARRE, dans la scène WebGL (réfracté par la fiole). Texture canvas 2D en résolution
 * de l'écran, régénérée au redimensionnement.
 */
export const WORD = {
  text: 'BIZARRE',
  // Ratfern Heavy, la police des maquettes (cdnfonts, chargée par le layout ; licence commerciale à acheter
  // avant la mise en ligne, demandé le 2026-12-25) ; Unbounded si elle ne vient pas
  family: '"Ratfern", "Unbounded Variable", sans-serif',
  weight: 850,
  /** Interlettrage, en em : BIZARRE aux proportions de la maquette (largeur / capitales 5,84). */
  tracking: -0.009,
  /** Encre du mot dans la maquette (px) : bords gauche / droit, haut des capitales, ligne de base. */
  box: { left: 187, right: 1560, capTop: 429, baseline: 664 },
  /**
   * `box` : proportions du mot de la maquette (étirement vertical résiduel, presque nul en Ratfern) ;
   * `width` : proportions propres de la police, calée sur la largeur.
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
 * Manifeste (provisoire, mots et phrases de l'accueil) : chaque mot monte du bas de l'écran, ralentit
 * à la place de BIZARRE (derrière la fiole, qui le montre au travers de son verre), puis repart vers
 * le haut ; la fiole prend son coloris. Police et dégradé du mot BIZARRE. `mark` : son étape dans le
 * repère de gauche (timeline du manifeste, après EXPE. 001 pour BIZARRE ; demandé le 2026-12-25).
 */
export const MANIFESTO_WORDS: ReadonlyArray<{ text: string; color: ColorKey; line: string; mark: string }> = [
  { text: 'CRÉATIF', color: 'lilas', line: 'Des idées qui pétillent, jamais des formules toutes faites.', mark: 'Création' },
  { text: 'ENGAGÉ', color: 'jaune', line: 'Des marques qui prennent position, et le temps de bien faire.', mark: 'Engagement' },
  { text: 'CURIEUX', color: 'bleu', line: 'On teste, on mesure, on recommence : c’est ça, un labo.', mark: 'Curiosité' },
  { text: 'AUDACIEUX', color: 'noir', line: 'Les mélanges improbables donnent les plus belles réactions.', mark: 'Audace' },
];

/** Étape de la formule (pastilles) dans le repère de gauche, après Audace (demandé le 2026-12-25). */
export const RECIPE_MARK = 'Mélangez';

/**
 * Fin de la page (provisoire) : la fiole monte en pression au défilement (consigne `pressure`), éclate,
 * et le liquide répandu à la place de son ombre forme un mot géant (mêmes lettres que le manifeste),
 * légende `line` dessous.
 */
export const FINAL_WORD = {
  text: 'EURÊKA',
  line: 'Votre formule a réagi. On en parle ?',
  pressure: 'Ça monte en pression…',
} as const;

/**
 * Tunnel (provisoire : les métiers du tunnel de l'accueil), après le zoom dans le trou du R du mot final.
 * `at` : défilement (écrans depuis l'entrée du tunnel) auquel la caméra passe le mot.
 */
export const TUNNEL_WORDS = [
  { text: 'Stratégie', note: 'Positionnement, plateforme de marque', at: 0.75 },
  { text: 'Identité', note: 'Logo, typographie, couleurs', at: 1.3 },
  { text: 'Sites web', note: 'Expériences immersives', at: 1.85 },
  { text: 'Motion', note: 'Animation, vidéo, 3D', at: 2.4 },
  { text: 'Réseaux sociaux', note: 'Ligne éditoriale, community', at: 2.95 },
  { text: 'Contenus', note: 'Photo, rédaction, podcasts', at: 3.5 },
  { text: 'Événements', note: 'Lancements, scénographie', at: 4.05 },
] as const;

/**
 * Verre du bouton selon le coloris (mesuré sur les maquettes) : part de la teinte réglée (`button.tint`),
 * voile gris, bande sous le bord (accent → ton clair, puis vers le blanc). Le noir garde un verre
 * presque blanc et une bande bleu-gris ; le jaune, un verre gris-vert. `glowWhite` : lueur du survol éclaircie
 * vers le blanc (le bleu nuit du noir ferait une tache sombre). Bouton (verre relevé sur la maquette
 * bleue, `glass.constants.ts`) : part de l'accent et du ton clair dans la pilule (`inner`), autour
 * (`outer` : bande et halo proche), puis halo lointain au-dessus et au-dessous (× `above`, `below`).
 */
export interface GlassTone {
  tint: number;
  shade: number;
  bandMix: number;
  bandLift: number;
  glowWhite: number;
  inner: number;
  outer: number;
  above: number;
  below: number;
}

export const GLASS_BY_COLOR: Record<ColorKey, GlassTone> = {
  jaune: { tint: 0.3, shade: 0.07, bandMix: 0, bandLift: 0, glowWhite: 0.45, inner: 0.55, outer: 1, above: 0.8, below: 0.6 },
  lilas: { tint: 1, shade: 0.02, bandMix: 0, bandLift: 0.3, glowWhite: 0.45, inner: 0.95, outer: 1.06, above: 1.25, below: 0.64 },
  bleu: { tint: 1, shade: 0, bandMix: 0.35, bandLift: 0, glowWhite: 0.45, inner: 1, outer: 1, above: 1, below: 1 },
  noir: { tint: 0.05, shade: 0.015, bandMix: 1, bandLift: 0.2, glowWhite: 0.9, inner: 0.45, outer: 0.65, above: 1.3, below: 0.74 },
};

/**
 * Liquide et mousse de la fiole par coloris (relevés sur les maquettes, en fondu au changement de
 * coloris) : blanchiment du fond (× `liquid.whiten`), avance de la rampe (part de la profondeur), mousse
 * éclaircie vers le blanc (0 à 1).
 */
export interface LiquidTone {
  whiten: number;
  shift: number;
  foam: number;
}

export const LIQUID_BY_COLOR: Record<ColorKey, LiquidTone> = {
  jaune: { whiten: 1.6, shift: 0.05, foam: 0.3 },
  lilas: { whiten: 1.9, shift: 0.2, foam: 0.45 },
  bleu: { whiten: 1, shift: 0, foam: 0 },
  noir: { whiten: 1.7, shift: 0.12, foam: 0.55 },
};

/** Teinte complète d'un liquide : tons (comme un coloris), verre du bouton, liquide et mousse. */
export interface Tincture {
  tones: Pick<Coloris, 'accent' | 'dark' | 'mid' | 'light'>;
  glass: GlassTone;
  liquid: LiquidTone;
}

const colorway = (key: ColorKey): Tincture => ({ tones: PALETTE[key], glass: GLASS_BY_COLOR[key], liquid: LIQUID_BY_COLOR[key] });

export type IngredientId = 'ux' | 'ui' | 'seo' | 'js' | 'html';

/**
 * Formule (après le manifeste, provisoire) : pastilles en verre, chacune de sa couleur, à glisser dans
 * la fiole ; le liquide prend le mélange (OKLCH) de celles qui y sont. Trois reprennent un coloris de
 * la maquette (UI lilas, SEO bleu, JS jaune), deux sont propres à la formule (UX turquoise, HTML
 * orange, réglés comme le lilas).
 */
export const INGREDIENTS: ReadonlyArray<{ id: IngredientId; label: string; name: string } & Tincture> = [
  {
    id: 'ux',
    label: 'UX',
    name: 'Expérience utilisateur',
    tones: { accent: '#14D8C4', dark: '#008C80', mid: '#00BBAA', light: '#5CF0E0' },
    glass: { tint: 0.9, shade: 0.02, bandMix: 0.25, bandLift: 0.1, glowWhite: 0.45, inner: 1, outer: 1, above: 1, below: 1 },
    liquid: { whiten: 1.5, shift: 0.08, foam: 0.35 },
  },
  { id: 'ui', label: 'UI', name: 'Interface', ...colorway('lilas') },
  { id: 'seo', label: 'SEO', name: 'Référencement', ...colorway('bleu') },
  { id: 'js', label: 'JS', name: 'JavaScript', ...colorway('jaune') },
  {
    id: 'html',
    label: 'HTML',
    name: 'HTML',
    tones: { accent: '#FF6A1A', dark: '#C23800', mid: '#F25807', light: '#FF9A47' },
    glass: { tint: 0.85, shade: 0.02, bandMix: 0.15, bandLift: 0.1, glowWhite: 0.45, inner: 1, outer: 1, above: 1, below: 1 },
    liquid: { whiten: 1.5, shift: 0.08, foam: 0.35 },
  },
];

/** Fiole vide à l'entrée de la formule : eau claire (la couleur ne vient que des pastilles). */
export const WATER: Tincture = {
  tones: { accent: '#A9C3D9', dark: '#7C93A8', mid: '#A7BCCD', light: '#D9E5EE' },
  glass: { tint: 0.35, shade: 0.01, bandMix: 0.6, bandLift: 0.35, glowWhite: 0.8, inner: 1, outer: 1, above: 1, below: 1 },
  liquid: { whiten: 1.9, shift: 0.15, foam: 0.6 },
};

export type QualityTier = 'low' | 'medium' | 'high';

/**
 * Qualité : détectée au chargement (téléphone : medium), baissée d'un cran quand les images ralentissent
 * (PerformanceMonitor), réglable en ?debug. Résolution du canvas (`dpr` : bornes), fluide du curseur ;
 * bulles (part dessinée) dans FlaskBubbles, dispersion coupée en basse qualité (fiole). Tunnel de la fin :
 * étoiles lointaines et proches, grains de poussière, résolution de son rendu (px par px CSS, au plus).
 * Gouttes de verre de la formule : prises de la dispersion (une lecture de la scène par longueur d'onde).
 */
export const BZ_QUALITY: Record<
  QualityTier,
  {
    dpr: [number, number];
    fluid: boolean;
    sim: number;
    dye: number;
    iterations: number;
    stars: number;
    nearStars: number;
    dust: number;
    tunnelDpr: number;
    glassTaps: number;
    asteroids: number;
    /** Pas des rayons du trou noir du demi-tour (tunnel de la fin). */
    holeSteps: number;
    /** Cartes du contact : qui flottent (hors des sept du mot), dont au premier plan ; échelle des atlas. */
    cards: number;
    cardsFront: number;
    cardAtlas: number;
  }
> = {
  high: { dpr: [1, 2], fluid: true, sim: 128, dye: 256, iterations: 10, stars: 9000, nearStars: 1600, dust: 700, tunnelDpr: 1.5, glassTaps: 10, asteroids: 90, holeSteps: 150, cards: 24, cardsFront: 3, cardAtlas: 1 },
  medium: { dpr: [1, 2], fluid: true, sim: 128, dye: 192, iterations: 8, stars: 6000, nearStars: 1100, dust: 500, tunnelDpr: 1.25, glassTaps: 6, asteroids: 60, holeSteps: 110, cards: 18, cardsFront: 2, cardAtlas: 1 },
  low: { dpr: [1, 1.5], fluid: true, sim: 128, dye: 128, iterations: 6, stars: 3000, nearStars: 600, dust: 300, tunnelDpr: 1, glassTaps: 4, asteroids: 32, holeSteps: 70, cards: 12, cardsFront: 1, cardAtlas: 0.75 },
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
     * Bouton « Explorer le lab » : verre relevé sur la maquette (`npm run bizarre:glass`), rejoué avec le
     * coloris ; part de l'accent et du ton clair dans la pilule et autour (× `GLASS_BY_COLOR`), part du
     * fond vu au travers (0 : papier, la maquette ; 1 : trame et traînée telles quelles) et son flou (px :
     * les points de la trame, étirés par le biseau, feraient des stries).
     */
    inner: 1,
    outer: 1,
    see: 0.85,
    seeBlur: 7,
    /** Biseau (px), réfraction du fond au bord (px, positive = loupe), dispersion (part de la réfraction). */
    bevel: 18,
    refraction: 16,
    dispersion: 0.14,
    /** Reflets des biseaux. */
    specular: 0.95,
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
  astre: {
    /**
     * Interrupteur clair / sombre (`dom/ThemeToggle.tsx`, `canvas/Astre.tsx`). Arrivée (2026-12-27, demandé : il
     * ne paraît qu'une fois dessiné, en tombant à sa place) : `arriveDelay` s après `ready` (fondu du canvas), il
     * tombe d'au-dessus de l'écran (`arriveGravity` px / s², moindre si la chute durait moins de `arriveTime` s :
     * l'en-tête est tout près du haut) sur un appui mou (pulsation `arriveFloor` rad/s, restitution
     * `arriveBounce`, moindre si le rebond dépassait `arriveHop` de sa taille).
     */
    arriveDelay: 0.5,
    arriveGravity: 1500,
    arriveTime: 0.45,
    arriveFloor: 90,
    arriveBounce: 0.25,
    arriveHop: 0.4,
    /**
     * Bascule (2026-12-27, demandé : la lune tombe du haut de l'écran devant le soleil, puis au retour le soleil
     * devant elle). Vers la nuit : `moonLead` s, la lune tombe d'au-dessus de l'écran, puis `night`
     * s jusqu'à la nuit (couronne, soleil éteint, phases de la lune). Vers le jour : après `sunLead` s, le soleil
     * tombe devant la lune (elle s'éclaire par le haut à son approche), puis `day` s : elle s'efface derrière lui,
     * sur place. Chute : `dropGravity` px / s², posé en s'enfonçant au plus de `dropGive`
     * de son rayon (amortissement critique, pulsation au moins `dropCatch` rad/s). Un clic en route : à rebours.
     */
    moonLead: 0.06,
    sunLead: 0.06,
    dropGravity: 2600,
    dropGive: 0.2,
    dropCatch: 20,
    night: 1.5,
    day: 0.8,
    /** Rotation du soleil (× celle du modèle : cœur et coquille, `ASTRES.sun`). */
    spin: 0.35,
    /** Part de la coquille du soleil (bouillonnement), cœur chauffé à blanc. */
    shell: 0.55,
    hot: 0.45,
    /** Éblouissement du soleil (jour), couronne dorée de l'éclipse, lumière de la lune. */
    glare: 1,
    corona: 1,
    moonLight: 1.6,
    /** Survol : grossissement ; appui : réduction. */
    hoverScale: 0.07,
    pressScale: 0.06,
    /** Netteté des textures (décalage du niveau de mip, négatif : plus net). */
    lodBias: -0.25,
  },
  dark: {
    /**
     * Mode sombre (2026-12-27, demandé : look « Encre », papier et encre inversés ; la page passe au noir pendant
     * l'éclipse de l'interrupteur, `themeRuntime.dark`). Papier, points de base, points des amas, encre des mots
     * géants (dégradé : `word` en haut, le papier au pied des capitales). Gardés alignés avec `--bz-bg` /
     * `--bz-ink` de `html[data-bz-dark]` (bizarre.css).
     */
    paper: '#0e0e12',
    base: '#3b3c44',
    ink: '#ecece8',
    word: '#ecece8',
    /** Fiole sur le noir : buée (teinte, forces : × celles de `flaskGlass`), anneau gris, voile du col. */
    fogColor: '#2c2e36',
    fog: 0.75,
    ringColor: '#9ea7ba',
    neckGray: '#24262d',
    neckFog: 0.8,
    /** Sol : l'ombre de contact s'efface, la lueur grandit (× celles de `ground`). */
    shadow: 0,
    glow: 1.1,
    glowWidth: 0.85,
    glowHeight: 1.5,
    /**
     * Liquide d'EURÊKA fluorescent (2026-12-27, demandé) : il rend en lumière de sa couleur (`uNeon` : teinte du
     * ton moyen, saturée et claire, `neonLight`) ce qu'il absorbe (`fluo`, profondeur `fluoDepth` par px de
     * maquette d'épaisseur ; cœur blanchi là où il est épais), lisière qui s'allume en rasant (`fluoEdge`), halo
     * de sa couleur autour (`halo`, rayon `haloRadius` px de maquette), reflets de la pièce sombre (`room` × le
     * studio ; fenêtres et éclat gardés), brume teintée (`mist`).
     */
    neonLight: 0.62,
    fluo: 1.1,
    fluoDepth: 0.22,
    fluoEdge: 0.7,
    halo: 0.85,
    haloRadius: 26,
    room: 0.2,
    mist: 0.6,
  },
  flask: {
    /**
     * Pose de la fiole : col incliné dans le plan de l'écran (°, vers la droite) et vers l'objectif (°,
     * on voit l'ouverture). Taille : multiplie le rayon du ballon de la mise en page.
     */
    tilt: 25,
    lean: 22,
    size: 1,
    /** Col (allongement, échelle radiale) et lèvre roulée (rayon, épaisseur, hauteur ; unités du modèle). */
    neckLength: 0.85,
    neckWidth: 0.78,
    lipRadius: 0.178,
    lipTube: 0.045,
    lipY: 1.37,
    /** Niveau du liquide : hauteur de la surface au-dessus du centre du ballon (unités du modèle). */
    level: -0.035,
  },
  flaskGlass: {
    /** Paroi : rayon intérieur du ballon / rayon extérieur (bande de verre de la silhouette). */
    wall: 0.955,
    /**
     * Vue à travers la partie vide (comme la maquette, pas une loupe) : fond réduit (px de fond par px
     * d'écran, en x et en y), décalé (rayons, depuis le centre du ballon), plus serré vers les bords
     * (courbure) ; dispersion (part de l'échelle). Ajusté sur les lettres de la maquette bleue.
     */
    airScale: 1.75,
    airScaleY: 1.9,
    airShiftX: 0.28,
    airShiftY: 0.66,
    airCurve: 0,
    /** Lentille du bord : contre la paroi, le fond se resserre encore (le verre épais vu en biais). */
    edgeWarp: 0.25,
    dispersion: 0.015,
    /**
     * Buée de la partie vide : voile en haut, près de la surface et sur les côtés (0 à 1), flou du
     * fond (px), teinte.
     */
    fog: 0.65,
    fogLow: 0.25,
    fogSide: 0.85,
    fogBlur: 7,
    fogColor: '#e0e1e4',
    /** Contre la paroi : anneau gris (force, teinte), arcs blancs des fenêtres (force). */
    ring: 0.75,
    ringColor: '#7a8292',
    arcs: 1,
    /**
     * Col : voile du fond vu au travers (teinte, part), réfraction du tube (part du rayon du ballon,
     * vers les bords), reflets verticaux (force).
     */
    neckGray: '#e2e3e6',
    neckFog: 0.55,
    neckRefract: 0.12,
    streaks: 1,
    /** Bords : filet saturé, teinte de la bande et du liseré, filet blanc (0 à 1). */
    edgeLine: 1,
    bandTint: 1,
    bandLine: 0.9,
    /**
     * Reflets des sources du studio : force globale, réflectance de face, fenêtres à croisillons
     * (grande en haut à gauche, petite en haut à droite ; demi-largeur des barres), bande, éclats brisés
     * le long de la silhouette.
     */
    reflect: 1,
    f0: 0.04,
    window: 9,
    window2: 6,
    mullion: 0.025,
    strip: 0,
    glint: 1.5,
  },
  liquid: {
    /**
     * Rampe de la surface au fond (profondeur 0 à 1) : sous la mousse, le ton sombre assombri (`deep`),
     * puis sombre, moyen, clair et presque blanc aux profondeurs `rampDark`… `rampWhite` ; blanc mêlé
     * au ton clair (`whiten`).
     */
    deep: 0.3,
    rampDark: 0.2,
    rampMid: 0.5,
    rampLight: 0.7,
    rampWhite: 0.98,
    whiten: 0.35,
    /** Flancs lumineux (force, part de blanc), anneau sombre contre la paroi, part du fond vue au travers. */
    side: 1,
    sideWhite: 0.15,
    edgeDark: 0.85,
    see: 0,
  },
  bubbles: {
    /**
     * Nombre (qualité haute ; moins en moyenne et basse) : mousse, amas sous la mousse, colonne,
     * éparses, gouttes au-dessus de la mousse. Tailles (rayon, unités du modèle) : mousse et amas,
     * colonne ; hauteur de la mousse ; demi-largeur de la colonne en haut, part au fond (cône).
     */
    foam: 260,
    cluster: 34,
    column: 60,
    scatter: 40,
    spray: 12,
    foamSize: 0.042,
    columnSize: 0.034,
    foamHeight: 0.075,
    columnSpread: 0.16,
    cone: 0.8,
    /** Gerbe du clic : bulles qui montent du fond, gouttes projetées au-dessus de la mousse. */
    burst: 64,
    burstSpray: 18,
    /** Pétillement : micro-bulles qui naissent et crèvent vite sur le dessus de la mousse. */
    fizz: 70,
    /** Vitesse de l'animation, frémissement de la mousse. */
    speed: 1,
    jiggle: 1,
    /**
     * Cycle de vie (animées) : durée de vie moyenne d'une bulle de mousse (s ; trajet des amas × 0,5,
     * pétillement × 0,22), durée de l'éclatement (s) ; la mousse s'écarte du centre vers la paroi
     * (`flow` : part du rayon sur une vie) et ondule d'un bloc (`heave` : amplitude, unités du modèle).
     */
    life: 4.5,
    popTime: 0.22,
    flow: 0.25,
    heave: 0.006,
    /**
     * Aspect (bulles « venimeuses ») : déformation du contour (bosses qui ondulent, bas qui pend ; 0 :
     * rondes), gel coloré de la mousse (épaisseur), traits noirs côté ombre, reflets blancs, intérieur
     * des bulles sous la surface et de la mousse.
     */
    deform: 0.32,
    film: 0.85,
    outline: 1,
    rimLight: 1,
    inner: 0.35,
    foamInner: 0.75,
  },
  ground: {
    /** Lueur au sol (couleur du liquide) : force, demi-largeur et demi-hauteur (rayons du ballon). */
    glow: 0.85,
    glowWidth: 0.9,
    glowHeight: 0.13,
    /** Centre : sous le bas du ballon (rayons), décalage horizontal (rayons). */
    glowY: 0.12,
    glowX: -0.12,
    /** Ombre de contact (ton sombre) : force, demi-largeur, demi-hauteur (rayons). */
    shadow: 0.3,
    shadowWidth: 0.35,
    shadowHeight: 0.07,
    /** Respiration avec la flottaison : l'ombre pâlit et s'étale quand la fiole monte (par rayon). */
    shadowLift: 3,
    glowLift: 0.8,
  },
  motion: {
    /**
     * Flottaison (bruit organique) : montée et dérive (rayons du ballon), balancement (°), vitesses ;
     * part gardée en mouvement réduit.
     */
    bob: 0.045,
    drift: 0.018,
    sway: 2.2,
    bobSpeed: 0.5,
    swaySpeed: 0.33,
    reduced: 0.25,
    /**
     * Contact du pointeur : inclinaison ajoutée (°) pointeur au bord gauche / droit de la fiole (2026-12-25,
     * demandé : elle penche d'un côté comme de l'autre, presque à verser ; col à ±86° de la verticale, où
     * le liquide affleure la lèvre), courbe (douce près du centre), dépassement permis aux bords (°) ;
     * ressort (raideur, amortissement : dépassement), retour plus amorti ; pivot sous le centre du ballon
     * (rayons).
     */
    hoverLeft: -111,
    hoverRight: 61,
    hoverCurve: 1.3,
    hoverOver: 3,
    stiffness: 42,
    damping: 5.2,
    returnDamping: 6.5,
    pivot: 0.2,
    /**
     * Ballottement : la surface penche dans le plan de l'écran, oscillateur (fréquence en Hz,
     * amortissement en part du critique) poussé par l'accélération angulaire de la fiole ; pente
     * maximale (°), glissement de la mousse ; la surface reste sous la lèvre (marge, unités du modèle).
     */
    sloshFreq: 1.25,
    sloshDamping: 0.12,
    sloshGain: 0.9,
    sloshMax: 24,
    foamSlide: 0.3,
    lipMargin: 0.015,
    /**
     * Liquide qui gagne le col quand la fiole penche presque à verser : la lèvre à moins de `creep`
     * (unités du modèle) au-dessus de la surface, il coule dans le col jusqu'à elle, en `creepLag` s.
     */
    creep: 0.25,
    creepLag: 0.22,
    /**
     * Goutte qui perle à la lèvre quand le liquide l'affleure : rayon (modèle), écart, tenue (s) ; pleine
     * depuis `dropDetach` s, elle se détache et tombe (`dropFall` rayons / s², au ralenti comme
     * l'éclatement), une autre perle aussitôt.
     */
    drop: 0.034,
    dropGap: 0.05,
    dropHold: 1.4,
    dropDetach: 0.45,
    dropFall: 14,
    /**
     * Clic (coloris suivant) : secousse (°, Hz, constante de temps en s, part transmise au liquide),
     * gerbe (durée, accélération des bulles).
     */
    shake: 6,
    shakeFreq: 6.5,
    shakeDecay: 0.2,
    shakeSlosh: 0.12,
    burstTime: 1.8,
    burstBoost: 2.5,
    /**
     * Arrivée (2026-12-26, demandé : la fiole tombe d'en haut une fois prête, animation douce) : elle attend
     * au-dessus de l'écran `arriveDelay` s (fondu du canvas, premières images au GPU), puis tombe au ralenti
     * (`arriveGravity` rayons / s²), penchée de `arriveTilt` ° (rotation `arriveSpin` °/s en l'air) ; appui
     * mou sous sa place (pulsation `arriveFloor` rad/s, restitution `arriveBounce`) ; posée, son ballon rond
     * la fait osciller comme un culbuto (`arriveRock` Hz, amortissement `arriveRockDamping` en part du
     * critique) en roulant (`arriveRoll` rayons par radian), redressée d'un coup au contact (`arriveKick`) ;
     * part de l'accélération angulaire transmise au liquide (`arriveSlosh`).
     */
    arriveDelay: 0.3,
    arriveGravity: 14,
    arriveTilt: -14,
    arriveSpin: 8,
    arriveFloor: 60,
    arriveBounce: 0.2,
    arriveRock: 1.05,
    arriveRockDamping: 0.18,
    arriveRoll: 0.5,
    arriveKick: 0.25,
    arriveSlosh: 0.7,
  },
  manifesto: {
    /**
     * Chronologie, en hauteurs d'écran de défilement : premier mot posé (à la place de BIZARRE), écart
     * entre deux mots posés (assez pour que le mot suivant n'atteigne la légende qu'une fois partie avec
     * son mot : 1,55 laisse au moins 20 px, de 390 × 760 à 2560 × 1080), demi-trajet d'un mot (du bas
     * de l'écran à sa place). Vitesse à la pose (part de la vitesse moyenne : le mot ralentit derrière la
     * fiole sans s'arrêter).
     */
    first: 1.15,
    step: 1.55,
    travel: 0.85,
    hold: 0.2,
    /**
     * Formule, après le dernier mot (qui sort par le haut au bout d'un demi-trajet) : pastilles en place
     * à ce défilement après sa pose (fin de la page), parues sur la plage qui précède (écrans).
     */
    recipeAt: 1.05,
    recipeIn: 0.42,
    /**
     * Fin : montée en pression de la fiole, après un temps sur la formule (écrans après ses pastilles en
     * place), sur `pressureSpan` écrans ; elle éclate au bout, puis `burstTail` écrans jusqu'à la fin de
     * la page (le mot liquide).
     */
    pressureFrom: 0.45,
    pressureSpan: 1.1,
    burstTail: 0.6,
    /**
     * Résistance avant l'éclatement : à partir de cette part de la pression (= `burst.crackFrom`, les
     * fêlures), la fin de la montée est allongée de `resistSpan` écrans et avance de moins en moins vite
     * (`resistHard` : e^k fois plus lente au bout) ; arrêté avant l'éclatement, on est repoussé vers le
     * haut (`burst.pushBack`).
     */
    resistFrom: 0.55,
    resistSpan: 1.2,
    resistHard: 2,
    /**
     * Départ de BIZARRE : phase de son trajet en haut de la page (0 : il partirait au ralenti, comme un
     * mot posé ; plus : il part tout de suite). Accroche et bouton s'effacent sur place (comme les
     * légendes) entre ces deux phases du défilement (part du demi-trajet).
     */
    heroStart: 0.3,
    heroFadeFrom: 0.04,
    heroFadeTo: 0.42,
    /** Plus grande largeur d'un mot (part de l'écran) : un mot plus long que BIZARRE rapetisse. */
    maxWidth: 0.9,
    /** Lissage du défilement (1/s ; toucher : plus vif, le geste natif a déjà son inertie). */
    smooth: 9,
    smoothTouch: 16,
    /** Bouton « Explorer le lab » : durée du défilement doux jusqu'au premier mot posé (s). */
    glide: 1.7,
    /**
     * Navigation (WORK, AGENCE, CONTACT de l'en-tête) : défilement doux de `navBase` s plus `navPerScreen` s
     * par écran parcouru, au plus `navMax` s.
     */
    navBase: 0.9,
    navPerScreen: 0.09,
    navMax: 3.2,
    /**
     * Légende : avance de son apparition sur la pose (part du demi-trajet ; elle part avec les lettres
     * du mot, quand elles passent le haut de l'écran), montée en paraissant et en partant (px).
     */
    caption: 0.32,
    captionRise: 14,
    /**
     * Fiole : secousse et gerbe à chaque changement de mot (attente minimale entre deux, s),
     * soulèvement selon la vitesse du défilement (rayons par écran / s, borné).
     */
    kick: true,
    kickGap: 0.6,
    lift: 0.05,
    liftMax: 0.06,
    /**
     * Liquide : lentille du ballon plein (le fond y paraît renversé et agrandi), une fois l'accueil
     * quitté : part du fond assombrissant le liquide, champ vu au travers (rayons), flou (px).
     */
    see: 0.4,
    lens: 1.2,
    lensBlur: 1.5,
  },
  recipe: {
    /**
     * Pastilles (gouttes de verre, `droplets`), dispersées autour de la fiole : diamètre (px de maquette,
     * × --s, borné à `sizeMin` → `sizeMax` px et à 14 % de la hauteur ; portrait : part de la largeur, au
     * plus 10 % de la hauteur), écart minimal à la fiole, à la consigne et entre elles (px de maquette ;
     * jamais moins que la moitié de `droplets.fuse` + 6 : au repos, elles ne fusionnent pas), corps du
     * texte (au diamètre `size`).
     */
    size: 100,
    sizeMin: 96,
    sizeMax: 104,
    portraitSize: 0.205,
    gap: 30,
    font: 23,
    /**
     * Apparition : montée (px), échelle de départ (puis léger rebond), échelonnement (part de la
     * plage) ; flottement (px, période en s).
     */
    rise: 14,
    pop: 0.72,
    stagger: 0.12,
    float: 5,
    floatPeriod: 4.6,
    /** Versement (durée en s, échelle à l'arrivée dans le col). */
    absorb: 0.6,
    absorbScale: 0.14,
    /**
     * Autour du verre : halo de sa couleur (intensité, portée px ; ravivé au-dessus de la fiole), filet
     * coloré sous le bord bas (intensité, px).
     */
    halo: 0.075,
    haloSpread: 18,
    band: 0.3,
    bandWidth: 1.6,
    /** Ombre neutre (opacité ; flou et décalage en part du rayon). */
    shadow: 0.035,
    shadowBlur: 0.3,
    shadowOffset: 0.16,
    /**
     * Ombre de couleur posée sous la pastille (comme le sol de la fiole) : lueur gaussienne
     * mix(ton moyen, ton clair) (intensité, part du clair), cœur de contact du ton sombre, caustique
     * claire ; centre sous la pastille et demi-axes (en rayons). Tenue : l'ombre s'éloigne (px).
     */
    glow: 0.62,
    glowLight: 0.35,
    contact: 0.12,
    caustic: 0.55,
    glowX: 0.12,
    glowY: 1.2,
    glowWidth: 1.05,
    glowHeight: 0.26,
    heldShadow: 16,
  },
  droplets: {
    /**
     * Pastilles en gouttes de Liquid Glass (calque `canvas/glassLayer`) : disque (rayon = demi-taille) ou
     * capsule (`capsule` : largeur × `capsuleWidth`, coins en superellipse d'exposant `superellipse`) ;
     * fusion entre gouttes (px : rayon du minimum lisse, pont de verre continu).
     */
    capsule: false,
    capsuleWidth: 1.6,
    superellipse: 3.25,
    fuse: 40,
    /**
     * Lentille : indice, épaisseur (px), biseau (px, profil squircle), dalle de base (px), réfraction (×),
     * sans inversion (0 → 1 : l'image ne se retourne pas au bord, elle s'étire le long du contour).
     */
    ior: 1.5,
    thickness: 44,
    bevel: 30,
    slab: 0,
    refraction: 1.2,
    noInvert: 1,
    /**
     * Dispersion (écart d'indice du rouge au violet ; prises : `BZ_QUALITY.glassTaps`), flou (px),
     * saturation et luminosité du fond vu au travers, teinte de l'ingrédient (part).
     */
    dispersion: 0.06,
    blur: 0.5,
    saturation: 1.35,
    brightness: 1.04,
    tint: 0.1,
    /**
     * Lumière (part qui suit le pointeur ; sinon en haut à gauche) : liseré spéculaire (px, intensité
     * côté lumière, à l'opposé), reflets du biseau, reflet du bord (Fresnel : F0, part), lueur au survol.
     */
    lightFollow: 0.85,
    rimWidth: 1.3,
    rim: 0.9,
    rimOpposite: 0.4,
    specular: 0.35,
    fresnel: 0.04,
    reflect: 0.6,
    hoverRim: 0.5,
    /**
     * Occlusion serrée tout autour du contour (comme la démo : le bord se lit sur le papier blanc) :
     * assombrissement au contact, décroissance (px).
     */
    outline: 0.1,
    outlineSpread: 2.2,
    /**
     * Ressorts (réponse en s, amortissement ; intégrés à 240 Hz) : position (suit le pointeur), échelle
     * à l'appui et quand on la tient (× `press`), gelée (amplitude de l'étirement).
     */
    followResponse: 0.2,
    followDamping: 0.7,
    press: 1.1,
    pressResponse: 0.3,
    pressDamping: 0.55,
    jellyResponse: 0.34,
    jellyDamping: 0.46,
    /**
     * Gelée : vitesse du plein étirement (px/s), étirement maximal (part, à surface conservée), lissage
     * de la vitesse et de sa direction (s), part de l'étirement prise par le libellé, étirement ajouté
     * vers le col quand elle y est aspirée.
     */
    jellySpeed: 2800,
    jellyMax: 0.28,
    velocityLag: 0.06,
    angleLag: 0.045,
    labelStretch: 0.3,
    suck: 0.18,
    /** Lâchées en chevauchement : écart gardé entre deux pastilles (px), vitesse de la répulsion (1/s). */
    repelGap: 24,
    repel: 7,
    /**
     * Contact entre deux gouttes (à moins de `fuse`, avant et pendant la fusion, ressort de la gelée) :
     * elles s'étirent l'une vers l'autre, puis s'écrasent l'une contre l'autre (parts, surface conservée).
     */
    contactStretch: 0.14,
    contactSquash: 0.16,
    /**
     * Mélange des couleurs au contact (demandé) : la couleur de chacune coule dans l'autre et s'y marbre ;
     * montée et retour (s), étalement des teintes dans le pont et les corps (×), teinte avivée (×, de
     * `tint` à `tint` × (1 + `mixBoost`)), marbrure (part de `fuse`, taille en rayons). Séparées, chacune
     * garde un temps des traînées de l'autre.
     */
    mixIn: 0.35,
    mixOut: 2.4,
    mixSpread: 2.5,
    mixBoost: 3.5,
    marble: 0.6,
    marbleScale: 0.9,
    /**
     * Contact de la fiole, tant qu'on la tient (demandé) : fusion avec la silhouette de la fiole (px :
     * pont de verre jusqu'à la paroi, dehors seulement), étirée vers elle en approchant, écrasée contre
     * elle, attirée (part du rayon). Lâchée en contact : versée. Silhouette : col et lèvre en part du
     * rayon du ballon (relevés sur la capture : col de rayon 0,2, lèvre de 0,31 en travers, 0,12 de haut).
     */
    flaskFuse: 46,
    flaskStretch: 0.24,
    flaskSquash: 0.22,
    flaskPull: 0.12,
    flaskNeck: 0.2,
    flaskLip: 0.31,
    flaskLipDepth: 0.12,
    /**
     * Dans la fiole (demandé : tenue dedans, elle y est déjà ; lâchée dedans, elle ne repasse pas par le col) :
     * la fiole dessine elle-même la part de la goutte qui la recouvre (sous ses reflets, ses bulles et sa
     * paroi, réfractant ce qu'il y a derrière) : teinte de l'ingrédient (part), part du liquide devant elle,
     * goutte rétrécie à mesure qu'elle entre (profondeur), reflets (×). Lâchée dedans ou au contact : elle
     * finit d'entrer (réponse du ressort, s), tombe jusqu'au liquide (px/s²), s'y dissout (s ; grossit de
     * `meltGrow`, volutes de sa couleur `ink`).
     */
    insideTint: 0.3,
    submerge: 0.16,
    insideShrink: 0.08,
    insideShine: 1.2,
    enterTime: 0.16,
    fallGravity: 2400,
    meltTime: 1.3,
    meltGrow: 0.35,
    ink: 0.85,
    /**
     * Versée par le col (clic, Entrée, Espace ; demandé le 2026-12-25 : même dissolution que lâchée dedans) :
     * resserrée à la largeur du col (part `neckFit` de son diamètre intérieur), elle y glisse (vitesse
     * d'entrée px/s, accélérée par `fallGravity`), reprend sa taille en débouchant dans le ballon (s, avec
     * rebond), tombe jusqu'au liquide et s'y dissout.
     */
    neckFit: 0.8,
    neckSpeed: 320,
    regrow: 0.35,
    /**
     * Résistance de la paroi (demandé le 2026-12-25) : tenue contre la fiole, la goutte ne la traverse pas ;
     * elle s'y enfonce un peu (part du rayon : `resistSink` au contact, + `resistGive` sous la poussée),
     * s'écrase (`resistSquash`) et tremble (px) ; le pointeur poussé `popDepth` rayons au-delà de la paroi,
     * elle passe d'un coup (vitesse px/s, impulsion de la gelée en log/s, secousse de la fiole), déformée,
     * puis se reforme. Pareil pour en ressortir.
     */
    resistSink: 0.2,
    resistGive: 0.28,
    resistSquash: 0.38,
    resistShake: 1.6,
    popDepth: 0.45,
    popSpeed: 900,
    popKick: 9,
    /** Vue de débogage (D en ?debug) : 0 rendu, 1 distance, 2 normales, 3 déplacement, 4 hauteur et ombre. */
    debugView: 0,
  },
  burst: {
    /**
     * Montée en pression (part 0 → 1 au défilement) : tremblement (°, part du rayon, Hz), gonflement
     * (part du rayon, pulsé), secousses de plus en plus rapprochées (à partir de la part `kickFrom`,
     * intervalle en s au début → à la fin), bulles qui bouillonnent (× vitesse), fêlures du verre (à
     * partir de la part `crackFrom`). Formule vide : toutes les pastilles y sont versées d'elles-mêmes
     * (à la part `autoAt`, tôt : leurs couleurs ont le temps de se diluer avant l'éclatement) ; sinon
     * celles qui restent s'effacent.
     */
    tremble: 2.2,
    trembleShift: 0.012,
    trembleFreq: 14,
    swell: 0.04,
    kickFrom: 0.3,
    kickSlow: 0.95,
    kickFast: 0.24,
    boil: 2.5,
    crackFrom: 0.55,
    autoAt: 0.06,
    /**
     * Résistance (zone de `manifesto.resistFrom` à l'éclatement) : arrêté avant l'éclatement, la page
     * est repoussée vers le début des fêlures (vitesse 1/s, après ce délai sans geste, s) ; défilement
     * plus visqueux (`drag` : part du lissage retirée au bout de la zone) ; chaque poussée tend la fiole
     * (tremblement et gonflement en plus, `strain` par écran parcouru vers le bas).
     */
    pushBack: 1.4,
    pushDelay: 0.35,
    drag: 0.6,
    strain: 3,
    /**
     * Éclatement (temps réel une fois le seuil passé, rejoué à rebours `rewind` fois plus vite en
     * remontant) : durée jusqu'au mot formé (s), pesanteur (rayons du ballon / s² ; au ralenti, comme
     * filmé à grande vitesse), flou de bougé (temps de pose, s).
     */
    duration: 5.5,
    rewind: 3,
    gravity: 14,
    blur: 0.012,
    /**
     * Défilement pendant l'éclatement : la page ne dépasse pas le début du zoom tant que le mot n'est pas
     * lisible (`releaseAt` de la durée : lettres nappées, éclats retombés ; le liquide continue de couler
     * pendant le zoom ; 2026-12-26, demandé : « après EURÊKA le scroll se bloque », il attendait le mot formé,
     * 5,5 s), puis tant que le défilement continue (relâché `holdRelease` s : le geste suivant plonge dans le
     * R), au plus `holdMax` s après (molette qu'on tourne encore ou inertie du pavé tactile) ; le défilement
     * vers le bas pousse le liquide : avance de l'éclatement (s par écran), au plus `boostMax` s en réserve,
     * jouées à `boostRate` s / s en plus.
     */
    releaseAt: 0.3,
    holdRelease: 0.25,
    holdMax: 0.3,
    scrollBoost: 2.5,
    boostMax: 1.5,
    boostRate: 1.6,
    /**
     * Gerbe en langues épaisses (aucune gouttelette, demandé le 2026-12-25) : longueur de bord haut nappée
     * par langue (px de maquette ; même nombre à toute qualité), perles reliées par langue (assez pour
     * qu'elle reste continue), volume versé (épaisseur moyenne sur les lettres, px de maquette : la nappe
     * couvre environ 90 % des lettres, demandé), langues vers le sol sous la fiole (× qualité), taille des
     * perles (×) ; accent (petites pièces du mot) : part gardée hors de ses morsures (rongé, mais
     * reconnaissable).
     */
    reach: 320,
    beads: 18,
    volume: 1.3,
    pour: 3,
    dropSize: 1,
    accent: 0.78,
    /**
     * Film sur les lettres (px de maquette) : débit (vitesse d'un film de 1 px = débit px / s, en
     * épaisseur²), pellicule laissée derrière, accroche du front sur le sec (part du débit), étalement
     * latéral, coulures qui serpentent (part du débit en biais), bord arrondi du film contre le bord des
     * lettres (ménisque, large : la nappe s'arrondit comme un gel épais), bourrelet accroché à l'arête des
     * lettres (hauteur, largeur), coulures (épaisseur qui varie en traits verticaux, part).
     */
    flow: 20,
    residual: 0.6,
    pin: 0.25,
    spread: 0.12,
    meander: 0.35,
    edge: 14,
    rim: 2.5,
    rimWidth: 3.5,
    streak: 0.4,
    /** Flaque au sol : écrasement de la perspective (part), profondeur (rayons), étalement. */
    squash: 0.22,
    floorDepth: 0.7,
    floorSpread: 0.08,
    /**
     * Rendu du liquide : réfraction du fond (px par px d'épaisseur), diffusion (par px), épaisseur qui
     * donne le ton moyen du coloris (px de maquette : en deçà plus pâle, au-delà plus sombre), reflets,
     * rides du film qui coule, ombre colorée portée sur le fond, caustique.
     */
    refract: 0.6,
    scatter: 0.22,
    tintDepth: 0.75,
    gloss: 1.4,
    ripple: 0.35,
    shadow: 0.35,
    caustic: 0.5,
    /**
     * Éclats de verre (bris de la paroi en cellules de Voronoi, simulation précalculée) : nombre (×
     * qualité), vitesse de projection (rayons / s), rotation (rad / s), rebond au sol, liquide accroché
     * (part), ombre portée sur le sol.
     */
    shards: 150,
    shardSpeed: 3.6,
    shardSpin: 7,
    bounce: 0.3,
    wet: 0.08,
    shardShadow: 0.1,
  },
  portal: {
    /**
     * Zoom dans le trou du R du mot final (une fois le mot formé, après `manifesto.burstTail`) : longueur
     * (écrans) ; le trou perce depuis son centre (jusqu'à `openTo` du zoom, bord déchiré `ragged`, front
     * lumineux `rim`) ; le grossissement (logarithmique) part de `scaleFrom` ; le trou gagne le centre de
     * l'écran de `centerFrom` à `centerTo`. Dans le trou, le tunnel (non grossi : il est loin derrière),
     * sa caméra recule de `approach` unités au départ ; ombre intérieure du bord (`shade`).
     */
    zoomSpan: 1.7,
    openTo: 0.24,
    ragged: 0.12,
    rim: 0.9,
    scaleFrom: 0.08,
    centerFrom: 0.06,
    centerTo: 0.85,
    approach: 3.5,
    shade: 0.55,
    /**
     * Défilement arrivé avant que le mot soit formé (la page est pourtant retenue pendant l'éclatement :
     * `burst.holdRelease`) : rattrapé à cette vitesse (écrans / s).
     */
    catchUp: 1.4,
    /** Tunnel (écrans). */
    tunnelSpan: 5,
    /**
     * Sortie (2026-12-25, demandé : « on était dans le ballon ») : `exitSpan` écrans où les parois du tunnel
     * deviennent une membrane de latex rose, les anneaux des stries et la lumière du bout le col du ballon,
     * vers lequel la caméra recule, puis se fond dans le ballon vu de dedans (sans éclair) ; `turnSpan` :
     * elle franchit le col à reculons, en sort, recule jusqu'au ballon entier et tourne jusqu'à sa face (le
     * col se referme en nœud en chemin) ; `inflateSpan` : il gonfle ;
     * `popSpan` : gonflé au maximum, une aiguille tombe et le crève (`balloon/pop.ts`), jusqu'au bas de la page.
     */
    exitSpan: 2.4,
    turnSpan: 2.4,
    inflateSpan: 2.4,
    popSpan: 0.8,
    /**
     * Pivot de la caméra dans la membrane (2026-12-25, demandé : « pivote la caméra pour pointer d'où on
     * vient pour sortir du cul du ballon directement en voyant le ballon devant nous ») : de `pivotFrom` à
     * `pivotTo` de `exitSpan`, elle se retourne (demi-tour) puis recule vers le col ; dehors, elle sort du col
     * à reculons en regardant dans le ballon. Retourné, on revoit ce qu'on a vu à l'aller (2026-12-25,
     * demandé) : la galaxie rosit dès le début (`roseTo` de `exitSpan`) sans rien cacher (anneaux, objets de
     * l'espace, étoiles, teintés par la lumière qui passe le latex) ; la membrane opaque ne vient qu'en
     * reculant vers le col (de `membraneFrom` à `membraneTo` de `exitSpan`), le recul ne s'emballe qu'une
     * fois le demi-tour à moitié fait.
     */
    pivotFrom: 0.08,
    pivotTo: 0.5,
    roseTo: 0.28,
    membraneFrom: 0.62,
    membraneTo: 0.9,
    /**
     * Relais (2026-12-25, demandé : « pas besoin d'effet de flash blanc, on sort du cul du ballon, rends
     * l'expérience smooth et bien liée ») : de `handFrom` de `exitSpan` à sa fin, le tunnel se fond dans le
     * ballon vu de dedans (caméra du ballon dans le corps, le regard vers son pôle), qui recule ensuite à
     * travers le col pendant `turnSpan`, sans coupure.
     */
    handFrom: 0.82,
  },
  tunnel: {
    /**
     * Tunnel de l'accueil (étape F) repris : trajectoire de la caméra (hélice, torsion, phase, regard en
     * avant, inertie, regard à la souris, inclinaison dans les virages), distance par écran, profondeur
     * visible ; anneaux (premier, espacement, rayon, épaisseur, éclat de la ligne et des arcs, traîne,
     * décalage, rotation, teinte de la formule) ; lumière du bout ; ciel et Voie lactée ; étoiles,
     * poussière ; mots (naissance, repos, traversée, disparition, part vers le centre).
     */
    helix: 0.9,
    helixPortrait: 0.35,
    twist: 0.11,
    twistPhase: 0.785,
    lookAhead: 7,
    inertia: 3.2,
    mouseLook: 0.055,
    bank: 0.035,
    travel: 5.2,
    depth: 64,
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
    lightAt: 44,
    lightRadius: 2.6,
    lightIntensity: 2.2,
    sky: '#0A1022',
    milkyWay: 1,
    bandWidth: 0.085,
    bandTilt: 28,
    bandOffset: 0.04,
    bulgeShift: 0.12,
    bandColor: '#5a74c8',
    dustLanes: 0.8,
    starsNear: 1,
    twinkle: 0.35,
    dustExposure: 0.06,
    dustWidth: 1.4,
    dustIntensity: 2.4,
    wordsBorn: 3.4,
    wordsRest: 1.9,
    wordsFade: 1.05,
    wordsGone: 0.4,
    wordsCenter: 0.6,
    /**
     * Image : bloom, aberration, étalonnage et grain de la galaxie de l'accueil (`bloom`, `post`,
     * `gradeGalaxy`), repris dans le portail. Bloom : parties vives (luminance au-delà de `bloomThreshold`)
     * floutées en mips (`bloomRadius`), ajoutées en écran × `bloom`. Aberration : canaux décalés vers les bords
     * (part de l'écran) au-delà de `aberrationStart`. Étalonnage : exposition, balance des blancs
     * (`temperature` bleu ↔ ambre, `tint` vert ↔ magenta), part filmique (AgX, sinon Neutral), saturation,
     * contraste, teintes des ombres et des hautes lumières, noirs relevés (`lift` : 0,004 à l'accueil, 0,055 ici
     * pour retrouver son ciel, mesuré sur ses captures), grain (`grain`, renouvelé `grainRate` fois par s).
     */
    bloom: 1.35,
    bloomThreshold: 0.95,
    bloomSmoothing: 0.3,
    bloomRadius: 0.72,
    exposure: 1.1,
    temperature: -0.12,
    tint: 0.04,
    filmic: 0.85,
    contrast: 1.08,
    saturation: 1.12,
    lift: 0.055,
    shadows: '#1b2a78',
    shadowAmount: 0.09,
    highlights: '#ffd6f0',
    highlightAmount: 0.03,
    aberration: 0.0009,
    aberrationStart: 0.42,
    grain: 0.034,
    grainRate: 24,
  },
  space: {
    /**
     * Objets de l'espace du tunnel de la fin (`tunnel/space.ts`, 2026-12-25) : part visible (0 : aucun),
     * taille, écart à la trajectoire ; lumière : soleil dur de côté (face de nuit noire), ciel presque noir
     * (ambiance, rendu réaliste demandé : « pas cartoon »), contre-jour de la lumière du bout (teinte de la
     * formule) ; vitesse des rotations ; comète (0 : cachée).
     */
    objects: 1,
    scale: 1,
    spread: 1,
    sun: 1.6,
    ambient: 0.06,
    rim: 1,
    spin: 1,
    comet: 1,
  },
  balloon: {
    /**
     * Ballon de la fin (2026-12-25, `balloon/`, `canvas/Balloon.tsx`), latex d'après `docs/da-v2/ballon.png`.
     * Teintes roses par défaut : sans formule enregistrée ; sinon tournées vers la teinte de la formule
     * (`balloon/palette.ts`). Dans le tunnel : membrane (`membrane`, lumière du jour au travers), col vu de
     * dedans (ouverture `neckOpen` unités, lèvre `neckLip`, plis `pleats`). Dehors : transmission d'une paroi
     * d'épaisseur 1 (`transmit`), latex épais (`deep` : bords, col, nœud), lueur du côté opposé à la fenêtre
     * (`glow`), épaisseur optique (`thickness`, × `thickLow` au sortir du col), reflets des fenêtres du
     * studio (`window`, `mullion`), Fresnel (`sheen`), fond réfracté (`refract` px) ; la galaxie du tunnel
     * reste dedans à toute taille (`night`, demandé). Taille au sortir du col (`inflateFrom`, toujours
     * tendu), paliers du gonflement (`steps`), flottement (`float`), hauteur à l'écran (`frame`).
     * Rendu réel (2026-12-25, demandé) : reflet satiné autour des fenêtres (`satin`), latex plus épais près du
     * nœud et au pôle, lumière de la fenêtre diffusée par la paroi du fond (`glow`, `glowSpot`), fond flouté
     * au travers (`blur` px), ombre douce sur le fond avec la tache rose de la lumière passée au travers
     * (`shadow`, `shadowTint`, `caustic`). Col refermé (demandé : « pour montrer que c'est un ballon qui se
     * gonfle ») de `closeFrom` à `closeTo` de la marche de la caméra (`portal.ts`, `BALLOON_WALK`), d'après
     * une photo de nœud (2026-12-25) : le bas du ballon s'effile en plis en étoile, le col s'incline vers
     * l'objectif en se tordant (`twist` rad), son bout devient un entonnoir translucide, la lèvre roulée un
     * grand anneau, le tonneau enroulé sort ; puis la ficelle (`string`, balancement `sway`) se déroule.
     * Éclatement (`balloon/pop.ts`, demandé : « une aiguille tombe d'en haut sur le ballon pour l'éclater ») :
     * en temps de scène (τ) : attente `popDelay`, chute de l'aiguille fine `needleFall` (inclinée de
     * `needleTilt`°, refaite le 2026-12-25 : « l'aiguille qui tombe est lourde »), latex à peine enfoncé
     * `dimple` (profondeur `dimpleDepth`), déchirure du pôle au nœud en `tear` ; ralenti (`slow` × la vitesse
     * pendant `slowHold` s réelles, retour en `slowRamp` s) ; le latex se retracte en trois grands lambeaux
     * froissés (d'après une photo, 2026-12-25 : les deux moitiés du haut projetées à `ragSpeed`, le bas
     * ramassé contre le nœud), pesanteur `gravity` ; `popDuration` s réelles en tout (les cartes du contact
     * comprises, `cards`), rejouées `popRewind` fois plus vite à rebours. La galaxie s'éteint au perçage
     * (2026-12-25, demandé : plus de galaxie à l'éclatement).
     */
    membrane: '#e0628c',
    neckOpen: 0.42,
    neckLip: 0.1,
    pleats: 11,
    transmit: '#ecc5d6',
    deep: '#b8407a',
    glow: '#ffb3d9',
    glowSpot: 1,
    thickness: 1,
    thickLow: 1.2,
    window: 1.1,
    mullion: 0.03,
    sheen: 0.6,
    satin: 0.3,
    refract: 16,
    blur: 5,
    night: 0.72,
    inflateFrom: 0.56,
    steps: 3,
    float: 1,
    frame: 0.72,
    shadow: 0.2,
    shadowTint: '#b98ea2',
    caustic: 0.55,
    closeFrom: 0.36,
    closeTo: 0.64,
    twist: 2.2,
    string: '#f1dbe4',
    sway: 1,
    popDelay: 0.25,
    needleFall: 0.42,
    needleTilt: 9,
    dimple: 0.1,
    dimpleDepth: 0.05,
    tear: 0.075,
    slow: 0.14,
    slowHold: 0.75,
    slowRamp: 0.9,
    ragSpeed: 2.4,
    gravity: 9,
    popDuration: 5.2,
    popRewind: 3,
  },
  cards: {
    /**
     * Cartes du contact (2026-12-25, demandé : « quand le ballon éclate voir des cartes de jeu qui volent et
     * ensuite qui viennent se déposer sur l'écran avec le mot CONTACT, tandis que d'autres cartes continuent à
     * flotter derrière », `cards/`, `canvas/Cards.tsx`). Temps de la scène depuis le perçage (s, ralenti
     * compris). Éclatement : traînée de l'air (× `burst`), plaquées dans le ballon puis projetées vers leur
     * place ; dérive ensuite (`drift`, vitesse `driftSpeed`). Mot : la lettre i est attrapée à `letterAt` +
     * i × `letterGap`, vole `flight` s jusqu'à sa place (arrivée par l'arrière : `approach` largeurs), posée de
     * biais (`landTilt`°) puis bercée à plat (`rock` s), ondulation au contact (`landBend` : flèche / largeur).
     * Mise en page : plan du mot à `plane` × la distance de la caméra, mot sur `wordWidth` de la largeur
     * (cartes de `cardHeight` de la hauteur au plus), recouvrement `overlap`, montée `rise` (part de la hauteur
     * de carte par carte), centre `wordY` (part de la demi-hauteur). Profondeur de champ : diamètre de
     * l'objectif `aperture` (unités), flou au plus `maxBlur` px CSS. Matière : vernis (`gloss`), grain toile
     * (`linen`), ombres des cartes du mot les unes sur les autres (`occlude`), ombre portée sur le papier
     * (`shadow`, teinte `shadowTint`, papier à `paperGap` × la largeur de carte derrière le mot). Survol d'une
     * carte posée : soulevée (`hoverLift` largeurs), penchée sous le pointeur (`hoverTilt`°), sans pastille au
     * curseur (2026-12-25, demandé) ; les cartes qui reposent dessus se soulèvent avec elle, aucune n'en traverse
     * une autre (demandé : « les cartes rentrent en collision quand on les hover »). Clic : elle glisse hors de
     * sa voisine de devant (`flipSlide` largeurs), vient devant (`flipLift` largeurs), fait un tour, revient
     * dessous, en `flipTime` s.
     */
    burst: 1,
    drift: 1,
    driftSpeed: 1,
    letterAt: 0.5,
    letterGap: 0.12,
    flight: 0.95,
    approach: 0.6,
    landTilt: 9,
    rock: 0.14,
    landBend: 0.03,
    plane: 0.62,
    wordWidth: 0.86,
    cardHeight: 0.42,
    overlap: 0.84,
    rise: 0.045,
    wordY: -0.04,
    aperture: 0.1,
    maxBlur: 22,
    gloss: 1,
    linen: 1,
    occlude: 1,
    shadow: 0.34,
    shadowTint: '#8a8794',
    paperGap: 0.7,
    hoverLift: 0.07,
    hoverTilt: 5,
    flipTime: 1.2,
    flipSlide: 0.34,
    flipLift: 0.56,
  },
  castle: {
    /**
     * Château de cartes (2026-12-26, demandé : « les cartes forment un château de cartes avec un formulaire de
     * contact sur une carte qui vient se positionner devant et une phrase « Construisons ensemble » » ;
     * `castle.ts`, `cards/castle.ts`, `canvas/Cards.tsx`, `dom/Contact.tsx`). Défilement : `span` écrans après
     * l'éclatement du ballon (une fois le mot CONTACT posé ; avance bornée à `catchUp` écrans / s) ; château
     * fini à `buildTo` de `span`, carte du formulaire appelée à `formAt`. Chaque carte part quand le défilement
     * passe son seuil et vole `flight` s (temps réel, à rebours `rewind` fois plus vite en remontant), se pose
     * en vacillant sur son pied (`wobble`°, `settle` s) ; chaque carte posée fait frémir le château (`shiver`°),
     * le survol aussi. Tipis : cartes penchées de `lean`° de la verticale, écart `gap` (part de la hauteur de
     * carte) entre deux tipis, `levels` étages au plus (4 à toute qualité et en portrait : la base de 4 tipis
     * porte les 7 lettres de CONTACT ; 2026-12-26, demandé). Vue : plongée `pitch`°, lacet de `yawFrom` à `yawTo`° pendant la construction (la caméra tourne
     * un peu autour) ; paysage : centre à (`x`, `y`) (parts de la demi-largeur / demi-hauteur), hauteur `size` de
     * l'écran (couronne non comprise) ; portrait : couronne comprise, entier et centré entre la phrase
     * (`portraitTop` px depuis le haut) et le bas de l'écran (`portraitBottom` px), sur `portraitWidth` de la
     * largeur au plus ; la carte du formulaire vient ensuite par-dessus (2026-12-26, demandé). Ombre au sol `floor`. Carte du formulaire : `formHeight` de la hauteur d'écran
     * (paysage), centre à `formX` (part de la demi-largeur), `formY` ; portrait : largeur `portraitForm` de
     * l'écran, centrée entre la phrase et le bas de la hauteur vue (100svh : au-dessus de la barre de Safari),
     * réduite sur téléphone court jusqu'à `portraitFormMin` px de haut, sinon sur la phrase (cachée), jamais au-dessus
     * de `portraitHead` px (logo) ; arrive en `formFlight` s (retournée en route) ; à l'envoi, elle se retourne et va se
     * tenir debout sur le faîte (dos vers nous) en `sendFlight` s. Mise au point : part `focus` du chemin du
     * château à la carte du formulaire (le château se floute un peu derrière).
     *
     * Effondrement (2026-12-26, demandé : idée 1, « il s'effondre puis se reconstruit ») : un clic (ou un tap)
     * sur le château bâti fait glisser la carte touchée, qui entraîne les autres en cascade (retard `fallStep` s
     * par hauteur de carte d'écart ; chute de `fallTime` + `fallHeight` × √(hauteur en cartes) s : celles du haut
     * tombent de plus loin), certaines rebondissent ; tas en vrac (faces, dos, penchées les
     * unes sur les autres) ; pause `fallPause` s, puis tout se rembobine comme une vidéo `fallRewind` fois plus
     * vite et le château frémit en se reposant. Le formulaire reste devant ; envoyée, la carte de la couronne
     * tombe avec le reste. Gel, mouvement réduit : rien.
     */
    span: 2.4,
    buildTo: 0.72,
    formAt: 0.8,
    catchUp: 1.2,
    flight: 0.8,
    rewind: 2.5,
    wobble: 2.4,
    settle: 0.2,
    shiver: 0.45,
    lean: 17,
    gap: 0.3,
    levels: 4,
    pitch: 11,
    yawFrom: 52,
    yawTo: 34,
    x: -0.42,
    y: -0.25,
    size: 0.52,
    portraitTop: 116,
    portraitBottom: 72,
    portraitWidth: 0.88,
    floor: 0.4,
    formHeight: 0.8,
    formX: 0.42,
    formY: -0.02,
    portraitForm: 0.9,
    portraitFormMin: 400,
    portraitHead: 48,
    formFlight: 1.15,
    sendFlight: 1.2,
    focus: 0.12,
    fallStep: 0.1,
    fallTime: 0.38,
    fallHeight: 0.18,
    fallPause: 0.6,
    fallRewind: 1.5,
  },
};
export type BizarreTuning = typeof BZ_TUNING;

/**
 * Ballon de la maquette (1670 × 942) : centre et rayon de la silhouette (px), entre le bleu (829,5 ;
 * 477 ; 210,6) et le lilas (830 ; 470,5 une fois recalé ; 207) ; `tilt` : inclinaison apparente du col (°).
 */
export const FLASK_BALL = { x: 830, y: 474, radius: 209, tilt: 25 } as const;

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
