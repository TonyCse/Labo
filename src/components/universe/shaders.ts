import { NOISE_GLSL } from '@/components/background/shaders/noise';

// Shaders du nouvel univers (scène 5) : yeux dessinés en champs de distance (traits à l'encre
// en clair, néon en sombre), poussière d'étincelles, voile blanc du passage de la lumière.
// Repère d'un œil : demi-largeur 1, coins en (-1, 0) et (1, 0), paupières paraboliques.

export const EYE_VS = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const EYE_FS = /* glsl */ `
uniform float uTop;
uniform float uBottom;
uniform float uRaysUp;
uniform vec2 uGaze;
uniform float uIris;
uniform float uPupil;
uniform float uLine;
uniform float uTheme;
uniform float uNeon;
uniform float uHalo;
uniform float uAlpha;
uniform float uTime;
uniform float uSeed;
uniform float uGlint;
uniform vec3 uInk;
uniform vec3 uSclera;
uniform vec3 uIrisColor;
uniform vec3 uIrisDeep;
uniform vec3 uIrisLight;
uniform vec3 uNeonA;
uniform vec3 uNeonB;
varying vec2 vP;

${NOISE_GLSL}

// Paupiere : y = h (1 - x^2) ; h < 0 pour une courbe tournee vers le bas
float lidY(float x, float h) {
  return h * (1.0 - x * x);
}

// Distance a l'arc de paupiere (x dans [-1, 1]) : quelques pas de Newton depuis x
float lidDist(vec2 p, float h) {
  float t = clamp(p.x, -1.0, 1.0);
  for (int i = 0; i < 3; i++) {
    float y = lidY(t, h);
    float dy = -2.0 * h * t;
    float g = (t - p.x) + (y - p.y) * dy;
    float k = 1.0 + dy * dy - 2.0 * h * (y - p.y);
    t = clamp(t - g / max(k, 0.25), -1.0, 1.0);
  }
  return length(p - vec2(t, lidY(t, h)));
}

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float k = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * k);
}

float boxDist(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

float stroke(float d, float w) {
  float aa = fwidth(d) * 1.2;
  return 1.0 - smoothstep(w - aa, w + aa, d);
}

void main() {
  vec2 p = vP;
  float yT = lidY(p.x, uTop);
  float yB = lidY(p.x, -uBottom);
  float aa = fwidth(p.y) * 1.2;
  // Interieur de l'oeil (entre les paupieres)
  float inside = smoothstep(-aa, aa, yT - p.y) * smoothstep(-aa, aa, p.y - yB) * step(abs(p.x), 1.0);

  // Paupieres : trait du haut plus appuye
  float dTop = lidDist(p, uTop);
  float dBot = lidDist(p, -uBottom);
  float lids = max(stroke(dTop, uLine * 1.15), stroke(dBot, uLine * 0.85));
  float dLines = min(dTop, dBot);

  // Rayons (storyboard) : en eventail au-dessus de la paupiere superieure, plus courts dessous
  float dRaysUp = 1e3;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float x = mix(-0.74, 0.74, fi / 5.0);
    vec2 base = vec2(x, lidY(x, uTop));
    vec2 dir = normalize(base - vec2(0.0, -0.95));
    float len = mix(0.17, 0.27, 1.0 - abs(x) / 0.74) * (1.0 + 0.07 * sin(uTime * 1.3 + fi * 1.7 + uSeed));
    vec2 a = base + dir * (uLine * 2.4 + 0.08);
    dRaysUp = min(dRaysUp, segDist(p, a, a + dir * len));
  }
  float dRaysDown = 1e3;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float x = mix(-0.6, 0.6, fi / 4.0);
    vec2 base = vec2(x, lidY(x, -uBottom));
    vec2 dir = normalize(base - vec2(0.0, 0.85));
    float len = mix(0.11, 0.17, 1.0 - abs(x) / 0.6) * (1.0 + 0.07 * sin(uTime * 1.1 + fi * 2.3 + uSeed * 1.7));
    vec2 a = base + dir * (uLine * 2.2 + 0.07);
    dRaysDown = min(dRaysDown, segDist(p, a, a + dir * len));
  }
  float rays = max(stroke(dRaysUp, uLine * 0.72) * uRaysUp, stroke(dRaysDown, uLine * 0.62));
  dLines = min(dLines, min(mix(1e3, dRaysUp, step(0.02, uRaysUp)), dRaysDown));
  float lines = max(lids, rays);

  // Iris : dome de verre (loupe au centre), fibres radiales sans couture, pupille
  vec2 q = (p - uGaze) / uIris;
  float r = length(q);
  float aaR = fwidth(r) * 1.2;
  float irisMask = (1.0 - smoothstep(1.0 - aaR, 1.0 + aaR, r)) * inside;
  float dome = sqrt(max(1.0 - r * r, 0.0));
  vec2 qr = q * (0.8 + 0.2 * dome);
  float rr = length(qr);
  float t = clamp((rr - uPupil) / (1.0 - uPupil), 0.0, 1.0);
  vec2 around = qr / max(rr, 1e-4);
  float fib = snoise(vec3(around * 4.5, t * 1.4 + uSeed)) * 0.6 + snoise(vec3(around * 12.0, t * 2.6 + uSeed * 2.0)) * 0.4;
  fib = 0.5 + 0.5 * fib;
  vec3 iris = mix(uIrisLight, uIrisColor, smoothstep(0.02, 0.55, t));
  iris = mix(iris, uIrisDeep, smoothstep(0.62, 1.0, t));
  iris *= 0.7 + 0.6 * fib;
  // Collerette claire autour de la pupille
  float rt = (t - 0.2) / 0.1;
  float ring = exp(-rt * rt);
  iris = mix(iris, uIrisLight * 1.1, ring * 0.45 * (0.5 + 0.5 * fib));
  float aaP = fwidth(rr) * 1.2;
  float pupil = 1.0 - smoothstep(uPupil - aaP, uPupil + aaP, rr);
  iris = mix(iris, uInk * 0.55 + uIrisDeep * 0.05, pupil);
  // Limbe plus sombre, ombre portee de la paupiere superieure
  iris *= 1.0 - 0.4 * smoothstep(0.8, 1.0, r);
  float lidShadow = exp(-max(yT - p.y, 0.0) * 9.0);
  iris *= 1.0 - lidShadow * 0.45;

  // Reflets : fenetre lumineuse (haut gauche) et petit point (bas droite), sur la cornee
  vec2 hq = q + uGaze * 0.9 / uIris;
  float win = boxDist(rot2(0.55) * (hq - vec2(-0.34, 0.36)), vec2(0.16, 0.085), 0.07);
  float glint = 1.0 - smoothstep(-0.015, 0.02, win);
  glint += (1.0 - smoothstep(0.03, 0.065, length(hq - vec2(0.36, -0.32)))) * 0.85;
  glint *= irisMask * (1.0 + uGlint * 0.4);
  float irisEdge = stroke(abs(r - 1.0) * uIris, uLine * 0.55) * inside;

  // Blanc de l'oeil : ombre douce sous la paupiere, coins, caustique coloree de l'iris
  vec3 sclera = uSclera;
  sclera = mix(sclera, sclera * vec3(0.82, 0.83, 0.92), lidShadow * 0.8);
  sclera *= 1.0 - smoothstep(0.5, 1.0, abs(p.x)) * 0.14;
  vec2 cq = (p - uGaze - vec2(0.1, -uIris * 0.95)) / vec2(uIris * 0.85, uIris * 0.38);
  sclera = mix(sclera, uIrisLight, exp(-dot(cq, cq)) * 0.4);

  // Clair : encre sur papier
  vec3 light = mix(sclera, iris, irisMask);
  light = mix(light, uInk, irisEdge * 0.9);
  light = mix(light, vec3(1.0), clamp(glint, 0.0, 1.0));
  light = mix(light, uInk, lines);
  float alphaLight = max(inside, lines);

  // Sombre : neon en diagonale (comme la fiole), iris lumineux, halo
  vec3 neon = mix(uNeonA, uNeonB, smoothstep(-1.1, 1.1, p.x - p.y * 0.7));
  float glow = exp(-dLines * 16.0) * uHalo;
  vec3 night = vec3(0.012, 0.012, 0.03) + neon * exp(-min(dTop, dBot) * 10.0) * 0.14;
  vec3 dark = mix(night, iris * 1.45, irisMask);
  dark += neon * irisEdge * uNeon * 0.35;
  dark += vec3(glint) * 2.6;
  dark = mix(dark, neon * uNeon, lines);
  dark += neon * glow * (1.0 - inside) * uNeon * 0.5;
  float alphaDark = max(max(inside, lines), clamp(glow, 0.0, 1.0));

  vec3 col = mix(light, dark, uTheme);
  float alpha = mix(alphaLight, alphaDark, uTheme) * uAlpha;
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

export const DUST_VS = /* glsl */ `
attribute vec4 aDust;
attribute vec4 aLook;
uniform float uDistance;
uniform float uTanHalf;
uniform float uAspect;
uniform float uTargetY;
uniform float uTime;
uniform float uPixelRatio;
uniform float uHeight;
uniform float uReveal;
uniform float uTwinkle;
uniform vec4 uKeepA;
uniform vec4 uKeepB;
varying float vKind;
varying float vTint;
varying float vAngle;
varying float vAlpha;
void main() {
  float z = aDust.z;
  float halfH = (uDistance - z) * uTanHalf;
  vec3 pos = vec3(aDust.x * halfH * uAspect, uTargetY + aDust.y * halfH, z);
  // Lente derive verticale
  pos.y += sin(uTime * 0.18 * (0.6 + aLook.w) + aLook.z * 6.2832) * 0.035 * halfH * uTwinkle;
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  float sparkle = step(0.5, aLook.x);
  float pulse = 1.0 + (0.28 * sin(uTime * (0.9 + aLook.w * 1.4) + aLook.z * 6.2832)) * uTwinkle * sparkle;
  float px = mix(mix(2.4, 5.5, aDust.w), mix(13.0, 30.0, aDust.w), sparkle);
  gl_PointSize = px * pulse * uPixelRatio * clamp(uHeight / 900.0, 0.7, 1.4);
  gl_Position = projectionMatrix * mv;
  vKind = sparkle;
  vTint = aLook.y;
  vAngle = (aLook.z - 0.5) * 0.5 + sin(uTime * 0.3 + aLook.z * 9.0) * 0.12 * uTwinkle;
  // Apparition echelonnee avec l'univers, discretion sur les zones de texte (xmin, ymin, xmax, ymax)
  vAlpha = smoothstep(aLook.z * 0.5, aLook.z * 0.5 + 0.5, uReveal);
  vec2 f = aDust.xy;
  float keepA = smoothstep(uKeepA.x - 0.06, uKeepA.x + 0.06, f.x) * (1.0 - smoothstep(uKeepA.z - 0.06, uKeepA.z + 0.06, f.x))
    * smoothstep(uKeepA.y - 0.06, uKeepA.y + 0.06, f.y) * (1.0 - smoothstep(uKeepA.w - 0.06, uKeepA.w + 0.06, f.y));
  float keepB = smoothstep(uKeepB.x - 0.06, uKeepB.x + 0.06, f.x) * (1.0 - smoothstep(uKeepB.z - 0.06, uKeepB.z + 0.06, f.x))
    * smoothstep(uKeepB.y - 0.06, uKeepB.y + 0.06, f.y) * (1.0 - smoothstep(uKeepB.w - 0.06, uKeepB.w + 0.06, f.y));
  vAlpha *= 1.0 - max(keepA, keepB) * 0.9;
}`;

export const DUST_FS = /* glsl */ `
uniform float uTheme;
uniform float uIntensity;
uniform vec3 uInk;
uniform vec3 uViolet;
uniform vec3 uFormula;
uniform vec3 uNeon;
varying float vKind;
varying float vTint;
varying float vAngle;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float shape;
  if (vKind > 0.5) {
    float s = cos(vAngle);
    float n = sin(vAngle);
    c = mat2(s, -n, n, s) * c;
    // Etincelle a quatre branches (astroide)
    float d = sqrt(abs(c.x)) + sqrt(abs(c.y));
    float aa = fwidth(d) * 1.2;
    shape = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
  } else {
    float r = length(c);
    float aa = fwidth(r) * 1.2;
    shape = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  }
  if (shape < 0.01) discard;
  // Clair : points a l'encre ou violets, etincelles violettes ou a la couleur de la formule
  vec3 light = vKind > 0.5 ? (vTint < 0.68 ? uViolet : uFormula) : (vTint < 0.6 ? uInk : uViolet);
  // Sombre : etoiles blanches, etincelles neon
  vec3 dark = vKind > 0.5 ? mix(uNeon, vec3(1.0), 0.2) * 2.2 : vec3(1.0) * (0.8 + vTint * 0.6);
  vec3 col = mix(light, dark, uTheme);
  gl_FragColor = vec4(col, shape * vAlpha * uIntensity);
  #include <colorspace_fragment>
}`;

export const VEIL_VS = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const VEIL_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
void main() {
  gl_FragColor = vec4(uColor, uAlpha);
  #include <colorspace_fragment>
}`;
