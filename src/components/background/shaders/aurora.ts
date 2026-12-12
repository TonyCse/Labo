import { NOISE_GLSL } from './noise';

// Aurora : fond de studio (haut plus clair, bas plus gris : balayage vertical, pas de dégradé
// radial) et grands halos pastel déformés par domain warping : rose en haut à gauche, vert acide à
// droite, lavande en bas à droite, accent discret en bas à gauche (maquettes v2). Les halos dérivent
// et respirent (rayon modulé). Palette mêlée par univers sur le CPU. Version sombre : tons profonds
// très discrets. Le curseur remue le tout (fluide, cf. Aurora.tsx).
// Rendue en basse résolution dans une render target, affichée en fond de scène.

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
uniform vec3 uTop;
uniform vec3 uBottom;
uniform vec3 uHaloA;
uniform vec3 uHaloB;
uniform vec3 uHaloC;
uniform vec3 uHaloD;
uniform float uAmount;
uniform vec3 uNight;
uniform vec3 uDeepViolet;
uniform vec3 uDeepTeal;
uniform vec3 uDeepMagenta;
uniform vec3 uLiquid;
uniform float uLiquidHalo;
uniform float uBreath;
uniform float uBreathPeriod;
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

  // Centres (fractions d'ecran) en lente derive (Lissajous, cycle de 40 a 60 s)
  vec2 span = vec2(uAspect, 1.0) * uScale;
  vec2 c1 = (vec2(0.1, 0.8) - 0.5) * span + vec2(0.1 * sin(t), 0.07 * cos(t * 0.8));
  vec2 c2 = (vec2(0.86, 0.62) - 0.5) * span + vec2(0.08 * cos(t * 0.9 + 1.0), 0.09 * sin(t * 0.7 + 2.0));
  vec2 c3 = (vec2(0.94, 0.1) - 0.5) * span + vec2(0.1 * sin(t * 0.6 + 4.0), 0.07 * cos(t + 1.5));
  vec2 c4 = (vec2(0.06, 0.12) - 0.5) * span + vec2(0.09 * cos(t * 0.75 + 3.0), 0.08 * sin(t * 0.9));
  vec2 c5 = vec2(0.12 * sin(t * 0.5), -0.06 + 0.1 * cos(t * 0.6));

  float r = uScale;
  // Respiration : chaque halo enfle et se resserre lentement, a son propre rythme
  float bt = uTime * 6.2831853 / uBreathPeriod;
  vec4 breath = 1.0 + uBreath * sin(vec4(bt, bt * 0.83 + 1.9, bt * 1.17 + 3.7, bt * 0.71 + 5.1));
  float k = (1.0 - uWhiteness) * 4.2 * uIntensity;
  float h1 = halo(w, c1, 0.42 * r * breath.x);
  float h2 = halo(w, c2, 0.36 * r * breath.y);
  float h3 = halo(w, c3, 0.44 * r * breath.z);
  float h4 = halo(w, c4, 0.34 * r * breath.w);
  float h5 = halo(w, c5, 0.31 * r) * uLiquidHalo;

  // Clair : balayage de studio puis halos
  float kl = uAmount * uIntensity;
  vec3 light = mix(uBottom, uTop, smoothstep(0.0, 1.0, uv.y));
  light = mix(light, uHaloD, clamp(h4 * kl * 0.55, 0.0, 1.0));
  light = mix(light, uHaloC, clamp(h3 * kl * 0.9, 0.0, 1.0));
  light = mix(light, uHaloB, clamp(h2 * kl * 0.85, 0.0, 1.0));
  light = mix(light, uHaloA, clamp(h1 * kl * 0.9, 0.0, 1.0));
  light = mix(light, uLiquid, clamp(h5 * kl * 0.35, 0.0, 1.0));

  vec3 dark = uNight;
  dark += uDeepViolet * clamp(h1 * k, 0.0, 1.0) * 0.55;
  dark += uDeepTeal * clamp((h2 + h4 * 0.6) * k, 0.0, 1.0) * 0.5;
  dark += uDeepMagenta * clamp(h3 * k, 0.0, 1.0) * 0.5;
  dark += uLiquid * clamp(h5 * k, 0.0, 1.0) * 0.06;

  return mix(light, dark, uTheme);
}
`;
