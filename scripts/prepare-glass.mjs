// Relève le verre du bouton « Explorer le lab » sur la maquette de référence de /bizarre
// (docs/da-v3/bizarre-bleu.png) : chaque pixel du bouton et de son halo est décomposé en trois parts,
//   couleur = g × papier − α × (papier − accent) − λ × (papier − ton clair)
// (g : lumière gardée, α : part de l'accent, λ : part du ton clair du coloris bleu), résolues exactement
// (trois canaux, trois inconnues). Le shader du bouton les rejoue avec le coloris courant : les quatre
// maquettes ont le même verre (vérifié en recolorant le bleu en lilas, jaune et noir). Le texte du
// bouton, l'accroche et les points du fond sont effacés (diffusion depuis les voisins), le halo prolongé
// vers le haut sous l'accroche, puis éteint en douceur vers les bords de la carte.
// Écrit public/bizarre/glass-button.png (RGB : g, α, λ quantifiés) et src/features/bizarre/glass.constants.ts.
//
// Usage : npm run bizarre:glass
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'docs/da-v3/bizarre-bleu.png');
const IMAGE = path.join(ROOT, 'public/bizarre/glass-button.png');
const OUTPUT = path.join(ROOT, 'src/features/bizarre/glass.constants.ts');

/** Coloris bleu de la maquette (PALETTE de src/features/bizarre/config.ts) : accent et ton clair. */
const ACCENT = [0x00, 0x61, 0xfe];
const LIGHT = [0x03, 0xa3, 0xfe];
/** Pilule de la maquette (px) : bords gauche / droit, haut / bas (filets du contour). */
const LEFT = 610.5;
const RIGHT = 1052;
const TOP = 810.5;
const BOTTOM = 881;
/** Carte relevée (px de la maquette) ; au-dessus de `CLEAR`, l'accroche : halo prolongé. */
const X0 = 530;
const X1 = 1136;
const Y0 = 758;
const Y1 = 942;
const CLEAR = 782;
/** Bande du texte du bouton (px de la maquette : gauche, haut, droite, bas). */
const TEXT = [663, 823, 1020, 866];
/** Décroissance du halo prolongé vers le haut (px), extinction vers les bords de la carte (px). */
const EXTEND = 26;
const TAPER = 18;

/** Décodage PNG minimal : 8 bits, RGB ou RGBA, non entrelacé. Retourne les canaux RVB (0 → 1). */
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
  const rgb = (x, y) => {
    const p = (y * width + x) * channels;
    return [pixels[p] / 255, pixels[p + 1] / 255, pixels[p + 2] / 255];
  };
  return { width, height, rgb };
}

/** Encodage PNG minimal : RGB 8 bits, filtre « haut » (carte lisse : bonne compression). */
function encodePng(width, height, data) {
  const table = new Int32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  const crc = (buffer) => {
    let c = -1;
    for (const byte of buffer) c = table[(c ^ byte) & 255] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type, body) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'ascii');
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), body])), 0);
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = y > 0 ? 2 : 0;
    for (let x = 0; x < stride; x++) {
      const value = data[y * stride + x];
      raw[y * (stride + 1) + 1 + x] = y > 0 ? (value - data[(y - 1) * stride + x]) & 255 : value;
    }
  }
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Inverse d'une matrice 3 × 3 (lignes). */
function invert(m) {
  const [[a, b, c], [d, e, f], [g, h, i]] = m;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
}

const image = decodePng(await readFile(SOURCE));
const W = X1 - X0;
const H = Y1 - Y0;
const N = W * H;
const g = new Float32Array(N);
const alpha = new Float32Array(N);
const lambda = new Float32Array(N);

// Décomposition : couleur = g − α (1 − accent) − λ (1 − clair), canal par canal (papier blanc)
const solve = invert([0, 1, 2].map((k) => [1, -(1 - ACCENT[k] / 255), -(1 - LIGHT[k] / 255)]));
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const c = image.rgb(X0 + x, Y0 + y);
    const i = y * W + x;
    g[i] = solve[0][0] * c[0] + solve[0][1] * c[1] + solve[0][2] * c[2];
    alpha[i] = solve[1][0] * c[0] + solve[1][1] * c[1] + solve[1][2] * c[2];
    lambda[i] = solve[2][0] * c[0] + solve[2][1] * c[1] + solve[2][2] * c[2];
  }
}


// Distance signée à la pilule de la maquette (px, négative dedans)
const cx = (LEFT + RIGHT) / 2;
const cy = (TOP + BOTTOM) / 2;
const radius = (BOTTOM - TOP) / 2;
const segment = (RIGHT - LEFT) / 2 - radius;
const distance = (x, y) => {
  const dx = Math.max(Math.abs(x - cx) - segment, 0);
  return Math.hypot(dx, y - cy) - radius;
};

// Pixels à effacer : texte du bouton (sombre dans le verre), points du fond et accroche (hors du verre)
const mask = new Uint8Array(N);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const d = distance(X0 + x + 0.5, Y0 + y + 0.5);
    if (d < -1.5 && g[i] < 0.9) mask[i] = 2;
    else if (d > 1.5 && g[i] < 0.975) mask[i] = 1;
  }
}
// Élargi : deux px autour du texte (son liseré antialiasé fausse α et λ), un autour des points
const grown = mask.slice();
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const m = mask[y * W + x];
    if (!m) continue;
    const reach = m === 2 ? 2 : 1;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < W && yy < H) grown[yy * W + xx] = 1;
      }
    }
  }
}
// Texte du bouton : toute sa bande est refaite (son liseré clair ferait des taches sous un autre texte)
for (let y = TEXT[1] - Y0; y < TEXT[3] - Y0; y++) grown.fill(1, y * W + TEXT[0] - X0, y * W + TEXT[2] - X0);
// Accroche : tout ce qui est au-dessus de `CLEAR` est refait (halo prolongé)
for (let y = 0; y < CLEAR - Y0; y++) grown.fill(1, y * W, (y + 1) * W);

// Effacement par diffusion (moyenne des voisins, répétée) ; départ : moyenne de la rangée valide
for (const field of [g, alpha, lambda]) {
  for (let y = 0; y < H; y++) {
    let sum = 0;
    let count = 0;
    for (let x = 0; x < W; x++) {
      if (!grown[y * W + x]) {
        sum += field[y * W + x];
        count++;
      }
    }
    const mean = count ? sum / count : field === g ? 1 : 0;
    for (let x = 0; x < W; x++) if (grown[y * W + x]) field[y * W + x] = mean;
  }
  for (let pass = 0; pass < 1500; pass++) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!grown[i]) continue;
        const left = x > 0 ? field[i - 1] : field[i + 1];
        const right = x < W - 1 ? field[i + 1] : field[i - 1];
        const up = y > 0 ? field[i - W] : field[i + W];
        const down = y < H - 1 ? field[i + W] : field[i - W];
        field[i] = (left + right + up + down) / 4;
      }
    }
  }
}

// Halo sous l'accroche : prolongé depuis la première rangée dégagée (adoucie le long de la rangée : pas
// de traînées), décroissance exponentielle
const clearRow = CLEAR - Y0;
const start = [g, alpha, lambda].map((field) =>
  Float32Array.from({ length: W }, (_, x) => {
    let sum = 0;
    let count = 0;
    for (let dx = -12; dx <= 12; dx++) {
      const xx = Math.min(W - 1, Math.max(0, x + dx));
      sum += field[clearRow * W + xx];
      count++;
    }
    return sum / count;
  }),
);
for (let y = 0; y < clearRow; y++) {
  const fall = Math.exp(-(clearRow - y) / EXTEND);
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    g[i] = 1 - (1 - start[0][x]) * fall;
    alpha[i] = start[1][x] * fall;
    lambda[i] = start[2][x] * fall;
  }
}

// Extinction vers les bords de la carte (rien de plus que le papier au-delà)
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const edge = Math.min(x + 0.5, W - x - 0.5, y + 0.5, H - y - 0.5);
    const t = Math.min(1, edge / TAPER);
    const w = t * t * (3 - 2 * t);
    g[i] = 1 - (1 - g[i]) * w;
    alpha[i] *= w;
    lambda[i] *= w;
  }
}

// Quantification : chaque part ramenée à son étendue (constantes écrites à côté)
const ranges = [g, alpha, lambda].map((field) => {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of field) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return [Math.floor(lo * 1000) / 1000, Math.ceil(hi * 1000) / 1000];
});
const data = new Uint8Array(N * 3);
[g, alpha, lambda].forEach((field, k) => {
  const [lo, hi] = ranges[k];
  for (let i = 0; i < N; i++) data[i * 3 + k] = Math.round(((field[i] - lo) / (hi - lo)) * 255);
});
await writeFile(IMAGE, encodePng(W, H, data));

const fixed = (v) => Number(v.toFixed(3));
await writeFile(
  OUTPUT,
  `// Généré par \`npm run bizarre:glass\` (scripts/prepare-glass.mjs) depuis
// docs/da-v3/bizarre-bleu.png : ne pas modifier à la main.
// Verre du bouton relevé sur la maquette : carte public/bizarre/glass-button.png (RVB = g, α, λ,
// chacun ramené de son étendue \`GLASS_MAP.ranges\` à 0 → 1), pilule de la maquette (px).

export const GLASS_MAP = {
  url: '/bizarre/glass-button.png',
  /** Carte : coin haut gauche et taille (px de la maquette). */
  x: ${X0},
  y: ${Y0},
  width: ${W},
  height: ${H},
  /** Pilule : centre, rayon des bouts, demi-longueur du plat (px de la maquette). */
  cx: ${fixed(cx)},
  cy: ${fixed(cy)},
  radius: ${fixed(radius)},
  segment: ${fixed(segment)},
  /** Étendues de g, α, λ. */
  ranges: [${ranges.map(([lo, hi]) => `[${lo}, ${hi}]`).join(', ')}],
} as const;
`,
);
console.log(`carte ${W} × ${H}, étendues ${JSON.stringify(ranges)}`);
