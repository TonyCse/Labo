// Champ de distance signé d'un masque (sans three) : transformée de distance euclidienne exacte
// (Felzenszwalb et Huttenlocher, deux passes 1D), décalage sous le texel tiré de l'anticrénelage du
// masque (comme TinySDF). Sert au mot liquide de la fin (ménisque, fusion avec les gouttes).

const INF = 1e20;

/** Transformée 1D des distances au carré, en place, le long d'une ligne ou d'une colonne. */
function edt1d(grid: Float64Array, offset: number, stride: number, length: number, f: Float64Array, v: Uint16Array, z: Float64Array) {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = grid[offset];
  for (let q = 1, k = 0, s = 0; q < length; q++) {
    f[q] = grid[offset + q * stride];
    const q2 = q * q;
    do {
      const r = v[k];
      s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    const qr = q - r;
    grid[offset + q * stride] = f[r] + qr * qr;
  }
}

function edt(grid: Float64Array, width: number, height: number, f: Float64Array, v: Uint16Array, z: Float64Array) {
  for (let x = 0; x < width; x++) edt1d(grid, x, width, height, f, v, z);
  for (let y = 0; y < height; y++) edt1d(grid, y * width, 1, width, f, v, z);
}

/**
 * Distance signée (texels, positive dehors) au bord du masque `alpha` (0 → 255 par texel, `width` ×
 * `height`, rangées de haut en bas).
 */
export function maskToSdf(alpha: Uint8Array | Uint8ClampedArray, width: number, height: number) {
  const size = width * height;
  const outer = new Float64Array(size);
  const inner = new Float64Array(size);
  for (let i = 0; i < size; i++) {
    const a = alpha[i] / 255;
    if (a >= 1) {
      outer[i] = 0;
      inner[i] = INF;
    } else if (a <= 0) {
      outer[i] = INF;
      inner[i] = 0;
    } else {
      const d = 0.5 - a;
      outer[i] = d > 0 ? d * d : 0;
      inner[i] = d < 0 ? d * d : 0;
    }
  }
  const n = Math.max(width, height);
  const f = new Float64Array(n);
  const v = new Uint16Array(n);
  const z = new Float64Array(n + 1);
  edt(outer, width, height, f, v, z);
  edt(inner, width, height, f, v, z);
  const out = new Float32Array(size);
  for (let i = 0; i < size; i++) out[i] = Math.sqrt(outer[i]) - Math.sqrt(inner[i]);
  return out;
}

/**
 * Flou gaussien séparable (en place, `sigma` en texels) : la distance tirée d'un masque crénelé ondule
 * le long des diagonales (escalier des texels), ce qui strie les reflets ; une distance reste presque
 * linéaire près du bord, le flou n'arrondit que les angles.
 */
export function blurField(field: Float32Array, width: number, height: number, sigma: number) {
  const radius = Math.max(1, Math.ceil(sigma * 2.5));
  const kernel = new Float32Array(radius * 2 + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) sum += kernel[i + radius] = Math.exp(-(i * i) / (2 * sigma * sigma));
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum;
  const line = new Float32Array(Math.max(width, height));
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) acc += kernel[k + radius] * field[row + Math.min(width - 1, Math.max(0, x + k))];
      line[x] = acc;
    }
    field.set(line.subarray(0, width), row);
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) acc += kernel[k + radius] * field[Math.min(height - 1, Math.max(0, y + k)) * width + x];
      line[y] = acc;
    }
    for (let y = 0; y < height; y++) field[y * width + x] = line[y];
  }
}
