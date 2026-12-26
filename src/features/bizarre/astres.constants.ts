// Généré par `npm run bizarre:astres` (scripts/prepare-astres.mjs) : ne pas modifier à la main.
// Textures du soleil et de la lune de l'interrupteur clair / sombre (cartes équirectangulaires, longitude 0
// au milieu, nord en haut). Crédits obligatoires (CC BY 4.0) : à afficher dans les mentions du site.

export const ASTRES = {
  sun: {
    /** RGB : surface (cœur émissif du modèle) ; A : opacité de la coquille qui tourne par-dessus. */
    url: '/bizarre/astres/sun.webp',
    width: 512,
    height: 256,
    /** Rotation du cœur et de la coquille (rad / s), relevée sur l'animation du modèle (33.33 s). */
    coreSpin: 0.18842,
    shellSpin: 0.37706,
  },
  moon: {
    url: '/bizarre/astres/moon.webp',
    width: 512,
    height: 256,
  },
  credits: {
    "sun": {
      "title": "Sun",
      "author": "SebastianSosnowski (https://sketchfab.com/SebastianSosnowski)",
      "license": "CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)",
      "source": "https://sketchfab.com/3d-models/sun-9ef1c68fbb944147bcfcc891d3912645"
    },
    "moon": {
      "title": "Moon",
      "author": "Akshat (https://sketchfab.com/shooter24994)",
      "license": "CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)",
      "source": "https://sketchfab.com/3d-models/moon-4db2273f6dd943b8ad7fa5e3b1b2431a"
    }
  },
} as const;
