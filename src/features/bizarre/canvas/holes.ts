// Trou du R du mot final (sans three) : dans le masque du mot, les zones de fond enfermées par une lettre
// (contreformes : R, A d'EURÊKA) ; la plus à gauche est celle du R. Son point le plus profond (le plus loin
// des lettres, lu dans le champ de distance) est le centre du zoom, sa profondeur borne le grossissement.

export interface Counter {
  /** Point le plus profond (px CSS) et sa distance aux lettres (px). */
  x: number;
  y: number;
  radius: number;
  /** Zone du trou dans le masque (octet par texel, élargie de 2 texels sous les lettres). */
  region: Uint8Array;
}

/** Contreforme plus petite que cette part du masque : un creux d'anticrénelage, pas un trou. */
const MIN_SHARE = 0.0006;

/**
 * Contreforme la plus à gauche du masque `alpha` (`width` × `height` texels, `res` texels par px, coin
 * `left`, `top` en px CSS) ; `sdf` : distance aux lettres en texels (positive hors des lettres).
 */
export function findCounter(alpha: Uint8Array, width: number, height: number, sdf: Float32Array, res: number, left: number, top: number): Counter | null {
  const n = width * height;
  // 0 : pas encore vu ; -1 : lettre ; -2 : fond relié au bord ; k > 0 : contreforme k
  const label = new Int32Array(n);
  const stack = new Int32Array(n);
  for (let i = 0; i < n; i++) if (alpha[i] >= 128) label[i] = -1;
  const fill = (seed: number, id: number) => {
    let top_ = 0;
    stack[top_++] = seed;
    label[seed] = id;
    let area = 0;
    let best = seed;
    let minX = width;
    while (top_ > 0) {
      const i = stack[--top_];
      area++;
      const x = i % width;
      if (x < minX) minX = x;
      if (sdf[i] > sdf[best]) best = i;
      if (x > 0 && label[i - 1] === 0) {
        label[i - 1] = id;
        stack[top_++] = i - 1;
      }
      if (x < width - 1 && label[i + 1] === 0) {
        label[i + 1] = id;
        stack[top_++] = i + 1;
      }
      if (i >= width && label[i - width] === 0) {
        label[i - width] = id;
        stack[top_++] = i - width;
      }
      if (i < n - width && label[i + width] === 0) {
        label[i + width] = id;
        stack[top_++] = i + width;
      }
    }
    return { area, best, minX };
  };
  // Fond relié au bord (le masque a une marge vide tout autour)
  for (let x = 0; x < width; x++) {
    if (label[x] === 0) fill(x, -2);
    if (label[n - width + x] === 0) fill(n - width + x, -2);
  }
  for (let y = 0; y < height; y++) {
    if (label[y * width] === 0) fill(y * width, -2);
    if (label[y * width + width - 1] === 0) fill(y * width + width - 1, -2);
  }
  let chosen: { id: number; best: number; minX: number } | null = null;
  let id = 0;
  for (let i = 0; i < n; i++) {
    if (label[i] !== 0) continue;
    id++;
    const found = fill(i, id);
    if (found.area < Math.max(30, MIN_SHARE * n)) continue;
    if (!chosen || found.minX < chosen.minX) chosen = { id, best: found.best, minX: found.minX };
  }
  if (!chosen) return null;
  // Zone du trou, élargie sous les lettres : son bord vient du champ de distance, pas du masque
  let region = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (label[i] === chosen.id) region[i] = 255;
  for (let pass = 0; pass < 2; pass++) {
    const grown = region.slice();
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (region[i]) continue;
        if ((x > 0 && region[i - 1]) || (x < width - 1 && region[i + 1]) || (y > 0 && region[i - width]) || (y < height - 1 && region[i + width])) grown[i] = 255;
      }
    }
    region = grown;
  }
  const bx = chosen.best % width;
  const by = Math.floor(chosen.best / width);
  return { x: left + (bx + 0.5) / res, y: top + (by + 0.5) / res, radius: sdf[chosen.best] / res, region };
}
