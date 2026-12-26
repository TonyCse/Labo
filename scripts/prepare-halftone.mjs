// Relève les amas de trame de la maquette de référence de /bizarre (docs/da-v3/bizarre-bleu.png) :
// rayon de chaque point noir sur la grille du fond (pas et phase de BZ_TUNING.dots), pour que le fond
// soit, au repos et en 1670 × 942, celui de la maquette point pour point. Les points masqués par le
// mot sont reconstitués d'après leurs voisins. Écrit src/features/bizarre/halftone.constants.ts.
//
// Usage : npm run bizarre:halftone
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'docs/da-v3/bizarre-bleu.png');
const OUTPUT = path.join(ROOT, 'src/features/bizarre/halftone.constants.ts');

/** Grille du fond (= BZ_TUNING.dots de src/features/bizarre/config.ts). */
const PITCH = 18.3;
const OFFSET_X = 17.8;
const OFFSET_Y = 9.7;
/** Papier et encre de la maquette (luminance). */
const PAPER = 254;
const INK = 5;
/** Zones de recherche des quatre amas (px de la maquette) : le reste de l'image est ignoré. */
const SEARCH = [
  [360, 90, 650, 350],
  [150, 250, 255, 350],
  [1185, 245, 1375, 375],
  [1495, 500, 1650, 640],
];
/** Rayons codés au dixième de px, un caractère par point ('.' = pas de point noir). */
const ALPHABET = '.123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#';

/** Décodage PNG minimal : 8 bits, RGB ou RGBA, non entrelacé. Retourne la luminance. */
function decodePng(bytes) {
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const depth = bytes[24];
  const colorType = bytes[25];
  if (depth !== 8 || (colorType !== 2 && colorType !== 6) || bytes[28] !== 0) {
    throw new Error(`PNG non pris en charge (profondeur ${depth}, type ${colorType})`);
  }
  const channels = colorType === 6 ? 4 : 3;
  const chunks = [];
  for (let i = 8; i < bytes.length; ) {
    const length = bytes.readUInt32BE(i);
    const type = bytes.toString('ascii', i + 4, i + 8);
    if (type === 'IDAT') chunks.push(bytes.subarray(i + 8, i + 8 + length));
    i += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let value = row[x];
      if (filter === 1) value += a;
      else if (filter === 2) value += b;
      else if (filter === 3) value += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        value += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      pixels[y * stride + x] = value & 255;
    }
  }
  const luma = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const p = i * channels;
    luma[i] = 0.2126 * pixels[p] + 0.7152 * pixels[p + 1] + 0.0722 * pixels[p + 2];
  }
  return { width, height, luma };
}

const { width, height, luma } = decodePng(await readFile(SOURCE));
const at = (x, y) => luma[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))];

/**
 * Points noirs d'une zone : taches d'encre (couverture > 0,3) rangées dans la case la plus proche de
 * la grille régulière (celle de la maquette se déforme de quelques px d'un endroit à l'autre), rayon
 * = aire couverte. Les grandes taches (le mot) masquent les cases voisines : rayon inconnu (NaN).
 */
function measureZone([x0, y0, x1, y1], col0, row0, cols, rows) {
  const w = x1 - x0;
  const h = y1 - y0;
  const cover = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) cover[y * w + x] = Math.min(1, Math.max(0, (PAPER - at(x0 + x, y0 + y)) / (PAPER - INK)));
  }
  const label = new Int32Array(w * h).fill(-1);
  const grid = Array.from({ length: rows }, () => new Array(cols).fill(0));
  const occluders = [];
  let next = 0;
  for (let start = 0; start < w * h; start++) {
    if (cover[start] <= 0.3 || label[start] >= 0) continue;
    const pixels = [start];
    label[start] = next;
    for (let k = 0; k < pixels.length; k++) {
      const i = pixels[k];
      const x = i % w;
      const y = (i - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (cover[j] > 0.3 && label[j] < 0) {
          label[j] = next;
          pixels.push(j);
        }
      }
    }
    next++;
    if (pixels.length > 200) {
      occluders.push(...pixels);
      continue;
    }
    // Un point est rond : un éclat du bord du mot (filet, coin) est écarté
    const xs = pixels.map((i) => i % w);
    const ys = pixels.map((i) => Math.floor(i / w));
    const bw = Math.max(...xs) - Math.min(...xs) + 1;
    const bh = Math.max(...ys) - Math.min(...ys) + 1;
    if (Math.max(bw, bh) > 1.6 * Math.min(bw, bh) + 1 || pixels.length < 0.45 * bw * bh) {
      occluders.push(...pixels);
      continue;
    }
    let sx = 0;
    let sy = 0;
    let sw = 0;
    for (const i of pixels) {
      sx += (i % w) * cover[i];
      sy += Math.floor(i / w) * cover[i];
      sw += cover[i];
    }
    const cx = sx / sw;
    const cy = sy / sw;
    let area = 0;
    for (let y = Math.floor(cy - 7); y <= Math.ceil(cy + 7); y++) {
      for (let x = Math.floor(cx - 7); x <= Math.ceil(cx + 7); x++) {
        if (x < 0 || y < 0 || x >= w || y >= h || Math.hypot(x - cx, y - cy) > 6.5) continue;
        if (cover[y * w + x] > 0.06) area += cover[y * w + x];
      }
    }
    const col = Math.round((x0 + cx - OFFSET_X) / PITCH) - col0;
    const row = Math.round((y0 + cy - OFFSET_Y) / PITCH) - row0;
    if (row < 0 || col < 0 || row >= rows || col >= cols) continue;
    grid[row][col] = Math.max(grid[row][col], Math.sqrt(area / Math.PI));
  }
  // Cases proches du mot : inconnues
  for (const i of occluders) {
    const x = x0 + (i % w);
    const y = y0 + Math.floor(i / w);
    const col = Math.round((x - OFFSET_X) / PITCH) - col0;
    const row = Math.round((y - OFFSET_Y) / PITCH) - row0;
    for (let j = row - 1; j <= row + 1; j++) {
      for (let k = col - 1; k <= col + 1; k++) {
        if (j < 0 || k < 0 || j >= rows || k >= cols || grid[j][k] > 0) continue;
        const nx = OFFSET_X + (col0 + k) * PITCH;
        const ny = OFFSET_Y + (row0 + j) * PITCH;
        if (Math.hypot(nx - x, ny - y) < 9) grid[j][k] = Number.NaN;
      }
    }
  }
  return grid;
}

const encode = (r) => ALPHABET[Math.max(0, Math.min(ALPHABET.length - 1, Math.round(r * 10)))];

const maps = SEARCH.map(([x0, y0, x1, y1]) => {
  const col0 = Math.round((x0 - OFFSET_X) / PITCH);
  const row0 = Math.round((y0 - OFFSET_Y) / PITCH);
  const col1 = Math.round((x1 - OFFSET_X) / PITCH);
  const row1 = Math.round((y1 - OFFSET_Y) / PITCH);
  let grid = measureZone([x0, y0, x1, y1], col0, row0, col1 - col0 + 1, row1 - row0 + 1);
  // Points masqués : au bord de l'amas, moyenne des points noirs voisins ; plus loin sous le mot, rien
  const known = grid;
  grid = known.map((line, j) =>
    line.map((value, i) => {
      if (!Number.isNaN(value)) return value;
      const near = [];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const v = known[j + dj]?.[i + di];
        if (v !== undefined && v > 0) near.push(v);
      }
      return near.length >= 2 ? near.reduce((a, b) => a + b, 0) / near.length : 0;
    }),
  );
  // Cadre resserré sur les points noirs, une rangée vide autour (l'interpolation y retombe à 0)
  let top = Infinity;
  let bottom = -Infinity;
  let left = Infinity;
  let right = -Infinity;
  let sum = 0;
  let sx = 0;
  let sy = 0;
  grid.forEach((line, j) =>
    line.forEach((v, i) => {
      if (v <= 0) return;
      top = Math.min(top, j);
      bottom = Math.max(bottom, j);
      left = Math.min(left, i);
      right = Math.max(right, i);
      const w = v * v;
      sum += w;
      sx += w * (OFFSET_X + (col0 + i) * PITCH);
      sy += w * (OFFSET_Y + (row0 + j) * PITCH);
    }),
  );
  const rows = [];
  for (let j = top - 1; j <= bottom + 1; j++) {
    let text = '';
    for (let i = left - 1; i <= right + 1; i++) text += encode(grid[j]?.[i] ?? 0);
    rows.push(text);
  }
  return {
    col: col0 + left - 1,
    row: row0 + top - 1,
    x: Math.round((sx / sum) * 10) / 10,
    y: Math.round((sy / sum) * 10) / 10,
    rows,
  };
});

const body = maps
  .map(
    (m) =>
      `  {\n    col: ${m.col},\n    row: ${m.row},\n    x: ${m.x},\n    y: ${m.y},\n    rows: [\n${m.rows
        .map((r) => `      '${r}',`)
        .join('\n')}\n    ],\n  },`,
  )
  .join('\n');

await writeFile(
  OUTPUT,
  `// Généré par \`npm run bizarre:halftone\` (scripts/prepare-halftone.mjs) depuis
// docs/da-v3/bizarre-bleu.png : ne pas modifier à la main.
// Amas de trame : première colonne et rangée sur la grille du fond, centre (px de la maquette,
// moyenne pondérée par l'aire des points), rayons en dixièmes de px (un caractère par point).

export const HALFTONE_PITCH = ${PITCH};
export const HALFTONE_OFFSET = [${OFFSET_X}, ${OFFSET_Y}] as const;
export const HALFTONE_ALPHABET = '${ALPHABET}';

export const HALFTONE_MAPS = [
${body}
] as const;
`,
);
console.log(`${OUTPUT} : ${maps.length} amas, ${maps.map((m) => `${m.rows[0].length}×${m.rows.length}`).join(', ')}`);
