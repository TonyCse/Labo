/** Bruit 1D organique (somme de sinus aux fréquences incommensurables), dans [-1, 1]. */
export function organicNoise(t: number, seed = 0): number {
  return (
    Math.sin(t + seed * 1.7) * 0.5 +
    Math.sin(t * 2.137 + seed * 3.1) * 0.3 +
    Math.sin(t * 4.317 + seed * 5.3) * 0.2
  );
}

export function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Pseudo-aléatoire déterministe (mulberry32) pour des distributions stables. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
