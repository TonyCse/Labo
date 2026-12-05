import { NOISE_GLSL } from './noise';

// Aurora : halos pastel diffus déformés par domain warping (pas de dégradé radial),
// blanc dominant. Version sombre : tons profonds très discrets.
// Rendue en basse résolution dans une render target partagée (fond + panneaux cannelés).

export const AURORA_UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform float uCycle;
uniform float uAspect;
uniform float uScale;
uniform float uWarp;
uniform float uWhiteness;
uniform float uIntensity;
uniform float uTheme;
uniform vec2 uPointer;
uniform vec3 uPaper;
uniform vec3 uNight;
uniform vec3 uLavender;
uniform vec3 uSky;
uniform vec3 uPeach;
uniform vec3 uMint;
uniform vec3 uDeepViolet;
uniform vec3 uDeepTeal;
uniform vec3 uDeepMagenta;
uniform vec3 uLiquid;
uniform float uLiquidHalo;
`;

export const AURORA_GLSL = /* glsl */ `
${NOISE_GLSL}

float halo(vec2 p, vec2 c, float radius) {
  vec2 d = p - c;
  return exp(-dot(d, d) / (radius * radius));
}

vec3 auroraColor(vec2 uv) {
  float t = uTime * 6.2831853 / uCycle;
  vec2 p = (uv - 0.5) * vec2(uAspect, 1.0) * uScale + uPointer;

  // Domain warping : les halos prennent des formes organiques
  vec2 q = vec2(
    fbm(p * 0.85 + vec2(0.0, t * 0.3)),
    fbm(p * 0.85 + vec2(5.2, 1.3) - t * 0.25)
  );
  vec2 w = p + uWarp * q;

  // Centres en lente derive (trajectoires de Lissajous, cycle de 40 a 60 s)
  float a = uAspect * uScale * 0.5;
  vec2 c1 = vec2(-0.62 * a + 0.22 * sin(t), 0.42 + 0.16 * cos(t * 0.8));
  vec2 c2 = vec2(0.66 * a + 0.2 * cos(t * 0.9 + 1.0), 0.3 + 0.22 * sin(t * 0.7 + 2.0));
  vec2 c3 = vec2(0.52 * a + 0.26 * sin(t * 0.6 + 4.0), -0.5 + 0.16 * cos(t + 1.5));
  vec2 c4 = vec2(-0.5 * a + 0.22 * cos(t * 0.75 + 3.0), -0.46 + 0.2 * sin(t * 0.9));
  vec2 c5 = vec2(0.12 * sin(t * 0.5), -0.06 + 0.1 * cos(t * 0.6));

  float k = (1.0 - uWhiteness) * 4.2 * uIntensity;
  float h1 = halo(w, c1, 0.62) * k;
  float h2 = halo(w, c2, 0.58) * k;
  float h3 = halo(w, c3, 0.55) * k;
  float h4 = halo(w, c4, 0.6) * k;
  float h5 = halo(w, c5, 0.42) * k * uLiquidHalo;

  vec3 light = uPaper;
  light = mix(light, uLavender, clamp(h1, 0.0, 1.0));
  light = mix(light, uSky, clamp(h2, 0.0, 1.0));
  light = mix(light, uPeach, clamp(h3, 0.0, 1.0));
  light = mix(light, uMint, clamp(h4, 0.0, 1.0));
  light = mix(light, uLiquid, clamp(h5, 0.0, 1.0));

  vec3 dark = uNight;
  dark += uDeepViolet * clamp(h1, 0.0, 1.0) * 0.55;
  dark += uDeepTeal * clamp(h2 + h4 * 0.6, 0.0, 1.0) * 0.5;
  dark += uDeepMagenta * clamp(h3, 0.0, 1.0) * 0.5;
  dark += uLiquid * clamp(h5, 0.0, 1.0) * 0.06;

  return mix(light, dark, uTheme);
}
`;
