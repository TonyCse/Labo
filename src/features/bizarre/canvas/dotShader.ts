// Fond de /bizarre : grille de points en px CSS (independante du DPR), amas de trame lus dans la carte
// relevee sur la maquette (rayon par point, interpolee hors de la taille de reference) et trainee du
// curseur (fluide en mode decalage : rg = remous, a = densite). Couleurs melangees en sRGB comme
// dans la maquette, puis converties en lineaire pour la sortie.

export const CLUSTER_COUNT = 4;
/** Codage des rayons dans la carte (octet = rayon x RADIUS_SCALE). */
export const RADIUS_SCALE = 40;

export const DOT_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const DOT_FS = /* glsl */ `
#define CLUSTERS ${CLUSTER_COUNT}
uniform vec2 uView;
uniform float uPitch;
uniform vec2 uGridOffset;
uniform float uBaseRadius;
uniform vec3 uPaper;
uniform vec3 uBase;
uniform vec3 uInk;
uniform float uShowDots;

// Carte des amas : grille de la maquette (pas, phase, taille en cases)
uniform sampler2D uMap;
uniform vec2 uMapSize;
uniform float uMapPitch;
uniform vec2 uMapOffset;
// Par amas : centre a l'ecran (px), echelle, graine ; centre et cadre dans la maquette (px)
uniform vec4 uCluster[CLUSTERS];
uniform vec2 uClusterRef[CLUSTERS];
uniform vec4 uClusterBox[CLUSTERS];
uniform float uDotScale;
uniform float uShimmer;
uniform float uTime;

uniform sampler2D uFluid;
uniform float uFluidOn;
uniform float uStir;
uniform float uTrailGain;
uniform float uTrailMax;
uniform float uTrailInk;
uniform float uTrailBreakup;
varying vec2 vUv;

// Hash sans sinus (Dave Hoskins), stable sur mobile
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y) * 2.0 - 1.0;
}

vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

void main() {
  vec2 px = vec2(vUv.x, 1.0 - vUv.y) * uView;
  vec3 color = uPaper;

  if (uShowDots > 0.5) {
    vec2 cell = floor((px - uGridOffset) / uPitch + 0.5);
    vec2 center = uGridOffset + cell * uPitch;
    float dist = length(px - center);

    // Fluide lu au centre du point : tout le point suit la meme valeur
    vec4 fluid = vec4(0.0);
    if (uFluidOn > 0.5) {
      vec2 cuv = vec2(center.x, uView.y - center.y) / uView;
      fluid = texture2D(uFluid, clamp(cuv, vec2(0.0), vec2(1.0)));
    }
    // Amas remues : carte lue la ou le courant a emporte le point
    vec2 probe = center + vec2(fluid.x, -fluid.y) * uView * uStir;

    float halftone = 0.0;
    for (int i = 0; i < CLUSTERS; i++) {
      vec4 cl = uCluster[i];
      vec2 ref = uClusterRef[i] + (probe - cl.xy) / cl.z;
      vec4 box = uClusterBox[i];
      if (ref.x < box.x || ref.y < box.y || ref.x > box.z || ref.y > box.w) continue;
      vec2 g = (ref - uMapOffset) / uMapPitch;
      float r = texture2D(uMap, (g + 0.5) / uMapSize).r * (255.0 / ${RADIUS_SCALE}.0);
      if (r <= 0.0) continue;
      // Scintillement nul a t = 0 : la maquette au repos
      vec2 seed = cell * 0.37 + cl.w * 11.0;
      r *= 1.0 + uShimmer * (valueNoise(seed + uTime) - valueNoise(seed));
      halftone = max(halftone, r);
    }
    // Point noir de l'amas (au rayon releve) ou point gris de base, fondus aux bords interpoles
    float ink = smoothstep(0.15, 0.5, halftone);
    float radius = mix(uBaseRadius, halftone * uDotScale, ink);

    // Trainee du curseur : les points grossissent et noircissent avec la densite, dechiree par un
    // bruit que le courant deforme (volutes de fumee plutot qu'une bande)
    float smoke = valueNoise(cell * 0.3 + fluid.xy * 40.0 + uTime * 0.9);
    float density = max(fluid.a, 0.0) * max(0.0, 1.0 + uTrailBreakup * smoke);
    float trail = 1.0 - exp(-density * uTrailGain);
    float h = hash12(cell + 17.0);
    radius = max(radius, mix(uBaseRadius, uTrailMax, trail) * (1.0 + 0.1 * (h - 0.5)));
    ink = max(ink, trail * uTrailInk);

    // Disque antialiase ; sous la taille d'un pixel, l'energie est conservee (points de base stables)
    float aa = max(fwidth(dist), 1e-4);
    float shown = max(radius, 0.75 * aa);
    float cover = clamp((shown - dist) / aa + 0.5, 0.0, 1.0) * min(1.0, (radius * radius) / (shown * shown));
    color = mix(uPaper, mix(uBase, uInk, ink), cover);
  }

  gl_FragColor = vec4(toLinear(color), 1.0);
  #include <colorspace_fragment>
}`;
