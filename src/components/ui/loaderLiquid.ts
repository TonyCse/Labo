import { NOISE_GLSL } from '@/components/background/shaders/noise';

// Liquide du chargement en WebGL brut (sans three : il part avant la scène). Mêmes principes que le
// liquide de la fiole (flask/shaders/liquid.ts) : le fond est multiplié par la transmittance de
// Beer-Lambert (épaisseur traversée dans chaque lettre, vue comme un tube de verre), puis lumière
// ajoutée : diffusion sous la surface, nappe vue d'en haut qui reflète le studio (houle à crêtes
// pointues : lignes claires et sombres, éclats), ménisque, caustiques, foyer au fond, bords profonds,
// bulles ; par-dessus, le verre des lettres (reflets de fenêtre, parois). Coordonnées : celles du
// viewBox du SVG (y vers le bas), en unités de police (100 px).

export const LOADER_BUBBLES = 16;

export interface LoaderLiquidOptions {
  word: string;
  font: string;
  /** Rectangle du viewBox (x, y, largeur, hauteur). */
  view: [number, number, number, number];
  /** Haut et bas des glyphes (unités du viewBox). */
  top: number;
  bottom: number;
  color: string;
  deep: string;
  light: string;
  background: string;
  dark: boolean;
}

export interface LoaderLiquidFrame {
  time: number;
  level: number;
  amp: number;
  /** Vitesse de la houle. */
  speed: number;
  /** Bulles : x, y, rayon, vivante (1) ou non (0). */
  bubbles: Float32Array;
}

export interface LoaderLiquid {
  render(frame: LoaderLiquidFrame): void;
  resize(width: number, height: number): void;
  /** `keepContext` : le contexte resservira (mesure refaite avec la vraie police). */
  dispose(keepContext?: boolean): void;
}

/** Réglages du rendu (proches de `liquid` dans config/experience.ts, à l'échelle des lettres). */
export const LOADER_LOOK = {
  /** Transmittance au cœur d'un trait = couleur^density. */
  density: 1.25,
  /** Rayon du tube (part de la hauteur des glyphes) : au-delà, le trait est plat. */
  tube: 0.11,
  /** Nappe vue d'en haut : hauteur (part de la hauteur), assombrissement, profondeur traversée. */
  band: 0.09,
  bandShade: 0.9,
  bandDepth: 0.35,
  scatter: 0.12,
  envIntensity: 1,
  specular: 3,
  caustics: 0.2,
  focus: 0.7,
  rim: 1,
  meniscus: 0.6,
  /** Remontée du ménisque contre les parois (part de la hauteur) et sa largeur. */
  meniscusRise: 0.035,
  meniscusWidth: 0.04,
  ripple: 0.006,
  glow: 1.1,
  /** Verre : teinte des lettres vides, reflets de fenêtre, parois. */
  glassTint: 0.06,
  glassGlint: 0.75,
  glassWall: 0.38,
} as const;

/** Houle commune au shader et au JS (bord avant de la surface, z = 1) : vague exp-sinus de la fiole. */
const sharpWave = (x: number) => (Math.exp(Math.sin(x) - 1) - 0.466) * 1.5;

export function loaderWave(x: number, z: number, time: number, amp: number, height: number, speed: number) {
  const k1 = (Math.PI * 2) / (height * 2.3);
  const k2 = (Math.PI * 2) / (height * 0.95);
  const k3 = (Math.PI * 2) / (height * 0.37);
  return (
    amp * (0.62 * sharpWave(k1 * x + time * speed + z * 1.9) + 0.38 * sharpWave(k2 * x - time * speed * 1.37 + 1.7 + z * 2.9)) +
    LOADER_LOOK.ripple * height * Math.sin(k3 * x + time * 5.1 + z * 7.0)
  );
}

const VERTEX = /* glsl */ `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform sampler2D uMask;
uniform sampler2D uSdf;
uniform vec4 uView;
uniform float uSdfRange;
uniform float uSdfStep;
uniform float uPx;
uniform float uTime;
uniform float uLevel;
uniform float uAmp;
uniform float uSpeed;
uniform float uHeight;
uniform float uTop;
uniform float uBottom;
uniform vec3 uColor;
uniform vec3 uDeep;
uniform vec3 uLight;
uniform vec3 uBg;
uniform float uDark;
uniform vec4 uBubbles[${LOADER_BUBBLES}];
uniform float uDensity;
uniform float uTube;
uniform float uBand;
uniform float uBandShade;
uniform float uBandDepth;
uniform float uScatter;
uniform float uEnvIntensity;
uniform float uSpecular;
uniform float uCaustics;
uniform float uFocus;
uniform float uRim;
uniform float uMeniscus;
uniform float uMenRise;
uniform float uMenWidth;
uniform float uRipple;
uniform float uGlow;
uniform float uGlassTint;
uniform float uGlassGlint;
uniform float uGlassWall;

${NOISE_GLSL}

float sharpWave(float x) {
  return (exp(sin(x) - 1.0) - 0.466) * 1.5;
}

// Surface : decalage vertical (unites, vers le bas) au point x, profondeur z (0 bord lointain, 1 bord avant)
float waveAt(float x, float z) {
  float k1 = 6.2831853 / (uHeight * 2.3);
  float k2 = 6.2831853 / (uHeight * 0.95);
  float k3 = 6.2831853 / (uHeight * 0.37);
  return uAmp * (0.62 * sharpWave(k1 * x + uTime * uSpeed + z * 1.9)
    + 0.38 * sharpWave(k2 * x - uTime * uSpeed * 1.37 + 1.7 + z * 2.9))
    + uRipple * uHeight * sin(k3 * x + uTime * 5.1 + z * 7.0);
}

// Houle vue d'en haut (reflets seulement) : trois trains a cretes surtout paralleles a l'ecran, comme
// dans la fiole ; chaque pente renvoie le haut clair ou l'horizon sombre du studio
float swellAt(float x, float z) {
  float k = 6.2831853 / uHeight;
  float t = uTime * uSpeed / 2.2;
  return (0.03 + uAmp / uHeight) * uHeight * 0.5 * (
    sharpWave(k * 0.45 * x + z * 9.0 + t * 1.2)
    + 0.6 * sharpWave(-k * 0.9 * x + z * 6.0 + t * 0.9 + 1.7)
    + 0.35 * sharpWave(k * 1.8 * x + z * 3.0 - t * 1.5 + 0.6))
    + uRipple * uHeight * sin(k * 2.7 * x + z * 7.0 + uTime * 5.1);
}

float sdfAt(vec2 p) {
  return (texture2D(uSdf, (p - uView.xy) / uView.zw).r - 0.5) * 2.0 * uSdfRange;
}

// Reseau de caustiques (cretes de bruit animees), comme sur la paroi de la fiole
float caustic(vec2 p) {
  float a = 1.0 - abs(snoise(p * 2.2 + vec2(uTime * 0.21, uTime * 0.3)));
  float b = 1.0 - abs(snoise(p * 4.1 - vec2(uTime * 0.27, -uTime * 0.18) + 3.7));
  return pow(a, 10.0) * 0.8 + pow(b, 12.0) * 0.45;
}

vec3 toSrgb(vec3 c) {
  c = max(c, 0.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  vec2 p = uView.xy + uv * uView.zw;
  float cover = texture2D(uMask, uv).a;
  if (cover < 0.002) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float d = max(sdfAt(p), 0.0);
  float e = uSdfStep;
  vec2 g = vec2(sdfAt(p + vec2(e, 0.0)) - sdfAt(p - vec2(e, 0.0)), sdfAt(p + vec2(0.0, e)) - sdfAt(p - vec2(0.0, e)));
  vec2 outward = -g / max(length(g), 1e-5);

  // Lettre = tube de verre : profil circulaire jusqu'a uTube, plat au-dela
  float s = 1.0 - clamp(d / uTube, 0.0, 1.0);
  float nz = sqrt(max(1.0 - s * s, 0.0));
  vec3 n = normalize(vec3(outward * s, nz));
  vec3 V = vec3(0.0, 0.0, 1.0);

  // Surface libre : nappe vue d'en haut entre le bord lointain et le bord avant, menisque aux parois
  float men = uMenRise * uHeight * exp(-d / (uMenWidth * uHeight));
  float band = uBand * uHeight;
  float z = 1.0;
  for (int i = 0; i < 4; i++) {
    z = (p.y - (uLevel - men - band) - waveAt(p.x, clamp(z, 0.0, 1.0)) * mix(0.85, 1.0, clamp(z, 0.0, 1.0))) / band;
  }
  float front = uLevel - men + waveAt(p.x, 1.0);
  bool inBand = z >= 0.0 && p.y < front;
  bool inLiquid = p.y >= front;

  vec3 sigma = -log(clamp(uColor, vec3(0.004), vec3(0.999))) * uDensity;
  vec3 col;
  if (inLiquid || inBand) {
    float depth = max(p.y - front, 0.0);
    float sink = clamp((p.y - uLevel) / max(uBottom - uLevel, uHeight * 0.05), 0.0, 1.0);
    vec3 T;
    vec3 light;
    if (inBand) {
      // Nappe : la lumiere qui en ressort n'a traverse que la couche eclairee sous la surface
      float zc = clamp(z, 0.0, 1.0);
      const float ELEV = 0.28;
      float span = band / ELEV;
      float hx = (swellAt(p.x + 0.6, zc) - swellAt(p.x - 0.6, zc)) / 1.2;
      float hz = (swellAt(p.x, zc + 0.04) - swellAt(p.x, zc - 0.04)) / (0.08 * span);
      // Hauteur = -decalage ; normale monde (x droite, y haut, z vers l'ecran)
      vec3 sn = normalize(vec3(hx, 1.0, hz));
      vec3 sv = normalize(vec3(0.0, ELEV, sqrt(1.0 - ELEV * ELEV)));
      float ndv = clamp(dot(sn, sv), 0.0, 1.0);
      float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
      T = exp(-sigma * uBandDepth);
      vec3 deepN = uDeep / max(max(uDeep.r, uDeep.g), max(uDeep.b, 1e-3));
      col = uBg * T * mix(vec3(1.0), deepN, 0.35) * uBandShade * (1.0 - fres);
      light = uLight * uScatter * (1.0 - (T.r + T.g + T.b) / 3.0) * uBandShade;
      // Studio en reflet rasant : horizon sombre, haut clair ; chaque pente renvoie l'un ou l'autre
      vec3 R = reflect(-sv, sn);
      float sky = smoothstep(0.12, 0.42, R.y);
      vec3 backdrop = mix(vec3(0.1, 0.095, 0.09), vec3(1.0, 0.99, 0.97), sky);
      light += backdrop * (1.0 - uDark * 0.85) * fres * uEnvIntensity * (1.0 - uDark * 0.7);
      light += uDeep * fres * 0.25 * (1.0 - uDark);
      vec3 L1 = normalize(vec3(-0.37, 0.83, 0.41));
      vec3 L2 = normalize(vec3(0.2, 0.39, -0.9));
      float glint = pow(max(dot(reflect(-L1, sn), sv), 0.0), 400.0) + pow(max(dot(reflect(-L2, sn), sv), 0.0), 400.0) * 1.6;
      light += (uLight * 0.3 + 0.7) * glint * uSpecular * (1.0 - uDark * 0.5);
      // Menisque vu d'en haut : bord clair contre les parois
      light += (uLight * 0.6 + 0.4) * smoothstep(0.35, 0.95, s) * uMeniscus * 0.45;
    } else {
      // Volume : epaisseur traversee dans le tube, un peu plus longue vers le fond
      float len = (0.18 + 0.82 * nz) * (1.0 + 0.6 * sink);
      T = exp(-sigma * len);
      // Bords : en rasant la paroi, la refraction renvoie le sombre du studio
      col = uBg * T * mix(vec3(1.0), uDeep * 0.8, uRim * pow(s, 2.5) * 0.85);
      float absorbed = 1.0 - (T.r + T.g + T.b) / 3.0;
      light = uLight * uScatter * absorbed * (0.3 + 0.7 * exp(-depth / uHeight * 4.0));
      float meanT = (T.r + T.g + T.b) / 3.0;
      float fade = smoothstep(0.0, 0.04 * uHeight, depth) * (1.0 - smoothstep(0.25, 1.1, depth / uHeight));
      light += uLight * caustic(p / uHeight * 2.0) * uCaustics * fade * meanT;
      // Foyer : la lumiere entree par la surface converge au fond des traits
      light += uLight * sqrt(T) * uFocus * smoothstep(0.55, 1.0, sink) * nz;
      // Menisque : mince filet clair juste sous la surface
      light += (uLight * 0.7 + 0.3) * (1.0 - smoothstep(0.0, 0.03 * uHeight, depth)) * uMeniscus * 0.5;
      // Sombre : liquide lumineux, plus dense au coeur des traits et vers le fond
      light += uColor * uDark * uGlow * (0.35 + 0.65 * absorbed) * mix(0.45, 1.0, nz) * mix(1.0, 0.7, sink);
      // Bulles : air (moins d'absorption), lisere sombre, reflet net en haut a gauche
      for (int i = 0; i < ${LOADER_BUBBLES}; i++) {
        vec4 b = uBubbles[i];
        if (b.w < 0.5) continue;
        vec2 q = p - b.xy;
        float dist = length(q);
        if (dist > b.z + uPx * 2.0) continue;
        float inside = 1.0 - smoothstep(b.z - uPx, b.z + uPx, dist);
        float ring = smoothstep(b.z * 0.55, b.z, dist) * inside;
        float spot = 1.0 - smoothstep(0.0, b.z * 0.32, length(q - vec2(-0.34, -0.38) * b.z));
        float under = smoothstep(0.2, 0.9, q.y / b.z) * inside * (1.0 - ring);
        col = mix(col, uBg * mix(vec3(1.0), uColor, 0.35), inside * 0.55);
        col = mix(col, uDeep * uBg * 0.55, ring * 0.6);
        light += (uLight * 0.4 + 0.6) * (spot * 0.9 + under * 0.25) * inside;
      }
    }
    col += light;
  } else {
    // Verre vide : a peine teinte, plus sombre vers les parois
    col = uBg * (1.0 - uGlassTint * (0.6 + 0.4 * s)) + uDark * 0.018 * (0.4 + 0.6 * s);
  }

  // Verre des lettres : reflets du studio (fenetre a carreaux en haut a gauche), parois fines
  vec3 R = reflect(-V, n);
  float fresG = 0.04 + 0.96 * pow(1.0 - nz, 5.0);
  vec3 W = normalize(vec3(-0.5, -0.62, 0.6));
  float win = smoothstep(0.988, 0.996, dot(R, W));
  float soft = pow(max(dot(R, W), 0.0), 24.0);
  float topLight = smoothstep(-0.2, -0.8, R.y);
  vec3 glass = vec3(win * uGlassGlint + soft * 0.12 + topLight * fresG * 0.5) * (1.0 - uDark * 0.55);
  col += glass;
  float wall = 1.0 - smoothstep(0.0, 0.016 * uHeight, d);
  float inner = smoothstep(0.012 * uHeight, 0.02 * uHeight, d) * (1.0 - smoothstep(0.02 * uHeight, 0.032 * uHeight, d));
  col = mix(col, mix(col * 0.45, vec3(0.5), uDark), wall * uGlassWall * mix(1.0, 0.7, uDark));
  col += inner * 0.12 * (1.0 - uDark * 0.5);

  gl_FragColor = vec4(toSrgb(col) * cover, cover);
}`;

/** sRGB hexadécimal → linéaire. */
function linear(hex: string): [number, number, number] {
  const value = parseInt(hex.replace('#', '').slice(0, 6), 16);
  const channel = (c: number) => {
    const x = c / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return [channel((value >> 16) & 255), channel((value >> 8) & 255), channel(value & 255)];
}

const FAR = 1e20;

/** Transformée de distance euclidienne exacte (Felzenszwalb) d'une grille : 0 aux sources, INF ailleurs. */
function distanceTransform(grid: Float32Array, width: number, height: number) {
  const size = Math.max(width, height);
  const f = new Float32Array(size);
  const out = new Float32Array(size);
  const v = new Int32Array(size);
  const z = new Float32Array(size + 1);
  const pass = (n: number) => {
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) {
        k--;
        s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      out[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = grid[y * width + x];
    pass(height);
    for (let y = 0; y < height; y++) grid[y * width + x] = out[y];
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = grid[y * width + x];
    pass(width);
    for (let x = 0; x < width; x++) grid[y * width + x] = out[x];
  }
}

function drawWord(canvas: HTMLCanvasElement, options: LoaderLiquidOptions) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const [vx, vy, vw] = options.view;
  const scale = canvas.width / vw;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, -vx * scale, -vy * scale);
  ctx.font = options.font;
  ctx.fillStyle = '#fff';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(options.word, 0, 0);
  return ctx;
}

/** Champ de distance signée des glyphes (unités du viewBox), encodé sur 8 bits autour de 0,5. */
function buildSdf(options: LoaderLiquidOptions, range: number) {
  const [, , vw, vh] = options.view;
  const width = 640;
  const height = Math.max(8, Math.round((width * vh) / vw));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = drawWord(canvas, options);
  if (!ctx) return null;
  const alpha = ctx.getImageData(0, 0, width, height).data;
  const inside = new Float32Array(width * height);
  const outside = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const a = alpha[i * 4 + 3] / 255;
    inside[i] = a > 0.5 ? FAR : 0;
    outside[i] = a > 0.5 ? 0 : FAR;
  }
  distanceTransform(inside, width, height);
  distanceTransform(outside, width, height);
  const unit = vw / width;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const a = alpha[i * 4 + 3] / 255;
    // Bord : la couverture affine la distance au demi-pixel
    const px = a > 0.5 ? Math.sqrt(inside[i]) - 0.5 + (a - 0.5) : -(Math.sqrt(outside[i]) - 0.5) + (a - 0.5);
    const value = Math.min(Math.max((px * unit) / range / 2 + 0.5, 0), 1);
    data[i * 4] = Math.round(value * 255);
    data[i * 4 + 3] = 255;
  }
  return { data, width, height, step: unit };
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('[loader]', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

/** Monte le rendu sur `canvas` ; null si WebGL manque (le SVG prend le relais). */
export function createLoaderLiquid(canvas: HTMLCanvasElement, options: LoaderLiquidOptions): LoaderLiquid | null {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
  const program = gl.createProgram();
  if (!vs || !fs || !program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[loader]', gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const loc = (name: string) => gl.getUniformLocation(program, name);
  const height = options.bottom - options.top;
  const range = height * 0.3;
  const sdf = buildSdf(options, range);
  if (!sdf) return null;

  const texture = (unit: number) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const sdfTexture = texture(1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, sdf.width, sdf.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, sdf.data);
  const maskTexture = texture(0);
  const maskCanvas = document.createElement('canvas');

  gl.uniform1i(loc('uMask'), 0);
  gl.uniform1i(loc('uSdf'), 1);
  gl.uniform4f(loc('uView'), ...options.view);
  gl.uniform1f(loc('uSdfRange'), range);
  gl.uniform1f(loc('uSdfStep'), sdf.step);
  gl.uniform1f(loc('uHeight'), height);
  gl.uniform1f(loc('uTop'), options.top);
  gl.uniform1f(loc('uBottom'), options.bottom);
  gl.uniform3f(loc('uColor'), ...linear(options.color));
  gl.uniform3f(loc('uDeep'), ...linear(options.deep));
  gl.uniform3f(loc('uLight'), ...linear(options.light));
  gl.uniform3f(loc('uBg'), ...linear(options.background));
  gl.uniform1f(loc('uDark'), options.dark ? 1 : 0);
  const look: Record<string, number> = {
    uDensity: LOADER_LOOK.density,
    uTube: LOADER_LOOK.tube * height,
    uBand: LOADER_LOOK.band,
    uBandShade: LOADER_LOOK.bandShade,
    uBandDepth: LOADER_LOOK.bandDepth,
    uScatter: LOADER_LOOK.scatter,
    uEnvIntensity: LOADER_LOOK.envIntensity,
    uSpecular: LOADER_LOOK.specular,
    uCaustics: LOADER_LOOK.caustics,
    uFocus: LOADER_LOOK.focus,
    uRim: LOADER_LOOK.rim,
    uMeniscus: LOADER_LOOK.meniscus,
    uMenRise: LOADER_LOOK.meniscusRise,
    uMenWidth: LOADER_LOOK.meniscusWidth,
    uRipple: LOADER_LOOK.ripple,
    uGlow: LOADER_LOOK.glow,
    uGlassTint: LOADER_LOOK.glassTint,
    uGlassGlint: LOADER_LOOK.glassGlint,
    uGlassWall: LOADER_LOOK.glassWall,
  };
  for (const [name, value] of Object.entries(look)) gl.uniform1f(loc(name), value);
  const uTime = loc('uTime');
  const uLevel = loc('uLevel');
  const uAmp = loc('uAmp');
  const uSpeed = loc('uSpeed');
  const uPx = loc('uPx');
  const uBubbles = loc('uBubbles');

  return {
    resize(width, heightPx) {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(width * ratio));
      const h = Math.max(1, Math.round(heightPx * ratio));
      if (canvas.width === w && canvas.height === h && maskCanvas.width === w) return;
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
      gl.uniform1f(uPx, options.view[2] / w);
      // Masque net à la résolution de l'écran (l'anticrénelage vient du texte du canvas)
      maskCanvas.width = w;
      maskCanvas.height = h;
      drawWord(maskCanvas, options);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, maskTexture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas);
    },
    render(frame) {
      gl.uniform1f(uTime, frame.time);
      gl.uniform1f(uLevel, frame.level);
      gl.uniform1f(uAmp, frame.amp);
      gl.uniform1f(uSpeed, frame.speed);
      gl.uniform4fv(uBubbles, frame.bubbles);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose(keepContext = false) {
      gl.deleteTexture(sdfTexture);
      gl.deleteTexture(maskTexture);
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!keepContext) gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
