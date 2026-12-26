// Généré par scripts/prepare-starship.mjs (npm run bizarre:starship) : ne pas éditer.
/**
 * Vaisseau du demi-tour : « Invictus Class Star Cruiser » de Conner Bentley (Sketchfab), CC BY-NC-SA 4.0 :
 * crédit obligatoire, aucun usage commercial sans son accord, version modifiée sous la même licence.
 * Modèle normalisé : 1 unité de long, nez vers +x, haut vers +y, centré ; sans normales (facettes) ;
 * coordonnées de texture ramenées dans [0, 1] : uv source = uv × (z, w) + (x, y), par matériau (`uv`).
 */
export const STARSHIP_MODEL = {
  url: '/models/starship/starship.glb',
  min: [-0.5, -0.1539, -0.3038] as const,
  max: [0.5, 0.1539, 0.3038] as const,
  triangles: 31488,
  uv: {
    "material": [-0.0156, 0.2188, 1.0156, 0.7813] as const,
    "material_1": [-0.8125, -0.2031, 1.9375, 1.2031] as const,
  } as Record<string, readonly [number, number, number, number]>,
  credit: {
    title: 'Invictus Class Star Cruiser',
    source: 'https://sketchfab.com/3d-models/invictus-class-star-cruiser-8ba24769c02b401d88f50655505c92be',
    author: 'Conner Bentley',
    authorUrl: 'https://sketchfab.com/connerbentley',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
  },
};
