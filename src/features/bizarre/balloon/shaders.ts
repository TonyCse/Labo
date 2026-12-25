import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { BACKGROUND_GLSL } from '../canvas/backgroundGlsl';

// Ballon de la fin, vu de dehors (`canvas/Balloon.tsx`) : latex rose d'apres `docs/da-v2/ballon.png`.
// Dessine dans la scene de /bizarre avec sa propre camera (matrices en uniforms) ; profondeur ramenee dans
// [0, 0.5] (rien d'autre n'en ecrit a ce moment). Faces avant : paroi translucide (Beer-Lambert selon le
// trajet dans le latex : centre clair, bords plus sombres et satures), au travers l'interieur (la nuit du
// tunnel : etoiles a trois profondeurs, nebuleuse ; elle s'efface en gonflant) puis la paroi du fond et le
// papier refracte ; corps du latex eclaire par le studio, lueur du cote oppose a la fenetre, reflets des
// fenetres a croisillons, Fresnel. Faces arriere (vues par l'ouverture du col) : l'interieur. Plis du
// ballon degonfle (normales). Sortie lineaire, encodee par three. ASCII uniquement.

export const BALLOON_VS = /* glsl */ `
attribute float aPart;
uniform mat4 uViewM;
uniform mat4 uProjM;
uniform float uInflate;
uniform float uStretch;
uniform float uNeck;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vShape;
varying float vPart;
void main() {
  vec3 p = position;
  float w = (1.0 - aPart) * smoothstep(uNeck - 0.06, uNeck + 0.14, p.y);
  vec3 sc = vec3(uInflate, uInflate * uStretch, uInflate);
  vec3 grown = vec3(0.0, uNeck, 0.0) + (p - vec3(0.0, uNeck, 0.0)) * sc;
  p = mix(p, grown, w);
  vec3 n = normalize(mix(normal, normal / sc, w));
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * n);
  vLocal = position;
  vShape = p;
  vPart = aPart;
  vec4 clip = uProjM * uViewM * world;
  clip.z = clip.z * 0.5 - clip.w * 0.5;
  gl_Position = clip;
}`;

export const BALLOON_FS = /* glsl */ `
${BACKGROUND_GLSL}
${NOISE_GLSL}
uniform mat4 uViewM;
uniform vec3 uCamPos;
uniform vec3 uTransmit;
uniform vec3 uDeep;
uniform vec3 uGlow;
uniform float uThick;
uniform float uWindow;
uniform float uMullion;
uniform float uSheen;
uniform float uRefract;
uniform float uNight;
uniform float uWrinkle;
uniform float uPixelRatio;
uniform vec4 uBody;
uniform float uClock;
uniform mat3 uRot;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vShape;
varying float vPart;

// Fenetre a croisillons vue dans la direction r (espace de vue), comme les reflets de la fiole
float windowPanes(vec3 r, vec3 axis, vec2 halfSize, float soft, float bar) {
  vec3 d = normalize(axis);
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), d));
  vec3 w = cross(d, u);
  float cd = dot(r, d);
  if (cd <= 0.0) return 0.0;
  vec2 p = vec2(dot(r, u), dot(r, w)) / cd;
  vec2 e = 1.0 - smoothstep(halfSize - soft, halfSize + soft, abs(p));
  vec2 m = bar > 0.0 ? smoothstep(bar - soft, bar + soft, abs(p)) : vec2(1.0);
  return e.x * e.y * m.x * m.y;
}

// Studio vu dans la direction r (espace de vue) : fond gris clair, haut plus clair, sol plus sombre,
// deux fenetres a croisillons (la grande en haut a gauche) ; soft : flou du bord des carreaux
vec3 studio(vec3 r, float soft) {
  float lights = windowPanes(r, vec3(-0.6, 0.62, 0.5), vec2(0.5, 0.42), soft, uMullion);
  lights += 0.5 * windowPanes(r, vec3(0.77, 0.55, 0.2), vec2(0.18, 0.22), soft, uMullion);
  float sky = 0.55 + 0.35 * smoothstep(-0.6, 0.9, r.y) - 0.2 * (1.0 - smoothstep(-0.9, -0.2, r.y));
  return vec3(1.0, 0.98, 0.985) * (sky + uWindow * 9.0 * lights);
}

float starHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// Etoiles sur une grille de l'espace (une au plus par case), taille au moins d'un pixel (energie gardee)
float starLayer(vec3 q, float scale, float seed, float px) {
  vec3 g = q * scale + seed;
  vec3 cell = floor(g);
  vec3 f = fract(g) - 0.5;
  float h = starHash(cell);
  vec3 o = vec3(starHash(cell + 1.7), starHash(cell + 3.1), starHash(cell + 5.3)) - 0.5;
  float d = length(f - o * 0.6);
  float size = 0.035 + 0.09 * pow(starHash(cell + 7.7), 5.0);
  float shown = max(size, px * scale);
  float k = (size * size) / (shown * shown);
  return step(0.8, h) * exp(-d * d / (shown * shown)) * k * (0.5 + 2.5 * pow(h, 8.0));
}

// La nuit du tunnel, dedans : etoiles le long de la corde (trois profondeurs : parallaxe), nebuleuse
vec3 nightInside(vec3 entry, vec3 dir, float px) {
  vec3 oc = entry - vec3(0.0, uBody.y, 0.0);
  float b = dot(oc, dir);
  float c = dot(oc, oc) - uBody.w * uBody.w;
  float chord = max(-b + sqrt(max(b * b - c, 0.0)), 0.05);
  vec3 col = vec3(0.006, 0.006, 0.02);
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    float t = chord * (0.3 + 0.35 * float(i));
    vec3 q = (entry + dir * t) / max(uBody.w, 0.1);
    s += starLayer(q, 9.0 + 5.0 * float(i), float(i) * 13.0, px / max(t + 2.0, 0.5));
  }
  vec3 mid = (entry + dir * chord * 0.5) / max(uBody.w, 0.1);
  float neb = smoothstep(-0.2, 0.8, snoise(mid * 1.6 + vec3(0.0, uClock * 0.02, 0.0)));
  float neb2 = smoothstep(0.1, 0.9, snoise(mid * 3.4 + 7.0));
  col += vec3(0.12, 0.05, 0.2) * neb * 0.35 + vec3(0.05, 0.08, 0.22) * neb2 * 0.25;
  col += vec3(1.0, 0.95, 0.9) * s;
  return col;
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float outside = gl_FrontFacing ? 1.0 : 0.0;
  if (outside < 0.5) N = -N;

  // Ecran (px CSS) et taille d'un pixel, hors de tout branchement
  vec2 px = vec2(gl_FragCoord.x / uPixelRatio, uView.y - gl_FragCoord.y / uPixelRatio);
  float aa = max(max(fwidth(px.x), fwidth(px.y)), 1e-4);
  float pxWorld = length(fwidth(vWorld));

  // Plis du ballon degonfle : le long des meridiens, surtout vers le col
  float az = atan(vLocal.z, vLocal.x);
  float low = smoothstep(-1.42, -1.25, vLocal.y) * (1.0 - smoothstep(-0.7, 0.35, vLocal.y));
  float creases = uWrinkle * low * (1.0 - vPart);
  if (creases > 0.001) {
    float ph = az * 17.0 + 2.2 * snoise(vec3(vLocal.xz * 3.0, vLocal.y * 2.0));
    float ridge = cos(ph) * (0.6 + 0.4 * snoise(vec3(vLocal * 6.0)));
    vec3 tangent = normalize(uRot * vec3(-sin(az), 0.0, cos(az)));
    N = normalize(N + tangent * ridge * creases * 0.45);
  }

  float c = clamp(dot(N, V), 0.0, 1.0);
  vec3 nv = normalize(mat3(uViewM) * N);
  vec3 vv = normalize(mat3(uViewM) * V);
  vec3 sigma = -log(max(uTransmit, vec3(1e-3)));
  float thick = uThick * mix(1.0, 3.4, vPart);
  // Trajet dans une paroi (borne : un latex fin reste clair sur les bords)
  vec3 T1 = exp(-sigma * thick / max(c, 0.4));
  float F = 0.045 + 0.955 * uSheen * pow(1.0 - c, 5.0);

  // Paroi avant : reflet du studio (fenetres a croisillons, haut plus clair)
  vec3 r = reflect(-vv, nv);
  vec3 front = studio(r, 0.04);
  // Paroi du fond, vue de dedans au travers de l'avant (meme incidence : sphere) : reflet en miroir des
  // fenetres (en bas a droite, rose), puis le papier refracte au travers
  vec3 r2 = vec3(-2.0 * nv.z * nv.x, -2.0 * nv.z * nv.y, 2.0 * nv.z * nv.z - 1.0);
  vec3 inner = studio(r2, 0.16) * T1 * 0.8;
  vec2 off = vec2(nv.x, -nv.y) * uRefract * (1.0 - c);
  vec3 paper = toLinear(backgroundColor(px - off, aa, 2.2));
  vec3 through = F * inner + (1.0 - F) * T1 * paper;
  // La nuit du tunnel, dedans (elle s'efface en gonflant)
  mat3 toLocal = transpose(uRot);
  vec3 night = nightInside(vShape, normalize(toLocal * -V), pxWorld);
  through = through * (1.0 - 0.55 * uNight) + night * uNight;

  // Latex : un peu de diffusion (teinte dans les ombres, levre epaisse), lueur du cote oppose a la fenetre
  vec3 key = normalize(vec3(-0.55, 0.65, 0.5));
  float lam = 0.5 + 0.5 * dot(nv, key);
  float opaque = 1.0 - (T1.r + T1.g + T1.b) / 3.0;
  vec3 body = uDeep * (0.3 + 0.7 * lam) * opaque * mix(0.16, 0.55, vPart);
  float back = smoothstep(-0.1, 0.85, dot(nv, -key)) * smoothstep(0.1, 0.7, c);
  vec3 glow = uGlow * back * 0.22 * (1.0 - uNight);
  vec3 h = normalize(key + vv);
  float spot = pow(max(dot(nv, h), 0.0), 300.0) * 1.2;

  vec3 col = F * front + (1.0 - F) * T1 * through + body + glow + vec3(spot);
  // Contour de la paroi du fond, juste en dedans de la silhouette : filet clair
  col += vec3(1.0, 0.94, 0.97) * 0.12 * exp(-pow((c - 0.2) / 0.07, 2.0)) * (1.0 - vPart) * (1.0 - 0.6 * uNight);

  // Interieur vu par l'ouverture du col : le jour au travers du latex, ou la nuit
  vec3 within = mix(T1 * 0.75, night, min(1.0, uNight * 1.6));
  col = mix(within, col, outside);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** Blanc du col franchi : voile plein écran (prémultiplié). */
export const FLASH_FS = /* glsl */ `
uniform float uWhite;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(vec3(uWhite), uWhite);
}`;
