import { NOISE_GLSL } from '@/components/background/shaders/noise';

// Shaders du tunnel de la fin, repris de ceux de l'accueil (`components/tunnel/GalaxyTunnel.tsx`,
// `GalaxySky.tsx`, inchangés) : anneaux en rubans face à la caméra, poussière en traînées, lumière du
// bout, ciel bleu nuit et Voie lactée. Différences : la lumière du bout prend la teinte de la formule (pas
// le rose du ballon), le ciel suit le décalage du point de fuite (centre du trou du R pendant le zoom :
// `uShift`). Rendus dans une cible linéaire (HDR) que le portail pose dans le trou. ASCII uniquement.

export const RING_VS = /* glsl */ `
attribute vec2 aRing;
attribute vec4 iCenter;
attribute vec3 iBasisX;
attribute vec3 iBasisY;
attribute vec4 iParams;
uniform float uPixelWorld;
uniform float uWidth;
uniform float uPixels;
varying float vAngle;
varying float vSide;
varying float vDist;
varying float vEnergy;
varying vec4 vParams;
void main() {
  float a = aRing.x;
  vec3 radial = cos(a) * iBasisX + sin(a) * iBasisY;
  vec3 tangent = -sin(a) * iBasisX + cos(a) * iBasisY;
  vec4 world = modelMatrix * vec4(iCenter.xyz + radial * iCenter.w, 1.0);
  vec3 toCam = cameraPosition - world.xyz;
  float dist = max(length(toCam), 1e-4);
  // Ruban toujours face a la camera, jamais plus fin qu'un pixel (energie conservee au-dela)
  vec3 side = normalize(cross(normalize(mat3(modelMatrix) * tangent), toCam / dist));
  float halfWidth = max(uWidth, dist * uPixelWorld * uPixels);
  world.xyz += side * aRing.y * halfWidth * 3.0;
  vEnergy = uWidth / halfWidth;
  vSide = aRing.y * 3.0;
  vAngle = a;
  vDist = dist;
  vParams = iParams;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

export const RING_FS = /* glsl */ `
uniform float uTime;
uniform float uBase;
uniform float uArc;
uniform float uArcLength;
uniform float uArcStep;
uniform float uArcSpeed;
uniform float uSpace;
uniform float uDepth;
uniform float uExit;
uniform float uTint;
uniform vec3 uFormula;
varying float vAngle;
varying float vSide;
varying float vDist;
varying float vEnergy;
varying vec4 vParams;

float wrapAngle(float x) {
  return mod(x + 3.14159265, 6.2831853) - 3.14159265;
}

// Arc brillant : tete franche, longue traine derriere (sens de rotation)
float comet(float d, float tail) {
  return d > 0.0 ? exp(-d * d / 0.03) : exp(-pow(-d / tail, 1.6));
}

void main() {
  float x = vSide;
  float profile = (exp(-x * x * 2.2) + exp(-abs(x) * 1.7) * 0.16) * vEnergy;
  float seed = vParams.z;
  float phase = vParams.x * uArcStep + seed * 0.7 + uTime * uArcSpeed * (0.7 + 0.6 * seed);
  float arc1 = comet(wrapAngle(vAngle - phase), uArcLength);
  float arc2 = comet(wrapAngle(vAngle - phase - 3.14159265 * (0.86 + 0.28 * seed)), uArcLength * 0.55);
  float arcs = arc1 + arc2 * 0.4;
  vec3 line = mix(vec3(0.74, 0.83, 1.0), uFormula, uTint);
  vec3 hot = mix(vec3(1.0, 0.99, 0.97), uFormula, uTint * 0.3);
  vec3 col = line * uBase + hot * arcs * uArc;
  // Au bout, la teinte de la formule gagne les anneaux lointains
  float far = smoothstep(uDepth * 0.1, uDepth * 0.5, vDist);
  col = mix(col, uFormula * (uBase + arcs * uArc), uExit * far);
  // Allumage en cascade, de l'avant vers le fond
  float threshold = 0.3 + 0.6 * clamp(vDist / uDepth, 0.0, 1.0);
  float lit = smoothstep(threshold, threshold + 0.08, uSpace);
  // Pres de la camera (porte franchie) et au loin : fondu
  float fade = smoothstep(0.35, 2.2, vDist) * (1.0 - smoothstep(uDepth * 0.55, uDepth, vDist));
  gl_FragColor = vec4(col * profile * lit * fade, 1.0);
  #include <colorspace_fragment>
}`;

export const DUST_VS = /* glsl */ `
attribute vec2 aQuad;
attribute vec4 iDust;
uniform vec3 uMotion;
uniform vec2 uResolution;
uniform float uWidthPx;
uniform float uTime;
varying float vAlong;
varying float vSide;
varying float vEnergy;
varying float vFade;
void main() {
  vec3 head = iDust.xyz + vec3(sin(uTime * 0.3 + iDust.w * 40.0), cos(uTime * 0.23 + iDust.w * 70.0), 0.0) * 0.05;
  vec4 ch = projectionMatrix * modelViewMatrix * vec4(head, 1.0);
  vec4 ct = projectionMatrix * modelViewMatrix * vec4(head + uMotion, 1.0);
  if (ch.w < 0.2) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vFade = 0.0;
    return;
  }
  if (ct.w < 0.2) ct = ch;
  vec2 half_ = uResolution * 0.5;
  vec2 sh = ch.xy / ch.w * half_;
  vec2 st = ct.xy / ct.w * half_;
  vec2 span = st - sh;
  float len = length(span);
  vec2 dir = len > 0.001 ? span / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  // Plus proche, plus epaisse ; la traine s'allonge avec la vitesse
  float w = uWidthPx * clamp(6.0 / ch.w, 0.6, 3.0) * (0.6 + iDust.w * 0.8);
  vec2 p = mix(sh, st, aQuad.x) + nrm * aQuad.y * w + dir * (aQuad.x * 2.0 - 1.0) * w;
  gl_Position = vec4(p / half_ * ch.w, ch.z, ch.w);
  vAlong = aQuad.x;
  vSide = aQuad.y;
  // Etiree, la trainee s'eteint moins vite que sa longueur
  vEnergy = inversesqrt(1.0 + len / (w * 4.0));
  vFade = smoothstep(0.4, 2.0, ch.w) * (1.0 - smoothstep(14.0, 24.0, ch.w));
}`;

export const DUST_FS = /* glsl */ `
uniform vec3 uFormula;
uniform float uTint;
uniform float uIntensity;
uniform float uSpace;
varying float vAlong;
varying float vSide;
varying float vEnergy;
varying float vFade;
void main() {
  float across = exp(-vSide * vSide * 3.0);
  float along = 1.0 - vAlong * 0.85;
  vec3 col = mix(vec3(0.8, 0.87, 1.0), uFormula, uTint * 1.4);
  gl_FragColor = vec4(col * across * along * vEnergy * vFade * uIntensity * uSpace, 1.0);
  #include <colorspace_fragment>
}`;

export const LIGHT_VS = /* glsl */ `
uniform float uLightRadius;
varying vec2 vUv;
void main() {
  vUv = position.xy;
  // Panneau toujours face camera
  vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  center.xy += position.xy * uLightRadius;
  gl_Position = projectionMatrix * center;
}`;

export const LIGHT_FS = /* glsl */ `
uniform vec3 uFormula;
uniform float uLightIntensity;
uniform float uSpace;
uniform float uArrival;
uniform float uTime;
uniform float uExit;
varying vec2 vUv;
void main() {
  vec2 p = vUv;
  float r = length(p);
  if (r > 1.0) discard;
  float edge = 1.0 - smoothstep(0.6, 1.0, r);
  float core = exp(-dot(p, p) * 38.0);
  float halo = exp(-r * mix(5.0, 3.6, uExit)) * edge;
  // Rayons tres fins qui tournent lentement
  float angle = atan(p.y, p.x);
  float rays = pow(abs(sin(angle * 6.0 + uTime * 0.15)), 24.0) * exp(-r * 3.5) * 0.12 * edge;
  // Blanc-bleu au depart, la teinte de la formule au bout
  vec3 cool = mix(vec3(0.7, 0.82, 1.0), uFormula, 0.18);
  vec3 tint = mix(cool, uFormula, uExit);
  vec3 col = vec3(1.0) * core * 2.6 + tint * (halo * mix(0.9, 1.3, uExit) + rays);
  gl_FragColor = vec4(col * uLightIntensity * uSpace * (0.6 + uArrival * 0.45), 1.0);
  #include <colorspace_fragment>
}`;

export const SKY_VS = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const SKY_FS = /* glsl */ `
uniform mat3 uRot;
uniform float uTanHalf;
uniform float uAspect;
uniform vec2 uShift;
uniform vec3 uNormal;
uniform vec3 uBulge;
uniform vec3 uSky;
uniform vec3 uBandColor;
uniform vec3 uCoreColor;
uniform float uBandWidth;
uniform float uBand;
uniform float uLanes;
varying vec2 vNdc;
${NOISE_GLSL}

float skyFbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * snoise(p);
    p = p * 2.07 + vec3(1.7, 9.2, 4.1);
    a *= 0.5;
  }
  return v;
}

void main() {
  // Point de fuite decale (centre du trou pendant le zoom) : meme rayon que la camera decalee
  vec2 q = vNdc + uShift;
  vec3 ray = normalize(vec3(q.x * uTanHalf * uAspect, q.y * uTanHalf, -1.0));
  vec3 d = uRot * ray;
  float warp = skyFbm(d * 1.6) * 0.09;
  float lat = dot(d, uNormal) + warp;
  float w = uBandWidth;
  float band = exp(-lat * lat / (w * w));
  float wide = exp(-lat * lat / (w * w * 9.0));
  float clouds = smoothstep(-0.35, 0.75, skyFbm(d * 4.2 + 3.0));
  float grain = smoothstep(-0.1, 0.9, skyFbm(d * 14.0 + 11.0));
  float bulge = exp(-pow(acos(clamp(dot(d, uBulge), -1.0, 1.0)) / 0.55, 2.0));
  float laneNoise = skyFbm(d * 7.0 + vec3(4.0, 1.0, 7.0));
  float lane = smoothstep(0.05, 0.45, laneNoise) * exp(-pow((lat + 0.012) / (w * 0.42), 2.0));
  float light = band * (0.3 + 0.7 * clouds) * (0.5 + 0.5 * grain) * (1.0 + bulge * 1.6) + wide * 0.12;
  light *= 1.0 - lane * uLanes * 0.85;
  vec3 col = uSky;
  col *= 0.78 + 0.3 * wide;
  col += uBandColor * light * uBand * 0.16;
  col += uCoreColor * band * bulge * clouds * 0.05 * uBand * (1.0 - lane * uLanes);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;
