// Fiole (écrite par BizarreFlask à chaque image) : centre et rayon du ballon en px CSS, centre dans la
// scène et échelle (unités de la scène par unité du modèle) ; réglages du coloris en fondu (`tone`,
// lus aussi par les bulles).

export const flaskRuntime = {
  x: 0,
  y: 0,
  radius: 0,
  worldX: 0,
  worldY: 0,
  scale: 1,
  visible: false,
  tone: { whiten: 1, shift: 0, foam: 0 },
  toneReady: false,
};
