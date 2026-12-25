import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { BACKGROUND_GLSL } from '../canvas/backgroundGlsl';
import { BALLOON_KNOT, BALLOON_LIP, BALLOON_MID, NEEDLE } from './geometry';

// Ballon de la fin, vu de dehors (`canvas/Balloon.tsx`) : latex rose d'apres `docs/da-v2/ballon.png`.
// Dessine dans la scene de /bizarre avec sa propre camera (matrices en uniforms) ; profondeur ramenee dans
// [0, 0.5] (rien d'autre n'en ecrit a ce moment). Faces avant : reflet du studio (fenetres nettes et halo
// satine, latex legerement ondule), au travers deux parois (Beer-Lambert selon le trajet : centre clair,
// bords satures ; latex plus epais pres du noeud et au pole), le papier flou et refracte (ombre comprise),
// le reflet des fenetres sur la paroi du fond, la lumiere de la fenetre diffusee par la paroi du fond (tache
// rose du cote oppose), la diffusion du latex lui-meme ; la nuit du tunnel dedans, qui s'efface en gonflant.
// Faces arriere (par l'ouverture du col, par la dechirure) : l'interieur. Col referme en noeud, enfonce
// par l'aiguille, dechire du pole vers le noeud (fentes en avant du front, bord roule), reste qui tombe.
// Aussi : aiguille d'acier, lambeaux, ficelle, ombre portee sur le fond. Sortie lineaire, encodee par three
// (sauf l'ombre : facteur multiplie tel quel). ASCII uniquement.

const f = (x: number) => x.toFixed(5);

/** Angle de la dechirure (rad depuis le pole) ou elle s'arrete : le reste autour du noeud tombe. */
export const TEAR_MAX = Math.PI - 0.42;

/** Camera du ballon : profondeur ramenee dans [0, 0.5]. */
const CLIP_GLSL = /* glsl */ `
uniform mat4 uViewM;
uniform mat4 uProjM;
vec4 balloonClip(vec3 world) {
  vec4 clip = uProjM * uViewM * vec4(world, 1.0);
  clip.z = clip.z * 0.5 - clip.w * 0.5;
  return clip;
}`;

/** Reste qui tombe apres la dechirure : tourne autour du noeud et descend. */
const FALL_GLSL = /* glsl */ `
uniform vec4 uFall;
uniform vec3 uKnotPos;
vec3 fallen(vec3 p) {
  vec3 q = p - uKnotPos;
  float c = cos(uFall.z);
  float s = sin(uFall.z);
  q.xy = mat2(c, s, -s, c) * q.xy;
  return uKnotPos + q - vec3(0.0, uFall.x, 0.0);
}
vec3 fallenDir(vec3 n) {
  float c = cos(uFall.z);
  float s = sin(uFall.z);
  n.xy = mat2(c, s, -s, c) * n.xy;
  return n;
}`;

/** Studio vu dans la direction r (espace de vue) et lumiere principale. */
const STUDIO_GLSL = /* glsl */ `
uniform float uWindow;
uniform float uMullion;
const vec3 KEY = vec3(-0.5534, 0.6540, 0.5031);

// Fenetre a croisillons vue dans la direction r, comme les reflets de la fiole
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

// Fond gris clair, haut plus clair, sol plus sombre ; grande fenetre en haut a gauche, petite a droite,
// boite a lumiere haute et etroite a droite en retrait (filet clair du bord droit) ; soft : flou des bords
vec3 studio(vec3 r, float soft) {
  float lights = windowPanes(r, vec3(-0.6, 0.62, 0.5), vec2(0.5, 0.42), soft, uMullion);
  lights += 0.5 * windowPanes(r, vec3(0.77, 0.55, 0.2), vec2(0.18, 0.22), soft, uMullion);
  lights += 0.3 * windowPanes(r, vec3(0.97, 0.05, -0.25), vec2(0.08, 0.7), soft, 0.0);
  float sky = 0.6 + 0.32 * smoothstep(-0.2, 0.9, r.y) - 0.32 * (1.0 - smoothstep(-0.85, -0.05, r.y));
  return vec3(1.0, 0.985, 0.99) * (sky + uWindow * 9.0 * lights);
}

// Hautes lumieres adoucies (pas de coupure nette a 1) : elles tirent vers le blanc
vec3 shoulder(vec3 x) {
  vec3 k = 0.8 + 0.2 * (1.0 - exp(-(x - 0.8) / 0.2));
  return mix(x, k, step(0.8, x));
}`;

/** Ombre portee sur le fond (facteur multiplie, px CSS) : ballon, tache rose de la lumiere au travers. */
const SHADOW_GLSL = /* glsl */ `
uniform vec4 uShadowE;
uniform vec3 uShadowTint;
uniform vec2 uShadowK;
vec3 shadowAt(vec2 px) {
  vec2 q = (px - uShadowE.xy) / max(uShadowE.zw, vec2(1.0));
  float d = length(q);
  float a = uShadowK.x * (1.0 - smoothstep(0.3, 1.3, d));
  vec3 s = mix(vec3(1.0), uShadowTint, a);
  vec2 qc = q - vec2(-0.1, -0.16);
  float c = uShadowK.y * exp(-dot(qc, qc) / 0.1) * smoothstep(0.0, 0.05, uShadowK.x);
  return mix(s, vec3(1.0, 0.86, 0.93), clamp(c, 0.0, 1.0));
}`;

/** Front de la dechirure (rad depuis le pole) : fentes qui courent en avant le long de meridiens (pointues,
 * elles s'elargissent en arriere : le latex s'ouvre en petales), bord dechiquete. Requiert snoise. */
const TEAR_GLSL = /* glsl */ `
uniform vec4 uTear;
float tearFront(float az, float th) {
  float front = uTear.x + 0.05 * snoise(vec3(cos(az) * 4.0, sin(az) * 4.0, th * 3.0 + uTear.z));
  float lead = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float a = fi * 1.2566 + 0.5 * sin(fi * 7.3 + uTear.z);
    float d = abs(mod(az - a + 3.14159, 6.28318) - 3.14159) * max(sin(th), 0.2);
    float len = uTear.y * (0.55 + 0.45 * fract(sin(fi * 12.9898 + uTear.z) * 43758.5453));
    float wiggle = 0.02 * sin(th * 23.0 + fi * 3.0);
    lead = max(lead, len * max(0.0, 1.0 - abs(d + wiggle) / 0.16));
  }
  return front + lead;
}`;

export const BALLOON_VS = /* glsl */ `
${NOISE_GLSL}
${CLIP_GLSL}
${FALL_GLSL}
${TEAR_GLSL}
attribute float aPart;
uniform float uInflate;
uniform float uStretch;
uniform float uNeck;
uniform float uClose;
uniform float uTwist;
uniform float uEars;
uniform vec3 uDimple;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vShape;
varying float vPart;
const float LIP_R = ${f(BALLOON_LIP.radius)};
const float LIP_Y = ${f(BALLOON_LIP.y)};
const float KNOT_Y = ${f(BALLOON_KNOT)};
const float MID = ${f(BALLOON_MID)};

mat2 turn2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

void main() {
  vec3 p = position;
  vec3 n = normal;
  float isBody = 1.0 - step(0.5, aPart);
  float isLip = step(0.5, aPart) * (1.0 - step(1.5, aPart));
  float isEar = step(1.5, aPart);

  // Col referme : il se pince en tournant vers le bas, la levre roulee devient le noeud
  float low = 1.0 - smoothstep(-1.565, -1.44, p.y);
  float pinch = isBody * low * uClose;
  float ang = uTwist * uClose * max(isBody * low, isLip);
  if (isLip > 0.5) {
    vec2 dir = normalize(p.xz + 1e-6);
    vec3 o = p - vec3(dir.x * LIP_R, LIP_Y, dir.y * LIP_R);
    float R = mix(LIP_R, 0.022, uClose);
    float lump = 1.0 + 0.14 * uClose * sin(3.0 * atan(dir.y, dir.x) + 1.3);
    p = vec3(dir.x * R, mix(LIP_Y, KNOT_Y, uClose), dir.y * R) + o * (1.0 + 0.35 * uClose) * lump;
  }
  p.xz *= mix(1.0, 0.2, pinch);
  p.y -= 0.03 * pinch;
  p.xz = turn2(ang) * p.xz;
  n.xz = turn2(ang) * n.xz;
  // Oreilles du noeud : elles sortent du centre du noeud
  vec3 knotRest = vec3(0.0, KNOT_Y, 0.0);
  p = mix(p, knotRest + (p - knotRest) * uEars, isEar);

  // Gonflement autour du haut du col (corps seul)
  float w = isBody * smoothstep(uNeck - 0.06, uNeck + 0.14, p.y);
  vec3 sc = vec3(uInflate, uInflate * uStretch, uInflate);
  vec3 grown = vec3(0.0, uNeck, 0.0) + (p - vec3(0.0, uNeck, 0.0)) * sc;
  p = mix(p, grown, w);
  n = normalize(mix(n, n / sc, w));

  // Latex enfonce sous la pointe de l'aiguille (creux en cone adouci), ballon un peu ecrase par la pression
  if (uDimple.x > 0.0) {
    float rho2 = dot(p.xz, p.xz);
    float top = isBody * smoothstep(0.0, 0.6, position.y);
    float cone = exp(-sqrt(rho2 + 0.0004) / 0.07);
    float dim = top * uDimple.x * (0.55 * exp(-rho2 / (uDimple.y * uDimple.y)) + 0.45 * cone);
    float slope = top * uDimple.x * (0.55 * 2.0 * exp(-rho2 / (uDimple.y * uDimple.y)) / (uDimple.y * uDimple.y) + 0.45 * cone / (0.07 * sqrt(rho2 + 0.0004)));
    p.y -= dim;
    n = normalize(n - vec3(p.x, 0.0, p.z) * slope);
    float sq = uDimple.z * isBody;
    p = vec3(p.x * (1.0 + 0.5 * sq), uNeck + (p.y - uNeck) * (1.0 - sq), p.z * (1.0 + 0.5 * sq));
  }

  // Bord de la dechirure : le latex se retracte en bourrelet qui se releve vers l'exterieur
  if (uTear.w > 0.5 && isBody > 0.5) {
    float theta = acos(clamp(normalize(position - vec3(0.0, MID, 0.0)).y, -1.0, 1.0));
    float edge = max(theta - tearFront(atan(position.z, position.x), theta), 0.0);
    p += n * 0.075 * exp(-edge / 0.05);
  }

  // Reste qui tombe : le latex autour du noeud se froisse vers lui
  if (uFall.y > 0.0) {
    float crumple = isBody * uFall.y;
    p = mix(p, uKnotPos + (p - uKnotPos) * 0.3, crumple);
    p += n * 0.035 * crumple * snoise(position * 7.0);
  }
  p = fallen(p);
  n = fallenDir(n);

  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * n);
  vLocal = position;
  vShape = p;
  vPart = aPart;
  gl_Position = balloonClip(world.xyz);
}`;

export const BALLOON_FS = /* glsl */ `
${BACKGROUND_GLSL}
${NOISE_GLSL}
${STUDIO_GLSL}
${SHADOW_GLSL}
${TEAR_GLSL}
uniform mat4 uViewM;
uniform vec3 uCamPos;
uniform vec3 uTransmit;
uniform vec3 uDeep;
uniform vec3 uGlow;
uniform float uGlowSpot;
uniform float uThick;
uniform float uSheen;
uniform float uSatin;
uniform float uRefract;
uniform float uBlur;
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
const float MID = ${f(BALLOON_MID)};

float starHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

// Etoiles sur une grille de l'espace (une au plus par case), taille au moins d'un pixel (energie gardee)
float starLayer(vec3 q, float scale, float seed, float px) {
  vec3 g = q * scale + seed;
  vec3 cell = floor(g);
  vec3 fr = fract(g) - 0.5;
  float h = starHash(cell);
  vec3 o = vec3(starHash(cell + 1.7), starHash(cell + 3.1), starHash(cell + 5.3)) - 0.5;
  float d = length(fr - o * 0.6);
  float size = 0.035 + 0.09 * pow(starHash(cell + 7.7), 5.0);
  float shown = max(size, px * scale);
  float k = (size * size) / (shown * shown);
  return step(0.8, h) * exp(-d * d / (shown * shown)) * k * (0.5 + 2.5 * pow(h, 8.0));
}

// La nuit du tunnel, dedans : etoiles le long de la corde (trois profondeurs : parallaxe), nebuleuse
vec3 nightInside(vec3 entry, vec3 dir, float chord, float px) {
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
  // Ecran (px CSS) et taille d'un pixel, avant tout branchement
  vec2 px = vec2(gl_FragCoord.x / uPixelRatio, uView.y - gl_FragCoord.y / uPixelRatio);
  float aa = max(max(fwidth(px.x), fwidth(px.y)), 1e-4);
  float pxWorld = length(fwidth(vWorld));
  float knot = step(0.5, vPart);
  float az = atan(vLocal.z, vLocal.x);

  // Dechirure : le latex derriere le front n'est plus la, un bourrelet roule le long du bord
  float roll = 0.0;
  if (uTear.w > 0.5 && knot < 0.5) {
    float theta = acos(clamp(normalize(vLocal - vec3(0.0, MID, 0.0)).y, -1.0, 1.0));
    float edge = theta - tearFront(az, theta);
    if (edge < 0.0) discard;
    roll = 1.0 - smoothstep(0.0, 0.07, edge);
  }

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float outside = gl_FrontFacing ? 1.0 : 0.0;
  if (outside < 0.5) N = -N;

  // Plis du ballon degonfle (meridiens, surtout vers le col) ; pres du noeud, fines rides du latex peu tendu
  float low = smoothstep(-1.42, -1.25, vLocal.y) * (1.0 - smoothstep(-0.7, 0.35, vLocal.y));
  float creases = uWrinkle * low * (1.0 - knot);
  float nearKnot = (1.0 - smoothstep(-1.42, -1.05, vLocal.y)) * (1.0 - knot);
  if (creases + nearKnot > 0.001) {
    float ph = az * 17.0 + 2.2 * snoise(vec3(vLocal.xz * 3.0, vLocal.y * 2.0));
    float ridge = cos(ph) * (0.6 + 0.4 * snoise(vec3(vLocal * 6.0)));
    float fine = cos(az * 44.0 + 3.0 * snoise(vec3(vLocal * 9.0)));
    vec3 tangent = normalize(uRot * vec3(-sin(az), 0.0, cos(az)));
    N = normalize(N + tangent * (ridge * creases * 0.45 + fine * nearKnot * 0.07));
  }
  // Latex jamais parfaitement lisse : les reflets ondulent doucement
  vec3 wob = vec3(snoise(vLocal * 2.1 + 3.0), snoise(vLocal * 2.1 + 17.0), snoise(vLocal * 2.1 + 31.0));
  vec3 Nr = normalize(N + uRot * wob * 0.03 * outside);

  float c = clamp(dot(N, V), 0.0, 1.0);
  vec3 nv = normalize(mat3(uViewM) * N);
  vec3 nr = normalize(mat3(uViewM) * Nr);
  vec3 vv = normalize(mat3(uViewM) * V);

  // Epaisseur : plus epais pres du col et au pole (le latex s'y etire moins), noeud et bord roule epais
  float neck = 1.0 - smoothstep(-1.42, -1.05, vLocal.y);
  float cap = exp(-dot(vLocal.xz, vLocal.xz) / 0.0018) * step(0.0, vLocal.y);
  float th = uThick * (1.0 + 1.6 * neck * neck + 1.3 * cap + 2.5 * roll) * mix(1.0, 3.4, knot);
  vec3 sigma = -log(max(uTransmit, vec3(1e-3)));
  vec3 Tw = exp(-sigma * th / max(c, 0.4));
  float F = 0.04 + 0.96 * uSheen * pow(1.0 - c, 5.0);

  // Paroi avant : reflet du studio, fenetres nettes et halo satine
  vec3 r = reflect(-vv, nr);
  vec3 spec = mix(studio(r, 0.012), studio(r, 0.28), uSatin);

  // Au travers des deux parois (meme incidence sur une sphere) : le papier flou et refracte, ombre comprise
  vec2 off = vec2(nv.x, -nv.y) * uRefract * (1.0 - c);
  vec2 bp = px - off;
  vec3 paper = toLinear(backgroundColor(bp, aa, uBlur)) * pow(shadowAt(bp), vec3(2.2));
  vec3 through = paper * Tw * Tw;
  // Reflet des fenetres sur la paroi du fond, vu de dedans (en miroir, en bas a droite)
  vec3 r2 = vec3(-2.0 * nv.z * nv.x, -2.0 * nv.z * nv.y, 2.0 * nv.z * nv.z - 1.0);
  vec3 inner = F * mix(studio(r2, 0.1), studio(r2, 0.35), 0.5) * Tw * 1.6;
  // Lumiere de la fenetre entree par la paroi eclairee, diffusee par la paroi du fond : tache rose
  mat3 toLocal = transpose(uRot);
  vec3 dirL = normalize(toLocal * -V);
  vec3 oc = vShape - vec3(0.0, uBody.y, 0.0);
  float b = dot(oc, dirL);
  float cc = dot(oc, oc) - uBody.w * uBody.w;
  float chord = max(-b + sqrt(max(b * b - cc, 0.0)), 0.05);
  vec3 nb = normalize(oc + dirL * chord);
  vec3 keyL = toLocal * normalize(transpose(mat3(uViewM)) * KEY);
  float lit = max(dot(nb, -keyL), 0.0);
  vec3 glow = uGlow * (0.05 + uGlowSpot * 0.8 * pow(lit, 4.0)) * Tw * (1.0 - knot);
  // La nuit du tunnel, dedans (elle s'efface en gonflant)
  vec3 night = nightInside(vShape, dirL, chord, pxWorld);
  vec3 interior = (through + inner + glow) * (1.0 - 0.55 * uNight) + night * Tw * uNight;

  // Latex lui-meme : diffusion (rose sature, plus vif du cote de la fenetre), eclat net de la lumiere
  float lam = 0.5 + 0.5 * dot(nv, KEY);
  float absorbed = 1.0 - dot(Tw, vec3(0.3333));
  vec3 body = uDeep * absorbed * (0.22 + 0.78 * lam) * 0.55;
  vec3 h = normalize(KEY + vv);
  float spot = pow(max(dot(nr, h), 0.0), 420.0) * 1.6;

  vec3 col = (1.0 - F) * interior + body + F * spec + vec3(spot);
  // Contour de la paroi du fond, juste en dedans de la silhouette : filet clair (le ballon se lit en
  // volume, comme sur la maquette)
  col += vec3(1.0, 0.93, 0.96) * 0.2 * exp(-pow((c - 0.3) / 0.08, 2.0)) * (1.0 - knot) * (1.0 - 0.6 * uNight);
  // Noeud et oreilles : latex epais, presque opaque, magenta profond
  col = mix(col, uDeep * (0.3 + 0.7 * lam) * 0.85 + F * spec + vec3(spot), knot);
  // Bord roule de la dechirure : latex ramasse, plus sombre, avec son reflet
  col = mix(col, uDeep * (0.4 + 0.6 * lam) + F * spec * 0.6 + vec3(spot), roll * 0.85);

  // Interieur (par l'ouverture du col, par la dechirure) : le papier au travers d'une paroi, ou la nuit
  vec3 within = paper * Tw + body * 0.8 + glow * 0.6;
  within = mix(within, night, min(1.0, uNight * 1.6));
  col = mix(within, col, outside);
  gl_FragColor = vec4(shoulder(col), 1.0);
  #include <colorspace_fragment>
}`;

/** Ficelle : tube fin qui pend du noeud, se deroule, se balance ; jamais plus fin qu'un pixel. */
export const STRING_VS = /* glsl */ `
${CLIP_GLSL}
${FALL_GLSL}
attribute float aS;
uniform float uShown;
uniform float uLength;
uniform float uClock;
uniform float uSway;
uniform float uRadius;
uniform float uPxH;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vS;
void main() {
  float s = min(aS, uShown);
  float amp = uSway * pow(s, 1.3);
  vec3 axis = uKnotPos + vec3(0.0, -0.045 - s * uLength, 0.0);
  axis.x += amp * (0.07 * sin(uClock * 0.7 - s * 2.4) + 0.03 * sin(uClock * 1.3 - s * 5.0));
  axis.z += amp * 0.05 * sin(uClock * 0.55 - s * 1.9 + 1.0);
  axis = fallen(axis);
  vec3 n = fallenDir(vec3(normal.x, 0.0, normal.z));
  vec4 center = modelMatrix * vec4(axis, 1.0);
  vec4 clip = uProjM * uViewM * center;
  float perPixel = 2.0 * clip.w / max(uProjM[1][1] * uPxH, 1.0);
  float radius = max(uRadius, 0.75 * perPixel);
  vec3 wn = normalize(mat3(modelMatrix) * n);
  vec3 world = center.xyz + wn * radius;
  vWorld = world;
  vNormal = wn;
  vS = aS;
  gl_Position = balloonClip(world);
}`;

export const STRING_FS = /* glsl */ `
uniform mat4 uViewM;
uniform vec3 uCamPos;
uniform vec3 uColor;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vS;
const vec3 KEY = vec3(-0.5534, 0.6540, 0.5031);
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  vec3 nv = normalize(mat3(uViewM) * N);
  float lam = 0.5 + 0.5 * dot(nv, KEY);
  float edge = pow(1.0 - abs(dot(N, V)), 2.0);
  vec3 col = uColor * (0.4 + 0.7 * lam) + vec3(0.2) * edge * lam;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** Aiguille a coudre en acier poli : reflet du studio (sombre vers l'objectif : le metal se lit sur le papier). */
export const NEEDLE_VS = /* glsl */ `
${CLIP_GLSL}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  vLocal = position;
  gl_Position = balloonClip(world.xyz);
}`;

export const NEEDLE_FS = /* glsl */ `
${STUDIO_GLSL}
uniform mat4 uViewM;
uniform vec3 uCamPos;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
void main() {
  // Chas : fente aux bouts arrondis au travers de la tete
  float mid = ${f((NEEDLE.eyeFrom + NEEDLE.eyeTo) / 2)};
  float halfLen = ${f((NEEDLE.eyeTo - NEEDLE.eyeFrom) / 2)};
  float t = abs(vLocal.y - mid) / halfLen;
  float wEye = ${f(NEEDLE.eyeHalf)} * sqrt(max(0.0, 1.0 - pow(max(t - 0.55, 0.0) / 0.45, 2.0)));
  if (t < 1.0 && abs(vLocal.x) < wEye) discard;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorld);
  vec3 nv = normalize(mat3(uViewM) * N);
  vec3 vv = normalize(mat3(uViewM) * V);
  vec3 r = reflect(-vv, nv);
  float c = clamp(dot(N, V), 0.0, 1.0);
  vec3 f0 = vec3(0.6, 0.6, 0.62);
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - c, 5.0);
  vec3 env = mix(studio(r, 0.02), studio(r, 0.16), 0.35);
  // Le studio est sombre derriere l'objectif : ligne sombre au milieu du cylindre
  env *= mix(1.0, 0.1, smoothstep(0.15, 0.75, r.z));
  vec3 h = normalize(KEY + vv);
  float spot = pow(max(dot(nv, h), 0.0), 160.0) * 2.0;
  vec3 col = F * env * 0.8 + vec3(spot);
  gl_FragColor = vec4(shoulder(col), 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Lambeaux de l'eclatement : chacun part quand le front l'atteint (vers l'exterieur et le long du meridien
 * vers le noeud : le latex se retracte), freine, tombe, culbute et s'enroule ; bord dechiquete.
 */
export const SHRED_VS = /* glsl */ `
${CLIP_GLSL}
attribute vec4 aSpot;
attribute vec4 aSize;
attribute vec4 aSpin;
uniform float uTau;
uniform float uTearTime;
uniform vec2 uSphere;
uniform float uSpeed;
uniform float uGravity;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vSeed;
const float TEAR_MAX = ${f(TEAR_MAX)};
vec3 spin(vec3 v, vec3 k, float a) {
  return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a));
}
void main() {
  vUv = position.xy;
  vSeed = aSpot.z;
  float k = clamp(aSpot.y / TEAR_MAX, 0.0, 1.0);
  float age = uTau - uTearTime * (1.0 - sqrt(1.0 - k));
  if (age <= 0.0) {
    vWorld = vec3(0.0);
    vNormal = vec3(0.0, 0.0, 1.0);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float az = aSpot.x;
  float th = aSpot.y;
  vec3 dir = vec3(sin(th) * cos(az), cos(th), sin(th) * sin(az));
  vec3 merid = vec3(cos(th) * cos(az), -sin(th), cos(th) * sin(az));
  vec3 around = vec3(-sin(az), 0.0, cos(az));
  vec3 p0 = vec3(0.0, uSphere.x, 0.0) + dir * uSphere.y;
  float sp = uSpeed * (0.6 + 0.8 * aSpot.z);
  vec3 v0 = dir * sp * 0.35 + merid * sp * (0.6 + 0.8 * aSpot.w) + around * sp * (aSpot.z - 0.5) * 0.5;
  float drag = 1.4;
  float e = 1.0 - exp(-drag * age);
  vec3 center = p0 + v0 * e / drag;
  center.y -= uGravity * (age / drag - e / (drag * drag));

  // Bande le long du meridien qui s'enroule et se tord en vieillissant
  float len = aSize.x;
  float wid = aSize.y;
  float curl = aSize.z * (1.0 - exp(-4.0 * age)) + 0.01;
  float ang = position.x * len * curl;
  vec3 T = vec3(cos(ang), sin(ang), 0.0);
  vec3 C = vec3(sin(ang), 1.0 - cos(ang), 0.0) / curl;
  vec3 Nn = vec3(-sin(ang), cos(ang), 0.0);
  float tw = aSize.w * position.x * (1.0 - exp(-3.0 * age));
  vec3 A = spin(vec3(0.0, 0.0, 1.0), T, tw);
  Nn = spin(Nn, T, tw);
  float taper = 1.0 - 0.45 * pow(abs(position.x) * 2.0, 3.0);
  // Froisse : le latex retracte se plisse en travers
  float crease = (1.0 - exp(-5.0 * age)) * wid * 0.45;
  float fold = sin(position.x * 23.0 + aSpot.z * 40.0) * cos(position.y * 7.0 + aSpot.w * 20.0);
  vec3 lp = C + A * position.y * wid * taper + Nn * fold * crease;
  // Culbute autour d'un axe tire au sort
  vec3 axis = normalize(aSpin.xyz);
  float rot = aSpin.w * age;
  lp = spin(lp, axis, rot);
  Nn = spin(Nn, axis, rot);
  mat3 frame = mat3(merid, dir, around);
  vec3 world = (modelMatrix * vec4(center + frame * lp, 1.0)).xyz;
  vWorld = world;
  vNormal = normalize(mat3(modelMatrix) * (frame * Nn));
  gl_Position = balloonClip(world);
}`;

export const SHRED_FS = /* glsl */ `
${STUDIO_GLSL}
uniform mat4 uViewM;
uniform vec3 uCamPos;
uniform vec3 uDeep;
uniform vec3 uTransmit;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vUv;
varying float vSeed;
float h1(float x) {
  return fract(sin(x * 127.1) * 43758.5453);
}
float n1(float x) {
  float i = floor(x);
  float fr = fract(x);
  fr = fr * fr * (3.0 - 2.0 * fr);
  return mix(h1(i), h1(i + 1.0), fr);
}
void main() {
  // Bord dechiquete
  float side = vUv.y > 0.0 ? 17.0 : 0.0;
  float jag = 0.5 - 0.22 * n1(vUv.x * 7.0 + vSeed * 50.0 + side) - 0.1 * n1(vUv.x * 21.0 + vSeed * 31.0 + side);
  jag *= 1.0 - pow(abs(vUv.x) * 2.0, 4.0);
  if (abs(vUv.y) > jag) discard;
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  vec3 nv = normalize(mat3(uViewM) * N);
  vec3 vv = normalize(mat3(uViewM) * V);
  float c = clamp(dot(N, V), 0.0, 1.0);
  float F = 0.04 + 0.96 * 0.6 * pow(1.0 - c, 5.0);
  float lam = 0.5 + 0.5 * dot(nv, KEY);
  vec3 sigma = -log(max(uTransmit, vec3(1e-3)));
  vec3 Tw = exp(-sigma * 2.2 / max(c, 0.25));
  vec3 base = uDeep * (0.3 + 0.75 * lam) * (1.0 - 0.5 * dot(Tw, vec3(0.333))) + vec3(0.96, 0.9, 0.93) * Tw * 0.55;
  vec3 r = reflect(-vv, nv);
  vec3 spec = mix(studio(r, 0.02), studio(r, 0.25), 0.4);
  vec3 h = normalize(KEY + vv);
  float spot = pow(max(dot(nv, h), 0.0), 200.0) * 1.2;
  vec3 col = (1.0 - F) * base + F * spec + vec3(spot);
  gl_FragColor = vec4(shoulder(col), 1.0);
  #include <colorspace_fragment>
}`;

/** Ombre portee sur le fond : facteur multiplie (DstColor, Zero), ecrit tel quel. */
export const SHADOW_FS = /* glsl */ `
${SHADOW_GLSL}
uniform vec2 uView;
uniform float uPixelRatio;
void main() {
  vec2 px = vec2(gl_FragCoord.x / uPixelRatio, uView.y - gl_FragCoord.y / uPixelRatio);
  gl_FragColor = vec4(shadowAt(px), 1.0);
}`;

/** Blanc du col franchi : voile plein écran (prémultiplié). */
export const FLASH_FS = /* glsl */ `
uniform float uWhite;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(vec3(uWhite), uWhite);
}`;
