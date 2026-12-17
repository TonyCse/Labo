// Variante « ballon » : réglages (sans three ni store). Exposés dans Leva (`?debug`, dossier
// « balloon ») via TUNING_DEFAULTS ; les nombres d'éléments dépendent aussi du preset de qualité.

/** Hauteur de la scène (vh) : un écran d'entrée (sortie du tunnel) puis la chorégraphie épinglée. */
export const BALLOON_STAGE_VH = 340;

export const BALLOON_DEFAULTS = {
  /** Rose du ballon, des éclaboussures et du fond après l'explosion. */
  color: '#FF4FA3',
  /** Remplace le rose par la couleur finale de la recette (fil rouge). */
  useRecipeColor: false,

  // Chorégraphie, en progression de la scène épinglée (0 → 1)
  /** Paliers de gonflage (chacun déclenche un jiggle) et fin du gonflage. */
  steps: 4,
  inflateEnd: 0.46,
  /** Fin de l'envol : le haut du ballon touche la pointe. */
  flyEnd: 0.8,
  /** Seuil de l'explosion (une seule fois, non scrubée). */
  popAt: 0.9,

  // Tailles, en rayon du ballon plein (lui-même borné par l'écran)
  startSize: 0.3,
  inflatedSize: 0.74,
  /** Rayon du ballon plein : part de la demi-hauteur d'écran, et de la demi-largeur (portrait). */
  radiusHeight: 0.66,
  radiusWidth: 0.84,
  /** Punaise : longueur en demi-hauteur d'écran. */
  pinLength: 0.2,

  // Mouvement
  /** Ressort du jiggle (raideur, amortissement) et impulsion d'un palier. */
  jiggleStiffness: 170,
  jiggleDamping: 7,
  jiggleImpulse: 2.4,
  /** Balancement pendant l'envol (part de la demi-largeur) et ressort du ballon vers sa place. */
  sway: 0.05,
  follow: 34,
  followDamping: 8,
  /** Creux sous la pointe (unités du ballon) et frémissement avant l'explosion. */
  dent: 0.13,
  shiver: 0.012,

  // Matériau (latex physique : vernis net, rugosité bruitée, sheen, transmission rose)
  /** Le latex s'éclaircit en gonflant. */
  thinning: 0.95,
  /** Paroi vue de face : latex presque incolore (la lumière transmise prend la couleur diffuse), rose au bord. */
  pale: 0.9,
  /** Part de lumière transmise (latex mince), épaisseur de paroi (unités du ballon), indice. */
  transmission: 1,
  thickness: 0.12,
  ior: 1.18,
  /** Distance d'atténuation (unités de la scène) : plus courte, le rose transmis est plus profond. */
  attenuation: 4,
  /** Rose de l'atténuation (teinte de la lumière qui traverse le latex). */
  attenuationColor: '#F27BBE',
  roughness: 0.16,
  roughNoise: 0.14,
  sheen: 0.55,
  /**
   * Vernis et reflets du studio (fenêtres, drapeaux) sur le latex : allégés le 2026-12-17 (« trop de reflets
   * de fenêtre ») ; `envReflect` dose toute la réflexion d'environnement (vernis compris).
   */
  clearcoat: 0.5,
  envReflect: 0.45,
  clearcoatRoughness: 0.03,
  /**
   * Fenêtre à carreaux calculée dans le shader (vernis), intensité ; vue surtout sur la paroi du fond, en
   * bas à droite. Elle sature vite (émissive) : au-delà de 0,5, à peine plus visible.
   */
  window: 0.1,
  rim: 0.45,
  /** Part de couleur propre (évite un rose terne sous l'éclairage studio). */
  selfLight: 0.04,
  /** Nœud : latex épais, plus sombre. */
  knotShade: 0.62,

  // Punaise (métal poli, reflets roses du ballon) et ficelle satinée
  pinRoughness: 0.15,
  pinAnisotropy: 0.35,
  pinSheen: 0.7,
  pinShadow: 0.22,
  stringColor: '#B9336F',
  stringWidth: 0.003,

  // Ficelle (chaîne verlet)
  stringPoints: 16,
  /** Longueur en demi-hauteur d'écran, rigidité (itérations de contraintes) et amortissement. */
  stringLength: 0.95,
  stringIterations: 10,
  stringDamping: 0.985,

  // Explosion
  dropSpeed: 5.2,
  shockAmplitude: 0.06,
  shake: 0.05,
  flash: 0.55,
  /** Délai avant l'apparition du formulaire dans la tache (s). */
  formDelay: 0.75,
};

export type BalloonTuning = typeof BALLOON_DEFAULTS;
