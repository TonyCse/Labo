import * as THREE from 'three';

// Fond de /bizarre en GLSL partage : la grille de points (amas, trainee du curseur) est evaluee par
// le quad plein ecran (DotField) et, aux points refractes, par le verre du bouton. Uniforms communs :
// les deux materiaux pointent vers les memes objets { value }, ecrits une fois par image par DotField.

export const CLUSTER_COUNT = 4;
/** Codage des rayons dans la carte des amas (octet = rayon x RADIUS_SCALE). */
export const RADIUS_SCALE = 40;

/** Uniforms du fond, partages par tous les materiaux qui le dessinent ou le refractent. */
export const backgroundUniforms = {
  uView: { value: new THREE.Vector2(1, 1) },
  uPitch: { value: 18 },
  uGridOffset: { value: new THREE.Vector2() },
  uBaseRadius: { value: 1 },
  uPaper: { value: new THREE.Vector3(1, 1, 1) },
  uBase: { value: new THREE.Vector3() },
  uInk: { value: new THREE.Vector3() },
  uShowDots: { value: 1 },
  uMap: { value: null as THREE.Texture | null },
  uMapSize: { value: new THREE.Vector2(1, 1) },
  uMapPitch: { value: 18 },
  uMapOffset: { value: new THREE.Vector2() },
  uCluster: { value: Array.from({ length: CLUSTER_COUNT }, () => new THREE.Vector4()) },
  uClusterRef: { value: Array.from({ length: CLUSTER_COUNT }, () => new THREE.Vector2()) },
  uClusterBox: { value: Array.from({ length: CLUSTER_COUNT }, () => new THREE.Vector4()) },
  uDotScale: { value: 1 },
  uShimmer: { value: 0 },
  uTime: { value: 0 },
  uFluid: { value: null as THREE.Texture | null },
  uFluidOn: { value: 0 },
  uStir: { value: 0 },
  uTrailGain: { value: 1 },
  uTrailMax: { value: 3 },
  uTrailInk: { value: 1 },
  uTrailBreakup: { value: 0 },
  /**
   * Zoom de la caméra (fin : plongée dans le trou du R) : point de la scène (px) = xy + px de l'écran × z.
   * Identité (0, 0, 1) le reste du temps : l'image est exactement la même.
   */
  uZoom: { value: new THREE.Vector3(0, 0, 1) },
  /**
   * Phrase du château de cartes (`canvas/Cards.tsx`) : cadre (px de l'écran : gauche, haut, droite, bas) où les
   * amas s'effacent, et sa part (0 : rien, le reste du temps).
   */
  uHushBox: { value: new THREE.Vector4() },
  uHushK: { value: 0 },
  /**
   * Mode sombre (`themeRuntime.dark`, écrit par DotField avec `uPaper` / `uBase` / `uInk`) : part sombre, encre
   * des mots géants (`wordTone` : leur dégradé, tracé noir sur papier clair, refait du papier sombre à cette
   * encre). 0 : les mots tels quels (image identique).
   */
  uThemeDark: { value: 0 },
  uWordInk: { value: new THREE.Vector3() },
};

/**
 * Teinte d'un mot géant (sRGB) selon le thème : l'atlas est tracé noir sur `PAGE_BG` (part d'encre = 1 - gris /
 * 0,996) ; en sombre, la même part d'encre `uWordInk` sur le papier `uPaper`. Partagé par les mots (BizarreWords)
 * et le fond vu au travers de la fiole (avec `uPaper`, `uThemeDark`, `uWordInk` déclarés par l'appelant).
 */
export const WORD_TONE_GLSL = /* glsl */ `
vec3 wordTone(vec3 c) {
  if (uThemeDark <= 0.0) return c;
  float s = clamp(1.0 - c.g / 0.996, 0.0, 1.0);
  return mix(uPaper, uWordInk, s);
}
`;

export const FULLSCREEN_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const BACKGROUND_GLSL = /* glsl */ `
#define CLUSTERS ${CLUSTER_COUNT}
uniform vec2 uView;
uniform float uPitch;
uniform vec2 uGridOffset;
uniform float uBaseRadius;
uniform vec3 uPaper;
uniform vec3 uBase;
uniform vec3 uInk;
uniform float uShowDots;
uniform vec3 uZoom;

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
uniform vec4 uHushBox;
uniform float uHushK;
uniform float uThemeDark;
uniform vec3 uWordInk;
${WORD_TONE_GLSL}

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

// Couleur sRGB du fond au point px (px CSS, origine en haut a gauche). aa : taille d'un pixel de
// l'ecran en px CSS (calculee par l'appelant, hors de tout branchement) ; soft : flou (px).
vec3 backgroundColor(vec2 px, float aa, float soft) {
  if (uShowDots < 0.5) return uPaper;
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
  // Phrase du chateau de cartes : amas effaces sous elle, point par point (comme sous BIZARRE, opaque)
  if (uHushK > 0.0) {
    vec2 gap = max(uHushBox.xy - center, center - uHushBox.zw);
    float outside = max(gap.x, gap.y);
    halftone *= 1.0 - uHushK * (1.0 - smoothstep(-0.5 * uPitch, 1.5 * uPitch, outside));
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

  // Disque antialiase (et flou) ; sous la taille d'un pixel, l'energie est conservee
  float w = max(aa, soft);
  float shown = max(radius, 0.75 * w);
  float cover = clamp((shown - dist) / w + 0.5, 0.0, 1.0) * min(1.0, (radius * radius) / (shown * shown));
  return mix(uPaper, mix(uBase, uInk, ink), cover);
}
`;
