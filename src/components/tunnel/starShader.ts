import * as THREE from 'three';

// Étoiles de la galaxie (lointaines à l'infini, proches en parallaxe) : tailles très inégales (beaucoup
// de poussière d'étoiles, quelques astres brillants que le bloom fait rayonner), températures de couleur
// d'une vraie voûte (bleu-blanc, blanc, jaune, orangé), scintillement discret. Allumage une à une
// pendant T1 (seuil propre à chaque étoile, bref éclat), comme le ciel du thème sombre (Stars.tsx).

export const STAR_VS = /* glsl */ `
attribute vec4 aStar;
attribute vec3 aColor;
uniform float uTime;
uniform float uPixelRatio;
uniform float uReveal;
uniform float uTwinkle;
uniform float uNear;
varying float vBright;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float dist = -mv.z;
  // Lointaines : taille en pixels ; proches : taille selon la distance
  float px = aStar.x * mix(1.0, clamp(12.0 / dist, 0.25, 2.4), uNear) * uPixelRatio;
  // Sous 1,5 px, la taille ne baisse plus : c'est l'eclat qui baisse (pas de scintillement d'aliasing)
  float energy = clamp(px / 1.5, 0.12, 1.0);
  px = max(px, 1.5);
  float wave = 0.5 + 0.5 * sin(uTime * (0.7 + aStar.y * 2.6) + aStar.z * 60.0);
  float twinkle = 1.0 - uTwinkle * wave * fract(aStar.z * 13.7);
  float threshold = fract(aStar.z * 7.31 + aStar.y * 0.37) * 0.92;
  float lit = smoothstep(threshold, threshold + 0.03, uReveal);
  float spark = exp(-pow((uReveal - threshold - 0.02) / 0.025, 2.0)) * 1.6 * step(uReveal, 0.999);
  float fade = mix(1.0, smoothstep(0.6, 3.0, dist) * (1.0 - smoothstep(55.0, 72.0, dist)), uNear);
  vBright = aStar.w * (twinkle * lit + spark) * energy * fade;
  vColor = aColor;
  gl_PointSize = px * 2.5;
  gl_Position = projectionMatrix * mv;
}`;

export const STAR_FS = /* glsl */ `
uniform float uOpacity;
varying float vBright;
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 14.0);
  float halo = exp(-r2 * 4.0) * 0.08;
  gl_FragColor = vec4(vColor * vBright * (core + halo) * uOpacity, 1.0);
  #include <colorspace_fragment>
}`;

/** Températures de couleur (sRGB) : de la plus chaude à la plus froide, et leur part dans le ciel. */
const TEMPERATURES: [string, number][] = [
  ['#ffb37a', 0.04],
  ['#ffd2a1', 0.1],
  ['#fff0d8', 0.2],
  ['#ffffff', 0.38],
  ['#dfe8ff', 0.18],
  ['#b9ccff', 0.1],
];

/** Couleur d'une étoile tirée selon les parts de TEMPERATURES (`pick` uniforme de 0 à 1). */
export function starColor(pick: number, target: THREE.Color) {
  let acc = 0;
  for (const [hex, share] of TEMPERATURES) {
    acc += share;
    if (pick <= acc) return target.set(hex);
  }
  return target.set('#ffffff');
}
