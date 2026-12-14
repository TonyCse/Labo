// Effets ponctuels demandés par les scènes (sans React) : onde de choc du post-traitement
// (Effects) et secousse de la caméra (CameraRig). `performance.now()` reste dans ce module
// (règle react-hooks/purity).

export const fxRuntime = {
  /** Onde de choc : incrémenter `id` la déclenche, au point du monde (x, y, z). */
  shock: { id: 0, x: 0, y: 0, z: 0, amplitude: 0.06 },
  shake: { at: 0, amount: 0, duration: 0 },
  /** Part de l'écran couverte par la fumée de T1 (0 → 1) : l'occlusion ambiante s'y éteint. */
  smoke: 0,
};

export function requestShockwave(x: number, y: number, z: number, amplitude = 0.06) {
  fxRuntime.shock = { id: fxRuntime.shock.id + 1, x, y, z, amplitude };
}

/** Secousse de la caméra : amplitude en unités scène, durée en secondes. */
export function shakeCamera(amount: number, duration = 0.55) {
  fxRuntime.shake = { at: performance.now(), amount, duration };
}

const offset = { x: 0, y: 0 };

/** Décalage de la caméra dû à la secousse en cours (amortie). */
export function shakeOffset(): { x: number; y: number } {
  const { at, amount, duration } = fxRuntime.shake;
  const age = (performance.now() - at) / 1000;
  if (amount === 0 || age > duration) {
    offset.x = 0;
    offset.y = 0;
    return offset;
  }
  const decay = Math.pow(1 - age / duration, 2) * amount;
  offset.x = Math.sin(age * 71) * decay;
  offset.y = Math.cos(age * 57 + 1.3) * decay * 0.8;
  return offset;
}
