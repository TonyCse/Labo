import * as THREE from 'three';
import { BACKGROUND_GLSL } from './backgroundGlsl';
import { BICUBIC_GLSL } from './burstShaders';

/** Opérateurs de three (Neutral, AgX) ; l'exposition est appliquée avant (comme GradeEffect de l'accueil). */
const TONE_MAPPING_GLSL = THREE.ShaderChunk.tonemapping_pars_fragment
  .replace('uniform float toneMappingExposure;', '')
  .replace(/toneMappingExposure/g, '1.0');

// Portail de la fin : le trou du R du mot liquide, calque plein écran posé sur le liquide (sous les
// éclats). Chaque pixel est ramené dans la scène zoomée (`uZoom`) : la zone du trou (contreforme élargie
// sous la lettre) bordée par la distance aux lettres, qui perce depuis son point le plus profond (bord
// déchiré par un bruit, ombre du papier autour du front) ; dedans, le rendu du tunnel (cible linéaire
// HDR, non zoomée : il est loin derrière) et son bloom (`uBloomMap`, mêlé en écran comme le BloomEffect de
// l'accueil), aberration chromatique radiale, ombre intérieure le long du bord, puis l'étalonnage de la
// galaxie de l'accueil (GradeEffect : AgX mêlé à Neutral, saturation, contraste, split toning, noirs, grain).
// Sortie sRGB prémultipliée. ASCII uniquement.

export const PORTAL_FS = /* glsl */ `
${TONE_MAPPING_GLSL}

${BACKGROUND_GLSL}
${BICUBIC_GLSL}
uniform sampler2D uTunnel;
uniform sampler2D uSdf;
uniform vec2 uSdfSize;
uniform vec4 uSdfRect;
uniform sampler2D uHole;
uniform vec3 uCounter;
uniform float uCircle;
uniform float uOpen;
uniform float uCover;
uniform float uFade;
uniform float uAlpha;
uniform float uRagged;
uniform float uRim;
uniform float uShade;
uniform sampler2D uBloomMap;
uniform float uBloom;
uniform float uExposure;
uniform vec3 uBalance;
uniform float uFilmic;
uniform float uContrast;
uniform float uSaturation;
uniform float uLift;
uniform vec3 uShadowTint;
uniform float uShadowAmount;
uniform vec3 uHighlightTint;
uniform float uHighlightAmount;
uniform vec2 uAberration;
uniform float uAberrationStart;
uniform float uGrain;
uniform float uGrainFrame;
uniform vec3 uInkLinear;
varying vec2 vUv;

float wordSdf(vec2 p) {
  vec2 uv = (p - uSdfRect.xy) / uSdfRect.zw;
  vec2 c = clamp(uv, 0.0, 1.0);
  return bicubic(uSdf, uSdfSize, c).r + length((uv - c) * uSdfRect.zw);
}

vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float grainHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

// Tunnel et son bloom, melange en ecran (BloomEffect de l'accueil)
vec3 tunnelAt(vec2 uv) {
  vec3 c = texture2D(uTunnel, uv).rgb;
  vec3 b = texture2D(uBloomMap, uv).rgb * uBloom;
  return c + b - min(c * b, 1.0);
}

// Etalonnage de la galaxie de l'accueil (GradeEffect) : lineaire HDR -> lineaire affichable
vec3 grade(vec3 c) {
  c = max(c, vec3(0.0)) * uExposure * uBalance;
  c = mix(NeutralToneMapping(c), AgXToneMapping(c), uFilmic);
  vec3 g = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
  float luma = dot(g, LUMA);
  g = mix(vec3(luma), g, uSaturation);
  g = (g - 0.5) * uContrast + 0.5;
  float l = clamp(luma, 0.0, 1.0);
  g += (uShadowTint - dot(uShadowTint, LUMA)) * uShadowAmount * (1.0 - l) * (1.0 - l);
  g += (uHighlightTint - dot(uHighlightTint, LUMA)) * uHighlightAmount * l * l;
  g = g * (1.0 - uLift) + uLift;
  float n = grainHash(vec3(floor(gl_FragCoord.xy), uGrainFrame)) - 0.5;
  g += n * uGrain * (1.0 - pow(abs(l - 0.5) * 2.0, 2.0) * 0.6);
  return pow(max(g, vec3(0.0)), vec3(2.2));
}

void main() {
  vec2 screen = vec2(vUv.x, 1.0 - vUv.y) * uView;
  vec2 w = uZoom.xy + screen * uZoom.z;
  float R = max(uCounter.z, 1.0);

  // Zone du trou bordee par la distance aux lettres (repli : un disque)
  vec2 huv = (w - uSdfRect.xy) / uSdfRect.zw;
  float inRect = step(0.0, huv.x) * step(huv.x, 1.0) * step(0.0, huv.y) * step(huv.y, 1.0);
  float region = texture2D(uHole, clamp(huv, 0.0, 1.0)).r * inRect;
  float edge = mix(wordSdf(w), R - length(w - uCounter.xy), uCircle);
  float zone = mix(step(0.5, region), 1.0, uCircle);
  float ew = max(fwidth(edge), 1e-4);
  float inside = zone * clamp(edge / ew + 0.5, 0.0, 1.0);

  // Ouverture : depuis le point le plus profond, bord dechire
  vec2 q = w / R;
  float n = valueNoise(q * 2.6) * 0.65 + valueNoise(q * 7.0 + 3.1) * 0.35;
  float depth = edge / R + uRagged * n;
  float front = 1.0 - uOpen * 1.3;
  float dw = max(fwidth(depth), 1e-4);
  float opened = clamp((depth - front) / dw + 0.5, 0.0, 1.0);
  float a = max(inside * opened, max(uCover, uFade));

  // Tunnel et son bloom, canaux rouge et bleu decales vers les bords, ombre interieure du bord (px d'ecran)
  vec3 col = tunnelAt(vUv);
  float ca = max(distance(vUv, vec2(0.5)) * 2.0 - uAberrationStart, 0.0);
  if (ca > 0.0) {
    vec2 shift = uAberration * ca;
    col.r = tunnelAt(vUv + shift).r;
    col.b = tunnelAt(vUv - shift).b;
  }
  float edgePx = max(edge, 0.0) / uZoom.z;
  col *= 1.0 - uShade * exp(-edgePx / 16.0) * (1.0 - uCover) * (1.0 - uFade);
  vec4 o = vec4(toSrgb(grade(col)), 1.0) * a;

  // Papier assombri autour du front qui avance (le trou a de la profondeur)
  float burn = uRim * 0.4 * exp(-pow((depth - front) / (dw * 7.0 + 0.04), 2.0)) * (1.0 - opened) * zone;
  burn *= clamp(edge / ew + 0.5, 0.0, 1.0) * (1.0 - smoothstep(0.75, 1.0, uOpen)) * (1.0 - uFade);
  o = vec4(toSrgb(uInkLinear), 1.0) * burn * (1.0 - a) + o;
  gl_FragColor = o * uAlpha;
}`;
