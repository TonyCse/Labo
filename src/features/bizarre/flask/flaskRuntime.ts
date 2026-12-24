// Fiole (écrite par BizarreFlask à chaque image) : centre et rayon du ballon en px CSS (pose animée),
// centre de repos (mise en page : sol, contact du pointeur) et lèvre au repos, centre dans la scène et
// échelle (unités de la scène par unité du modèle) ; réglages du coloris en fondu (`tone`, lus aussi
// par les bulles) ; surface du liquide (pente, glissement de la mousse) et goutte à la lèvre (repère
// du liquide, unités du modèle), lues par les bulles.

export const flaskRuntime = {
  x: 0,
  y: 0,
  radius: 0,
  restX: 0,
  restY: 0,
  lipX: 0,
  lipY: 0,
  worldX: 0,
  worldY: 0,
  scale: 1,
  /** Pose de repos dans la scène (centre du ballon, rotation, échelle) : départ des éclats. */
  rest: { x: 0, y: 0, scale: 1, qx: 0, qy: 0, qz: 0, qw: 1 },
  /** Dessinée et prête ; `visible` : et pas encore éclatée (contact, cible du lâcher). */
  present: false,
  visible: false,
  tone: { whiten: 1, shift: 0, foam: 0 },
  toneReady: false,
  slope: 0,
  slide: 0,
  drop: { x: 0, y: 0, z: 0, r: 0 },
};
