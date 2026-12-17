// Généré par scripts/prepare-cards.mjs (npm run cards:prepare) : ne pas modifier à la main.
// Source : assets/models/cards/source/ (« 52-Card Deck », Anthony Yanez, CC BY 4.0).

/** Jeu de cartes du modèle : proportions, coins dessinés, tranche, faces servies. */
export const CARD_MODEL = {
  /** Largeur / hauteur d'une carte. */
  aspect: 0.5611,
  /** Épaisseur, en part de la largeur. */
  thickness: 0.00877,
  /** Rayon des coins dessinés sur les faces, en part de la largeur. */
  cornerRadius: 0.0739,
  /** Couleur de la tranche. */
  edgeColor: '#1F0D7B',
  /** Taille des images des faces (px). */
  faceSize: [256, 512],
  /** Faces servies : /models/cards/faces/<code>.jpg (valeur a, 2…10, j, q, k + enseigne s, h, d, c). */
  faces: '/models/cards/faces/',
  back: '/models/cards/back.jpg',
  backNormal: '/models/cards/back-normal.png',
  credit: {
    title: '52-Card Deck',
    author: 'Anthony Yanez',
    source: 'https://sketchfab.com/3d-models/52-card-deck-dc2e1196295e45649d4471791ed23f5b',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  },
} as const;
