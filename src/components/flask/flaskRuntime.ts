import * as THREE from 'three';
import { LIQUID_PALETTE } from '@/config/experience';

// État runtime mutable partagé entre les composants du canvas (lu/écrit dans useFrame).
// Volontairement hors React et hors zustand : il change à chaque frame.

export const flaskRuntime = {
  /** Centre du ballon en espace monde. */
  ballCenter: new THREE.Vector3(0, -0.388, 0),
  /** Matrice monde de la fiole (pour placer la brume au col). */
  matrix: new THREE.Matrix4(),
  /** Hauteur monde du centre de la surface libre. */
  surfaceY: -0.49,
  /** Niveau courant (relatif au centre du ballon) : animé à l'entrée en scène. */
  fill: -0.6,
  /** Pente de la surface (dh/dx, dh/dz) et sa vitesse : ressort amorti du ballottement. */
  tilt: new THREE.Vector2(),
  tiltVelocity: new THREE.Vector2(),
  /**
   * Pente donnée aux shaders (liquide, bulles, mousse) : celle du ballottement, plus une pente vers la caméra
   * qui fait passer le plan moyen de la surface par l'œil. La fiole est vue de profil : la surface se lit
   * comme une ligne ondulée, jamais par-dessus, malgré la plongée de la caméra (`liquid.edgeOn`).
   */
  surfaceTilt: new THREE.Vector2(),
  ripple: 0,
  /** Amplitude de la houle (grandes vagues lentes de la surface). */
  swell: 0,
  /** Amplitude des vagues de profil (silhouette de la surface vue par la tranche). */
  profile: 0,
  /** Ébullition (survol) lissée, 0 → 1. */
  boil: 0,
  /** Gerbe de bulles (clic / passage d'un mot), décroît vers 0. */
  burst: 0,
  /** Horloges des bulles et de la mousse (accélèrent avec l'ébullition). */
  bubbleClock: 0,
  foamClock: 0,
  /** Couleurs du liquide (espace linéaire) : principale, profonde, claire, pastel (aurora). */
  color: new THREE.Color(LIQUID_PALETTE[0]),
  colorDeep: new THREE.Color(LIQUID_PALETTE[0]),
  colorLight: new THREE.Color(LIQUID_PALETTE[0]),
  colorPastel: new THREE.Color('#ffffff'),
  /**
   * Thème effectif (0 clair → 1 sombre) et intensité du tube néon : le choix de l'utilisateur
   * (animé, avec scintillement), forcé vers le sombre dans l'espace du tunnel.
   */
  theme: 0,
  neon: 0,
  userTheme: 0,
  userNeon: 0,
  /** Passage dans l'espace (0 → 1) à l'entrée du tunnel, d'après le défilement. */
  space: 0,
  /**
   * Transition T1 : la fiole a éclaté (au défilement, réversible). Tant qu'elle est brisée, elle ne
   * paraît plus (tunnel, ballon, cartes) : éclats, gerbe et fumée prennent le relais.
   */
  broken: false,
  /** Surchauffe (0 → 1, lissée) : recette complète, ou approche de l'éclatement. */
  overheat: 0,
  /** Approche de l'éclatement au défilement (0 → 1), écrite par SpaceController. */
  heat: 0,
  /** Étoiles allumées (0 → 1) : une à une dans le noir de la fumée, toutes hors de T1. */
  starReveal: 1,
  /** Éclair de l'explosion (1 → 0) : bloom renforcé. */
  flash: 0,
  /** Recouvrement mot ↔ ballon (0–1), pour l'effet loupe du manifeste. */
  wordOverlap: 0,
  /** Part d'eau claire (lissée) : le liquide devient translucide quand la fiole est vidée. */
  water: 0,
  /** Éclaboussure d'une goutte de la recette (1 → 0) : rides de la surface. */
  splash: 0,
  /** Réaction de fin de recette (1 → 0) : ébullition sans survol. */
  reaction: 0,
  /** Hauteur de la fiole au-dessus de sa position de repos (ombre au sol). */
  lift: 0,
  /**
   * Entrée en scène : progression de la chute (0 → 1, part de la hauteur parcourue ; 1 = posée) et remplissage
   * (déjà plein à la chute). La chute elle-même vit dans `fall` (pilotée par Flask à chaque image).
   */
  intro: 0,
  introFill: 0,
  fall: {
    /** Lancée (scène prête) ; tant qu'elle ne l'est pas, la fiole attend au-dessus de l'écran. */
    active: false,
    /** Attente restante avant de lâcher (s), hauteur au-dessus de la pose et vitesse (unités de la scène). */
    wait: 0,
    height: 0,
    velocity: 0,
    /** Hauteur de départ (juste au-dessus du cadre, recalculée tant qu'elle attend) et premier impact passé. */
    from: 0,
    landed: false,
  },
  /** Tenue à la souris (étape E). */
  grabbed: false,
  /** « Presque tomber » (0 → 1) : vacillement, élan du liquide vers le col. */
  teeter: 0,
  /** Gouttes au bord du col (0 → 1) et direction du bas, repère de la fiole (bord le plus bas de la lèvre). */
  drip: 0,
  dripDown: new THREE.Vector3(0, -1, 0),
  /** Volume du liquide (unités³) et part perdue par la lèvre, rendue une fois la fiole redressée. */
  volume: 0,
  spilled: 0,
  /** Écoulement par la lèvre, écrit par Flask (monde) : lu par PourStream et LipDrops. */
  pour: {
    /** Débit (unités³/s), section du filet et vitesse de sortie à la lèvre. */
    rate: 0,
    area: 0,
    speed: 0,
    /** Point de départ (bord le plus bas de la lèvre), direction de sortie, vitesse de la lèvre. */
    origin: new THREE.Vector3(),
    direction: new THREE.Vector3(0, -1, 0),
    velocity: new THREE.Vector3(),
    /** Hauteur de la surface au-dessus de la lèvre (négative : sous la lèvre). */
    head: -1,
    /** Lèvre mouillée (1 pendant l'écoulement, puis sèche en quelques secondes). */
    wet: 0,
  },
  /** Flaque au sol (monde) : centre, volume répandu, couleur ; écrite par PourStream, dessinée par CausticShadow. */
  puddle: { x: 0, z: 0, volume: 0, color: new THREE.Color() },
};

export type FlaskRuntime = typeof flaskRuntime;
