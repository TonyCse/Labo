import { BACKGROUND_GLSL } from './backgroundGlsl';

// Shaders de l'éclatement de la fiole (fin de /bizarre), en px CSS d'écran (y vers le bas), sortie sRGB
// prémultipliée (canvas `flat`).
// Liquide : champ de distance unique (mot lu dans une SDF, flaque, coeur du liquide, gouttes), fusionné
// par minimum lisse ; le mot ne se montre que sous un front qui monte depuis la flaque (le centre
// d'abord) et dans l'étalement de la flaque. Ombrage d'un gel bombé : ménisque (pente du bord), rampe
// de couleur du liquide, fond (points) vu au travers et déformé, liseré sombre et foyer clair côté
// ombre, reflets des fenêtres du studio, ombre colorée sur le papier. SDF du mot lue en bicubique (pente
// continue : pas de facettes dans les reflets).

export const MAX_DROPS = 32;

export const LIQUID_VS = /* glsl */ `
uniform vec2 uView;
varying vec2 vPx;
void main() {
  vec2 f = position.xy + 0.5;
  vPx = vec2(f.x, 1.0 - f.y) * uView;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}`;

export const LIQUID_FS = /* glsl */ `
#define MAX_DROPS ${MAX_DROPS}
${BACKGROUND_GLSL}
uniform sampler2D uSdf;
uniform vec2 uSdfSize;
uniform vec4 uSdfRect;
uniform float uSee;
uniform vec4 uDropA[MAX_DROPS];
uniform vec4 uDropB[MAX_DROPS];
uniform int uDropCount;
uniform vec4 uCore;
uniform vec4 uPuddle;
uniform vec4 uFill;
uniform vec4 uWordBox;
uniform float uLag;
uniform float uWobble;
uniform float uBlend;
uniform float uMeniscus;
uniform float uClock;
uniform vec4 uRing;
uniform float uRingWidth;
uniform float uShadow;
uniform vec2 uShadowOffset;
uniform float uShadowBlur;
uniform float uGloss;
uniform float uOpacity;
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uAccent;
varying vec2 vPx;

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float smax(float a, float b, float k) {
  return -smin(-a, -b, k);
}

float capsule(vec2 p, vec2 a, vec2 b, float r, float taper) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0);
  return length(pa - ba * h) - r * (1.0 - taper * h);
}

// B-spline cubique en quatre lectures bilineaires (GPU Gems 2, ch. 20)
vec4 cubicWeights(float v) {
  vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
  vec4 s = n * n * n;
  float x = s.x;
  float y = s.y - 4.0 * s.x;
  float z = s.z - 4.0 * s.y + 6.0 * s.x;
  return vec4(x, y, z, 6.0 - x - y - z) * (1.0 / 6.0);
}

float sdfBicubic(vec2 uv) {
  vec2 st = uv * uSdfSize - 0.5;
  vec2 fxy = fract(st);
  st -= fxy;
  vec4 xc = cubicWeights(fxy.x);
  vec4 yc = cubicWeights(fxy.y);
  vec4 c = st.xxyy + vec2(-0.5, 1.5).xyxy;
  vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
  vec4 off = (c + vec4(xc.yw, yc.yw) / s) / uSdfSize.xxyy;
  float s0 = texture2D(uSdf, off.xz).r;
  float s1 = texture2D(uSdf, off.yz).r;
  float s2 = texture2D(uSdf, off.xw).r;
  float s3 = texture2D(uSdf, off.yw).r;
  float sx = s.x / (s.x + s.y);
  float sy = s.z / (s.z + s.w);
  return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
}

// Mot : distance lue dans la SDF (px), prolongee hors de son rectangle ; fine : bicubique
float wordSdf(vec2 p, bool fine) {
  vec2 uv = (p - uSdfRect.xy) / uSdfRect.zw;
  vec2 c = clamp(uv, 0.0, 1.0);
  float d = fine ? sdfBicubic(c) : texture2D(uSdf, c).r;
  return d + length((uv - c) * uSdfRect.zw);
}

// Mot rempli : sous le front (surface du liquide dans les lettres, qui monte depuis la ligne de base,
// en retard vers les bords, ondulee) et dans l'etalement horizontal de la flaque
float wordField(vec2 p, bool fine) {
  float d = wordSdf(p, fine);
  float dx = abs(p.x - uFill.x);
  float wob = uWobble * (0.6 * sin(p.x * 0.021 + uClock * 2.3) + 0.4 * sin(p.x * 0.047 - uClock * 3.1));
  float front = uFill.y - uFill.z + uLag * dx + wob;
  d = smax(d, front - p.y, uBlend * 0.5);
  return smax(d, dx - uFill.w, uBlend);
}

// Flaque : lentille plate sur la ligne de base (dessus plat, bouts arrondis), dont la surface ondule ;
// epaisseur nulle : pas de flaque
float puddleField(vec2 p) {
  if (uPuddle.w <= 0.0) return 1e4;
  float ax = abs(p.x - uPuddle.x) / max(uPuddle.z, 1.0);
  float wave = 1.0 + 0.25 * sin(p.x * 0.045 + uClock * 2.0) * sin(p.x * 0.013 - uClock * 1.3);
  float h = uPuddle.w * sqrt(max(1.0 - ax * ax * ax * ax, 0.0)) * wave;
  return max(abs(p.y - uPuddle.y) - h, (ax - 1.0) * uPuddle.z);
}

float field(vec2 p) {
  float d = smin(wordField(p, true), puddleField(p), uBlend);
  if (uCore.z > 0.0) d = smin(d, length(p - uCore.xy) - uCore.z, uBlend);
  for (int i = 0; i < MAX_DROPS; i++) {
    if (i >= uDropCount) break;
    vec4 a = uDropA[i];
    if (a.z <= 0.0) continue;
    vec4 b = uDropB[i];
    d = smin(d, capsule(p, a.xy, b.xy, a.z, a.w), uBlend * 0.6);
  }
  return d;
}

// Fenetre a croisillons vue dans la direction r (comme le verre de la fiole)
float windowPanes(vec3 r, vec3 axis, vec2 halfSize, float soft, float bar) {
  vec3 d = normalize(axis);
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), d));
  vec3 w = cross(d, u);
  float cd = dot(r, d);
  if (cd <= 0.0) return 0.0;
  vec2 q = vec2(dot(r, u), dot(r, w)) / cd;
  vec2 e = 1.0 - smoothstep(halfSize - soft, halfSize + soft, abs(q));
  vec2 m = bar > 0.0 ? smoothstep(bar - soft, bar + soft, abs(q)) : vec2(1.0);
  return e.x * e.y * m.x * m.y;
}

void main() {
  vec2 p = vPx;
  float f = field(p);
  // Pente du champ a l'ecran (derivees hors de toute branche)
  vec2 gf = vec2(dFdx(f) / dFdx(p.x), dFdy(f) / dFdy(p.y));
  float aa = max(fwidth(f), 1e-3);
  float cover = clamp(0.5 - f / aa, 0.0, 1.0);
  float depth = max(-f, 0.0);
  vec2 dir = gf / max(length(gf), 1e-4);

  // Gel bombe : profil quadratique sur la largeur du menisque, normale penchee vers le bord
  float x = clamp(depth / uMeniscus, 0.0, 1.0);
  float slope = 2.5 * (1.0 - x);
  vec3 n = normalize(vec3(dir * slope, 1.0));
  vec3 L = normalize(vec3(-0.55, -0.7, 0.65));
  vec2 Lxy = normalize(L.xy);
  float ndl = dot(n, L);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float nh = max(dot(n, H), 0.0);
  float spec = pow(nh, 70.0);
  float sheen = pow(nh, 9.0);
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), vec3(n.x, -n.y, n.z));
  float win = windowPanes(r, vec3(-0.67, 0.74, -0.1), vec2(0.45, 0.35), 0.05, 0.0);
  win += 0.6 * windowPanes(r, vec3(0.77, 0.63, 0.0), vec2(0.25, 0.22), 0.05, 0.0);

  // Rampe du liquide : sombre en bas des lettres, moyen, clair vers le haut ; bords minces eclaircis
  float v = clamp((uWordBox.y - p.y) / max(uWordBox.z, 1.0), -0.3, 1.5);
  vec3 col = mix(uDark, uMid, smoothstep(-0.15, 0.45, v));
  col = mix(col, uLight, smoothstep(0.55, 1.3, v) * 0.55);
  float thin = 1.0 - x;
  col = mix(col, uLight, thin * thin * 0.45);
  // Lumiere qui traverse : leger chatoiement interieur ; fond vu au travers, deforme par le bombe
  float shimmer = sin(p.x * 0.013 + p.y * 0.021 + uClock * 0.7) * sin(p.x * 0.007 - p.y * 0.017 - uClock * 0.5);
  col *= 0.8 + 0.3 * ndl + 0.05 * shimmer * x;
  float pxSize = abs(dFdx(p.x));
  vec3 seen = backgroundColor(p - dir * slope * uMeniscus * 0.35, pxSize, 0.0);
  col *= mix(vec3(1.0), seen / max(uPaper, vec3(0.01)), uSee * (0.6 + 0.4 * x));
  // Cote ombre : lisere sombre au bord, foyer clair juste dedans ; filet sombre partout (lisible sur le blanc)
  float away = smoothstep(0.0, 0.8, dot(dir, -Lxy));
  float edge = 1.0 - smoothstep(0.4, 2.2, depth);
  col = mix(col, uDark * 0.7, edge * (0.35 + 0.45 * away));
  float focus = smoothstep(2.0, 6.0, depth) * (1.0 - smoothstep(6.0, 18.0, depth)) * away;
  col = mix(col, mix(uLight, vec3(1.0), 0.35), focus * 0.5);
  col += vec3(1.0) * (spec * 0.9 + sheen * 0.07 + win * 0.7) * uGloss;
  col = clamp(col, 0.0, 1.0);

  // Ombre coloree sur le papier (mot et flaque seulement : les gouttes sont en l'air)
  vec2 q = p - uShadowOffset;
  float fs = min(wordField(q, false), puddleField(q));
  float shade = uShadow * exp(-max(fs, 0.0) / max(uShadowBlur, 0.5));
  vec3 shadeCol = mix(uDark, uLight, 0.3);

  vec4 o = vec4(col, 1.0) * cover * uOpacity;
  o += vec4(shadeCol, 1.0) * shade * uOpacity * (1.0 - o.a);
  // Onde de l'eclatement : anneau de la couleur du liquide
  float rd = length(p - uRing.xy) - uRing.z;
  float ring = uRing.w * exp(-rd * rd / max(uRingWidth * uRingWidth, 1.0));
  o = vec4(mix(uLight, uAccent, 0.35), 1.0) * ring + o * (1.0 - ring);
  gl_FragColor = o;
}`;

export const SHARD_VS = /* glsl */ `
uniform vec2 uView;
uniform float uTime;
uniform float uGravity;
attribute float aCorner;
attribute vec4 aStart;
attribute vec4 aSpin;
attribute vec4 aLand;
varying vec3 vBary;
varying float vFace;
varying float vAlpha;
varying float vWet;

float hash(float n) {
  return fract(sin(n * 12.9898 + 4.1414) * 43758.5453);
}

// Eclat : balistique jusqu'au sol (aLand.x a l'instant aLand.y), un rebond, puis il glisse et s'arrete ;
// il tournoie (aSpin.x) et se retourne (aSpin.y : vu par la tranche, il s'amincit) ; triangle irregulier
// tire de aLand.w
void main() {
  float t = uTime;
  float g = uGravity;
  float tl = aLand.y;
  vec2 p;
  float spinT;
  if (t <= tl) {
    p = aStart.xy + aStart.zw * t + vec2(0.0, 0.5 * g * t * t);
    spinT = t;
  } else {
    float tau = t - tl;
    float vb = 0.28 * max(aStart.w + g * tl, 0.0);
    float tb = 2.0 * vb / g;
    float tt = min(tau, tb);
    p.x = aStart.x + aStart.z * tl + aStart.z * 0.3 * (tt + 0.12 * (1.0 - exp(-max(tau - tb, 0.0) * 9.0)));
    p.y = aLand.x - vb * tt + 0.5 * g * tt * tt;
    spinT = tl + 0.3 * tt;
  }
  float seed = aLand.w;
  float ang = aCorner * 2.0944 + (hash(seed + aCorner) - 0.5) * 1.1;
  float rad = 0.55 + 0.45 * hash(seed * 1.7 + aCorner * 3.1);
  vec2 c = vec2(cos(ang), sin(ang)) * rad * aSpin.w;
  float flip = cos(aSpin.y * spinT + aSpin.z * 1.7);
  c.x *= mix(0.12, 1.0, abs(flip));
  float rot = aSpin.z + aSpin.x * spinT;
  float cs = cos(rot);
  float sn = sin(rot);
  vec2 q = p + vec2(cs * c.x - sn * c.y, sn * c.x + cs * c.y);
  vBary = vec3(step(aCorner, 0.5), step(0.5, aCorner) * step(aCorner, 1.5), step(1.5, aCorner));
  vFace = flip;
  vAlpha = step(0.0001, t) * (1.0 - smoothstep(aLand.z - 0.45, aLand.z, t));
  vWet = step(0.6, hash(seed * 3.3));
  gl_Position = vec4(q.x / uView.x * 2.0 - 1.0, 1.0 - q.y / uView.y * 2.0, 0.0, 1.0);
}`;

export const SHARD_FS = /* glsl */ `
uniform vec3 uTint;
uniform vec3 uEdge;
varying vec3 vBary;
varying float vFace;
varying float vAlpha;
varying float vWet;

// Verre : remplissage presque transparent (teinte du liquide s'il en reste dessus), filet clair juste
// dedans, arete sombre au bord (lisible sur le papier blanc), eclair quand il fait face
void main() {
  float e = min(vBary.x, min(vBary.y, vBary.z));
  float w = max(fwidth(e), 1e-4);
  float outer = 1.0 - smoothstep(w * 0.6, w * 1.8, e);
  float inner = (1.0 - smoothstep(w * 1.8, w * 3.2, e)) * (1.0 - outer);
  float glint = pow(abs(vFace), 14.0);
  float back = step(vFace, 0.0);
  // Degrade d'un coin a l'autre : un eclat de verre epais, plus clair vers son bord eclaire
  vec3 fill = mix(vec3(0.8, 0.86, 0.92), uTint, 0.35 + 0.4 * vWet);
  fill = mix(fill * 0.82, mix(fill, vec3(1.0), 0.5), vBary.x);
  float fa = 0.3 + 0.12 * back + 0.4 * glint;
  vec4 o = vec4(mix(fill, vec3(1.0), glint * 0.8), 1.0) * fa;
  o = vec4(1.0) * inner * 0.9 + o * (1.0 - inner * 0.9);
  o = vec4(uEdge, 1.0) * outer * 0.75 + o * (1.0 - outer * 0.75);
  gl_FragColor = o * vAlpha;
}`;
