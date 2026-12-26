import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { BACKGROUND_GLSL } from '../canvas/backgroundGlsl';
import { BALLOON_KNOT, BALLOON_KNOT_CENTER, BALLOON_LIP, BALLOON_MID, BALLOON_TUCK, NEEDLE } from './geometry';

// Ballon de la fin, vu de dehors (`canvas/Balloon.tsx`) : latex translucide de la teinte de la formule
// (rose sans formule), une galaxie dedans. Dessine dans la scene de /bizarre avec sa propre camera
// (matrices en uniforms) ; profondeur ramenee dans [0, 0.5] (rien d'autre n'en ecrit a ce moment). Faces
// avant : reflet du studio (fenetres nettes, halo satine, lueur autour des fenetres, boite a lumiere du
// bord droit) sur un latex jamais parfaitement lisse (ondulation lente, grain fin le long des meridiens,
// lignes de tension pres de la tige), epaisseur marbree ; au travers, deux parois (Beer-Lambert), le papier
// flou et refracte (ombre comprise), le reflet des fenetres sur la paroi du fond, la lumiere de la fenetre
// diffusee par la paroi du fond, la galaxie dedans (etoiles de couleurs, voie lactee, nebuleuses, qui
// tourne lentement). Faces arriere (dans le col, par l'ouverture, par la dechirure) : la paroi vue de
// dedans, eclairee par le jour, et la galaxie entre l'oeil et elle. Col referme en vrai noeud (d'apres une
// photo : plis en etoile, tonneau enroule, entonnoir translucide, grand anneau de la levre), enfonce par
// l'aiguille, dechire du pole vers le noeud : le latex se retracte en trois grands lambeaux froisses (deux
// moities du haut projetees, le bas ramasse contre le noeud qui tombe), la galaxie s'eteint au percage (les
// cartes du contact sortent, `cards/`). Aussi : aiguille d'acier, ficelle, ombre portee sur le fond. Sortie lineaire,
// encodee par three (sauf l'ombre : facteur multiplie tel quel). ASCII uniquement.

const f = (x: number) => x.toFixed(5);
const v3 = (v: readonly number[]) => `vec3(${v.map(f).join(', ')})`;

/** Angle de la dechirure (rad depuis le pole) ou elle s'arrete : le reste autour du noeud tombe. */
export const TEAR_MAX = Math.PI - 0.42;

/** Camera du ballon : profondeur ramenee dans [0, 0.5]. */
export const CLIP_GLSL = /* glsl */ `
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
export const STUDIO_GLSL = /* glsl */ `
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

// Sources du studio : grande fenetre en haut a gauche, petite a droite, boite a lumiere haute et etroite a
// droite en retrait (filet clair du bord droit), grand diffuseur au plafond (lustre large du haut)
float studioLights(vec3 r, float soft) {
  float lights = windowPanes(r, vec3(-0.6, 0.62, 0.5), vec2(0.5, 0.42), soft, uMullion);
  lights += 0.5 * windowPanes(r, vec3(0.77, 0.55, 0.2), vec2(0.18, 0.22), soft, uMullion);
  lights += 0.3 * windowPanes(r, vec3(0.97, 0.05, -0.25), vec2(0.08, 0.7), soft, 0.0);
  lights += 0.05 * windowPanes(r, vec3(0.05, 1.0, 0.1), vec2(0.9, 0.7), soft + 0.25, 0.0);
  return lights;
}

// Fond gris clair, haut plus clair, sol plus sombre, ligne d'horizon claire ; soft : flou des bords
vec3 studio(vec3 r, float soft) {
  float sky = 0.6 + 0.32 * smoothstep(-0.2, 0.9, r.y) - 0.32 * (1.0 - smoothstep(-0.85, -0.05, r.y));
  sky += 0.08 * exp(-pow((r.y + 0.04) / (0.05 + soft * 0.3), 2.0));
  return vec3(1.0, 0.985, 0.99) * (sky + uWindow * 9.0 * studioLights(r, soft));
}

// Hautes lumieres adoucies (pas de coupure nette a 1) : elles tirent vers le blanc
vec3 shoulder(vec3 x) {
  vec3 k = 0.8 + 0.2 * (1.0 - exp(-(x - 0.8) / 0.2));
  return mix(x, k, step(0.8, x));
}`;

/** Ombre portee sur le fond (facteur multiplie, px CSS, sRGB) : ballon, tache de la lumiere au travers. */
const SHADOW_GLSL = /* glsl */ `
uniform vec4 uShadowE;
uniform vec3 uShadowTint;
uniform vec3 uCausticTint;
uniform vec2 uShadowK;
vec3 shadowAt(vec2 px) {
  vec2 q = (px - uShadowE.xy) / max(uShadowE.zw, vec2(1.0));
  float d = length(q);
  float a = uShadowK.x * (1.0 - smoothstep(0.3, 1.3, d));
  vec3 s = mix(vec3(1.0), uShadowTint, a);
  vec2 qc = q - vec2(-0.1, -0.16);
  float c = uShadowK.y * exp(-dot(qc, qc) / 0.1) * smoothstep(0.0, 0.05, uShadowK.x);
  return mix(s, uCausticTint, clamp(c, 0.0, 1.0));
}`;

/**
 * Dechirure (2026-12-25, d'apres une photo d'eclatement : le latex se retracte en grands lambeaux froisses) :
 * front (rad depuis le pole) qui court du point perce vers le noeud, fentes en avant le long de meridiens
 * (pointues : le latex s'ouvre en petales), bord dechiquete ; lignes de dechirure fixes : un anneau sous
 * l'equateur et une fente par le pole, qui decoupent trois lambeaux (0 : le bas, reste au noeud ; 1, 2 : les
 * deux moities du haut) ; chaque point du latex se libere quand le front le passe (temps depuis le percage).
 * Requiert snoise.
 */
const TEAR_GLSL = /* glsl */ `
uniform vec4 uTear;
uniform vec4 uRag;
const float TEAR_MAX = ${f(TEAR_MAX)};
const float SLIT = 0.9;
float tearLead(float az, float th) {
  float lead = 0.05 * snoise(vec3(cos(az) * 4.0, sin(az) * 4.0, th * 3.0 + uTear.z));
  float slits = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float a = fi * 1.2566 + 0.5 * sin(fi * 7.3 + uTear.z);
    float d = abs(mod(az - a + 3.14159, 6.28318) - 3.14159) * max(sin(th), 0.2);
    float len = 0.45 * (0.55 + 0.45 * fract(sin(fi * 12.9898 + uTear.z) * 43758.5453));
    float wiggle = 0.02 * sin(th * 23.0 + fi * 3.0);
    slits = max(slits, len * max(0.0, 1.0 - abs(d + wiggle) / 0.16));
  }
  return lead + slits;
}
float tearFront(float az, float th) {
  return uTear.x + tearLead(az, th);
}
float ringAt(float az) {
  return 1.78 + 0.2 * sin(2.0 * az + 1.1) + 0.1 * sin(5.0 * az + 0.3);
}
float slitAt(float az, float th) {
  return sin(az - SLIT - 0.07 * sin(th * 9.0 + 1.0)) * sin(th);
}
float pieceOf(float az, float th) {
  return th > ringAt(az) ? 0.0 : (slitAt(az, th) > 0.0 ? 1.0 : 2.0);
}
// Distance (rad) aux lignes de dechirure
float tearDist(float az, float th) {
  float ring = abs(th - ringAt(az));
  return th < ringAt(az) ? min(ring, abs(slitAt(az, th))) : ring;
}
// Liberation (temps depuis le percage) : inverse du front TEAR_MAX (1 - (1 - k)^2), k = temps / duree ;
// au-dela du front final (reste autour du noeud) : jamais
float releaseAt(float az, float th) {
  float t = (th - tearLead(az, th)) / TEAR_MAX;
  if (t >= 1.0) return 1e3;
  return uRag.y * (1.0 - sqrt(1.0 - max(t, 0.0)));
}`;

/**
 * Galaxie dans le ballon (2026-12-25, demandee : « j'aime beaucoup le ballon avec les etoiles dedans,
 * travaille-les encore plus ») : le long du rayon dans la sphere, quatre couches d'etoiles a des profondeurs
 * differentes (parallaxe), de couleurs de temperature, les plus vives avec un halo et un scintillement ;
 * voie lactee en tranche inclinee (nuages, grain, bandes de poussiere sombres, coeur chaud) ; nebuleuses aux
 * teintes du ballon ; elle tourne lentement (uClock). Renvoie l'emission et l'opacite de l'espace (le fond
 * vu au travers s'assombrit). Requiert snoise, uBody, uClock.
 */
const GALAXY_GLSL = /* glsl */ `
uniform vec3 uNebulaA;
uniform vec3 uNebulaB;
uniform float uTwinkle;

float starHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

vec3 starTint(float h) {
  vec3 c = mix(vec3(0.62, 0.74, 1.0), vec3(1.0, 0.97, 0.93), smoothstep(0.0, 0.45, h));
  return mix(c, vec3(1.0, 0.78, 0.52), smoothstep(0.7, 0.98, h));
}

// Etoiles sur une grille de l'espace (une au plus par case, loin de ses bords : rien n'y est coupe), jamais
// plus petites qu'un pixel (energie gardee) ; fp : taille d'un pixel en unites de q
vec3 starLayer(vec3 q, float scale, float seed, float fp, float density, float gain) {
  vec3 g = q * scale + seed;
  vec3 cell = floor(g);
  float h = starHash(cell);
  if (h < 1.0 - density) return vec3(0.0);
  vec3 o = vec3(starHash(cell + 1.7), starHash(cell + 3.1), starHash(cell + 5.3)) - 0.5;
  vec3 dv = fract(g) - 0.5 - o * 0.4;
  float d2 = dot(dv, dv);
  float bright = pow(starHash(cell + 7.7), 5.0);
  float size = 0.026 + 0.045 * bright;
  float shown = min(max(size, fp * scale), 0.12);
  float k = (size * size) / (shown * shown);
  float core = exp(-d2 / (shown * shown)) * k * (1.0 + 6.0 * bright);
  float hr = min(max(size * 2.6, fp * scale * 1.5), 0.1);
  float halo = bright * 0.5 * exp(-d2 / (hr * hr));
  float tw = 1.0 + uTwinkle * 0.5 * sin(uClock * (1.5 + 5.0 * starHash(cell + 9.1)) + h * 40.0) * step(0.6, starHash(cell + 4.4));
  return starTint(starHash(cell + 2.9)) * (core + halo) * tw * gain;
}

vec4 galaxy(vec3 entry, vec3 dir, float chord, float pxW, float eye, float inside) {
  float R = max(uBody.w, 0.1);
  vec3 cen = vec3(0.0, uBody.y, 0.0);
  float spin = uClock * 0.03;
  mat2 rot = mat2(cos(spin), sin(spin), -sin(spin), cos(spin));
  vec3 col = vec3(0.0);
  vec3 bandN = normalize(vec3(0.42, 0.8, -0.43));
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float t = chord * (0.1 + 0.2 * fi);
    vec3 q = (entry + dir * t - cen) / R;
    q.xz = rot * q.xz;
    float fp = pxW * (eye + t) / max(eye, 1e-3) / R;
    // Plus denses dans la voie lactee
    float inBand = exp(-pow(dot(q, bandN), 2.0) / 0.06);
    col += starLayer(q, 6.0 + 5.0 * fi, fi * 13.0, fp, 0.45 + 0.04 * fi + 0.3 * inBand, 1.6 - 0.15 * fi);
  }
  vec3 qm = (entry + dir * chord * 0.5 - cen) / R;
  qm.xz = rot * qm.xz;
  // Voie lactee : tranche inclinee qui passe pres du centre, nuageuse, coeur chaud
  float lat = dot(qm, bandN) + 0.14 * snoise(qm * 1.7 + 3.0);
  float band = exp(-lat * lat / 0.04);
  float clouds = 0.5 + 0.5 * snoise(qm * 4.2 + 7.0);
  float fine = 0.5 + 0.5 * snoise(qm * 12.0 + 1.0);
  vec3 bandCol = mix(vec3(0.62, 0.68, 1.0), vec3(1.0, 0.88, 0.72), exp(-dot(qm, qm) * 2.5));
  // Vue de dedans : voie lactee et nebuleuses discretes (sur toute la corde, elles faisaient un brouillard qui
  // cachait tout, 2026-12-25) ; la nuit reste sombre (le jour de la paroi passe a peine : pas de voile rose)
  float haze = mix(1.0, 0.3, inside);
  col += bandCol * band * (0.35 + 0.65 * clouds) * (0.75 + 0.25 * fine) * 0.5 * haze;
  // Nebuleuses aux teintes du ballon
  float n1 = smoothstep(0.05, 0.95, 0.7 * snoise(qm * 1.5 + vec3(0.0, spin, 4.0)) + 0.3 * snoise(qm * 3.9 + 5.0));
  float n2 = smoothstep(0.15, 0.95, 0.7 * snoise(qm * 2.2 + 17.0) + 0.3 * snoise(qm * 5.3 + 2.0));
  col += (uNebulaA * n1 * 0.42 + uNebulaB * n2 * 0.3) * haze;
  float cover = clamp(chord / (2.0 * R), 0.0, 1.0);
  float a = (1.0 - exp(-3.2 * cover)) * mix(1.0, 0.88, inside);
  // Fond de l'espace : nuit teintee par le latex (on est dans le ballon)
  // (vue de dedans : nuit rose profond, comme la galaxie rosie du tunnel, pas un gris mauve)
  return vec4((vec3(0.004, 0.005, 0.016) + uDeep * mix(0.06, 0.2, inside)) * a + col * cover, a);
}`;

/** Plis en etoile qui convergent vers le noeud (col ferme) : phase le long du tour, partagee VS / FS. */
const PLEAT_GLSL = /* glsl */ `
const float PLEAT_TO = -1.12;
float pleatPhase(float az, float y) {
  return 7.0 * az + 0.9 * sin(2.0 * az + 0.5) + 0.4 * sin(5.0 * az + 2.0) + 0.35 * sin(y * 23.0 + az * 3.0);
}
float pleatRate(float az, float y) {
  return 7.0 + 1.8 * cos(2.0 * az + 0.5) + 2.0 * cos(5.0 * az + 2.0) + 1.05 * cos(y * 23.0 + az * 3.0);
}
// Hauteur du pli (0 entre deux plis, 1 sur l'arete) et pente le long du tour
vec2 pleat(float az, float y) {
  float c = sin(pleatPhase(az, y));
  float u = 1.0 - abs(c);
  float dc = cos(pleatPhase(az, y)) * pleatRate(az, y);
  return vec2(u * u * u * u, -4.0 * u * u * u * sign(c) * dc);
}
float pleatAmp(float y) {
  float k = 1.0 - smoothstep(${f(BALLOON_TUCK.neckTo)}, PLEAT_TO, y);
  return 0.011 * k * sqrt(k);
}`;

export const BALLOON_VS = /* glsl */ `
${NOISE_GLSL}
${CLIP_GLSL}
${FALL_GLSL}
${TEAR_GLSL}
${PLEAT_GLSL}
attribute float aPart;
uniform float uInflate;
uniform float uNeck;
uniform float uClose;
uniform float uTwist;
uniform float uKnot;
uniform vec3 uDimple;
uniform vec4 uBody;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vShape;
varying float vPart;
varying float vRag;
varying vec3 vPiece;
varying float vPleatK;
varying vec4 vClip;
const float LIP_R = ${f(BALLOON_LIP.radius)};
const float LIP_Y = ${f(BALLOON_LIP.y)};
const float LIP_TUBE = ${f(BALLOON_LIP.tube)};
const float MID = ${f(BALLOON_MID)};
const float NECK_FROM = ${f(BALLOON_TUCK.neckFrom)};
const float NECK_TO = ${f(BALLOON_TUCK.neckTo)};
const float TAPER_FROM = ${f(BALLOON_TUCK.taperFrom)};
const float TAPER_TO = ${f(BALLOON_TUCK.taperTo)};
const vec3 KB = ${v3(BALLOON_KNOT.base)};
const vec3 KD = ${v3(BALLOON_KNOT.axis)};
const vec3 K1 = ${v3(BALLOON_KNOT.k1)};
const vec3 K2 = ${v3(BALLOON_KNOT.k2)};
const vec3 KC = ${v3(BALLOON_KNOT_CENTER)};
const float BARREL = ${f(BALLOON_KNOT.barrel)};
const float RING_A = ${f(BALLOON_KNOT.ring)};
const float RING_R = ${f(BALLOON_KNOT.ringR)};
const float RING_TUBE = ${f(BALLOON_KNOT.ringTube)};
const float THROAT = ${f(BALLOON_KNOT.throat)};
// Part du col (depuis la levre) qui forme l'entonnoir ; le reste rentre dans le tonneau
const float FUNNEL = 0.6;

mat2 turn2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}

vec3 rodrigues(vec3 v, vec3 k, float a) {
  return v * cos(a) + cross(k, v) * sin(a) + k * dot(k, v) * (1.0 - cos(a));
}

void main() {
  vec3 p = position;
  vec3 n = normal;
  float isBody = 1.0 - step(0.5, aPart);
  float isLip = step(0.5, aPart) * (1.0 - step(1.5, aPart));
  float isKnot = step(1.5, aPart);
  float tuck = smoothstep(0.15, 1.0, uClose);
  float ang = uTwist * uClose * isBody * (1.0 - smoothstep(NECK_FROM, NECK_TO, p.y));

  // Levre roulee : du tore horizontal du col ouvert au grand anneau au bout de l'entonnoir, tourne vers
  // l'objectif (plan perpendiculaire a l'axe du noeud), un peu irregulier
  if (isLip > 0.5) {
    vec2 dir = normalize(p.xz + 1e-6);
    vec3 radial0 = vec3(dir.x, 0.0, dir.y);
    vec3 o = p - vec3(dir.x * LIP_R, LIP_Y, dir.y * LIP_R);
    float ta = dot(o, radial0) / LIP_TUBE;
    float tb = o.y / LIP_TUBE;
    float na = dot(n, radial0);
    float nb = n.y;
    vec3 axis = normalize(mix(vec3(0.0, 1.0, 0.0), -KD, tuck));
    vec3 e1 = vec3(1.0, 0.0, 0.0);
    vec3 e2 = vec3(0.0, 0.0, 1.0);
    vec3 kx = cross(vec3(0.0, 1.0, 0.0), axis);
    float sl = length(kx);
    if (sl > 1e-4) {
      kx /= sl;
      float a = acos(clamp(axis.y, -1.0, 1.0));
      e1 = rodrigues(e1, kx, a);
      e2 = rodrigues(e2, kx, a);
    }
    float phi = atan(dir.y, dir.x);
    vec3 rad = dir.x * e1 + dir.y * e2;
    float R = mix(LIP_R, RING_R * (1.0 + 0.05 * sin(3.0 * phi + 0.7)), tuck);
    float tube = mix(LIP_TUBE, RING_TUBE, tuck) * (1.0 + 0.12 * tuck * sin(5.0 * phi + 1.3));
    vec3 C = mix(vec3(0.0, LIP_Y, 0.0), KB + KD * RING_A, tuck);
    p = C + rad * R + (rad * ta + axis * tb) * tube;
    n = normalize(rad * na + axis * nb);
  }

  // Corps : le bas s'effile jusqu'au noeud (normale du profil recalculee : r' = r m(y))
  float tt = clamp((p.y - TAPER_FROM) / (TAPER_TO - TAPER_FROM), 0.0, 1.0);
  float pinch = isBody * uClose * step(NECK_TO, position.y);
  float m = mix(1.0, mix(0.3, 1.0, tt * tt * (3.0 - 2.0 * tt)), pinch);
  float nrl = length(n.xz);
  if (pinch > 0.0 && nrl > 1e-3) {
    float dm = pinch * 0.7 * 6.0 * tt * (1.0 - tt) / (TAPER_TO - TAPER_FROM);
    n = normalize(vec3(n.x / nrl, m * n.y / nrl - length(position.xz) * dm, n.z / nrl));
  }
  p.xz *= m;
  p.xz = turn2(ang) * p.xz;
  n.xz = turn2(ang) * n.xz;

  // Col ferme : l'entonnoir (de l'anneau de la levre a la gorge, au bout du tonneau), puis le reste du col
  // rentre dans le tonneau jusqu'au bas du ballon
  if (isBody > 0.5 && position.y < NECK_TO && tuck > 0.0) {
    float sN = clamp((position.y - NECK_FROM) / (NECK_TO - NECK_FROM), 0.0, 1.0);
    float phi = atan(position.z, position.x) + ang;
    vec3 radD = cos(phi) * K1 + sin(phi) * K2;
    vec3 cp;
    vec3 cn;
    if (sN < FUNNEL) {
      float t = sN / FUNNEL;
      float a = mix(RING_A - 0.004, BARREL + 0.004, t);
      float rho = THROAT + (RING_R - RING_TUBE * 0.85 - THROAT) * (1.0 - t) * (1.0 - t);
      float drho = 2.0 * (RING_R - RING_TUBE * 0.85 - THROAT) * (1.0 - t) / (RING_A - BARREL - 0.008);
      cp = KB + KD * a + radD * rho;
      cn = normalize(radD - KD * drho);
    } else {
      float u = (sN - FUNNEL) / (1.0 - FUNNEL);
      vec3 radY = vec3(cos(phi), 0.0, sin(phi));
      float r0 = length(position.xz) * 0.3;
      vec3 inner = KB + KD * (BARREL + 0.004) + radD * THROAT;
      vec3 top = KB + radY * r0;
      cp = mix(inner, top, u * u * (3.0 - 2.0 * u));
      cn = normalize(mix(radD, radY, u));
    }
    p = mix(p, cp, tuck);
    n = normalize(mix(n, cn, tuck));
  }

  // Tonneau du noeud : il sort de son centre en se serrant
  p = mix(p, KC + (p - KC) * uKnot, isKnot);

  // Plis en etoile du latex ramasse vers le noeud (aretes ; la pente est rendue par le fragment shader)
  vPleatK = 0.0;
  if (isBody > 0.5 && position.y > NECK_TO && position.y < PLEAT_TO && uClose > 0.0) {
    float azp = atan(position.z, position.x);
    float amp = pleatAmp(position.y) * uClose;
    p += n * amp * pleat(azp, position.y).x;
    vPleatK = amp / max(length(p.xz), 0.012);
  }

  // Gonflement autour du haut du col (corps seul) : le ballon reste tendu a toute taille
  float w = isBody * smoothstep(uNeck - 0.06, uNeck + 0.14, p.y);
  vec3 grown = vec3(0.0, uNeck, 0.0) + (p - vec3(0.0, uNeck, 0.0)) * uInflate;
  p = mix(p, grown, w);

  // Latex enfonce sous la pointe de l'aiguille (creux en cone adouci), ballon un peu ecrase par la pression
  if (uDimple.x > 0.0) {
    float rho2 = dot(p.xz, p.xz);
    float top = isBody * smoothstep(0.0, 0.6, position.y);
    float cone = exp(-sqrt(rho2 + 0.0001) / 0.045);
    float dim = top * uDimple.x * (0.55 * exp(-rho2 / (uDimple.y * uDimple.y)) + 0.45 * cone);
    float slope = top * uDimple.x * (0.55 * 2.0 * exp(-rho2 / (uDimple.y * uDimple.y)) / (uDimple.y * uDimple.y) + 0.45 * cone / (0.045 * sqrt(rho2 + 0.0001)));
    p.y -= dim;
    n = normalize(n - vec3(p.x, 0.0, p.z) * slope);
    float sq = uDimple.z * isBody;
    p = vec3(p.x * (1.0 + 0.5 * sq), uNeck + (p.y - uNeck) * (1.0 - sq), p.z * (1.0 + 0.5 * sq));
  }

  // Eclatement : chaque point du latex, libere par le front, se retracte vers son lambeau (contracte,
  // froisse, bord roule le long des lignes de dechirure) ; les deux moities du haut sont projetees (vers
  // l'exterieur et vers le haut, freinees par l'air, culbutent, retombent), le bas se ramasse contre le noeud
  vRag = 0.0;
  vPiece = vec3(1.0, 0.0, 0.0);
  float piece = 0.0;
  if (uTear.w > 0.5 && isBody > 0.5) {
    vec3 d0 = normalize(position - vec3(0.0, MID, 0.0));
    float th = acos(clamp(d0.y, -1.0, 1.0));
    float az = atan(position.z, position.x);
    piece = pieceOf(az, th);
    vPiece = vec3(step(piece, 0.5), step(0.5, piece) * step(piece, 1.5), step(1.5, piece));
    float age = uRag.x - releaseAt(az, th);
    if (age > 0.0) {
      float r = 1.0 - exp(-age / 0.022);
      vRag = r;
      // Grands plis (feuille froissee, pas du papier mache) et bord ondule
      vec3 q = position * 2.1 + piece * 7.0;
      vec3 crumple = vec3(snoise(q), snoise(q + 11.3), snoise(q + 23.7)) * 0.065 + n * snoise(position * 5.5 + piece) * 0.022;
      float d = tearDist(az, th);
      float e = exp(-max(d - 0.04, 0.0) / 0.045);
      float ruffle = sin(az * 41.0 + th * 17.0) * 0.6 + sin(az * 97.0 - th * 31.0) * 0.4;
      vec3 curl = n * (0.05 * e + 0.022 * e * ruffle);
      vec3 target;
      vec3 nt = n;
      if (piece < 0.5) {
        // Le bas : ramasse contre le noeud, ecrase vers le haut
        vec3 L = p - uKnotPos;
        target = uKnotPos + vec3(L.x * 0.3, L.y * 0.2, L.z * 0.3) + (crumple + curl) * 0.8;
      } else {
        float side = piece < 1.5 ? 1.0 : -1.0;
        float azi = SLIT + side * 1.5708;
        float thc = 0.8;
        vec3 dirI = vec3(sin(thc) * cos(azi), cos(thc), sin(thc) * sin(azi));
        vec3 merI = vec3(cos(thc) * cos(azi), -sin(thc), cos(thc) * sin(azi));
        vec3 aroI = vec3(-sin(azi), 0.0, cos(azi));
        vec3 c0 = vec3(0.0, uBody.y, 0.0) + dirI * uBody.w * 0.8;
        vec3 L = p - c0;
        // Lambeau 1 allonge le long du meridien, lambeau 2 plus ramasse
        vec2 sq = piece < 1.5 ? vec2(0.5, 0.22) : vec2(0.32, 0.3);
        vec3 Lc = dirI * dot(L, dirI) * 0.4 + merI * dot(L, merI) * sq.x + aroI * dot(L, aroI) * sq.y + crumple + curl;
        float tp = uRag.x;
        float sp = uRag.z;
        vec3 v0 = dirI * sp * 0.85 + vec3(0.0, sp * (piece < 1.5 ? 0.6 : 0.3), 0.0) + aroI * sp * 0.15 * side;
        float k = 2.2;
        float ek = 1.0 - exp(-k * tp);
        vec3 c = c0 + v0 * ek / k;
        c.y -= uRag.w * 0.55 * (tp / k - ek / (k * k));
        vec3 axis = piece < 1.5 ? normalize(aroI + 0.3 * dirI) : normalize(merI - 0.4 * aroI);
        float spin = (piece < 1.5 ? 2.2 : -1.7) * tp;
        target = c + rodrigues(Lc, axis, spin);
        nt = rodrigues(n, axis, spin);
      }
      p = mix(p, target, r);
      n = normalize(mix(n, nt, r));
    }
  }

  // Reste qui tombe (avec le noeud et le bas) : le latex autour du noeud se froisse vers lui
  if (uFall.y > 0.0 && piece < 0.5) {
    float crumple = isBody * uFall.y;
    p = mix(p, uKnotPos + (p - uKnotPos) * 0.3, crumple);
    p += n * 0.035 * crumple * snoise(position * 7.0);
  }
  if (piece < 0.5) {
    p = fallen(p);
    n = fallenDir(n);
  }

  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormal = normalize(mat3(modelMatrix) * n);
  vLocal = position;
  vShape = p;
  vPart = aPart;
  gl_Position = balloonClip(world.xyz);
  vClip = gl_Position;
}`;

export const BALLOON_FS = /* glsl */ `
${BACKGROUND_GLSL}
${NOISE_GLSL}
${STUDIO_GLSL}
${SHADOW_GLSL}
${TEAR_GLSL}
${PLEAT_GLSL}
uniform vec4 uBody;
uniform float uClock;
uniform vec3 uDeep;
${GALAXY_GLSL}
uniform mat4 uViewM;
uniform vec3 uCamPos;
uniform vec3 uCamLocal;
uniform vec3 uTransmit;
uniform vec3 uGlow;
uniform vec3 uRimTint;
uniform float uGlowSpot;
uniform float uThick;
uniform float uSheen;
uniform float uSatin;
uniform float uRefract;
uniform float uBlur;
uniform float uNight;
uniform float uPixelRatio;
uniform mat3 uRot;
uniform float uClose;
uniform sampler2D uGalaxy;
uniform float uGalaxyOn;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vLocal;
varying vec3 vShape;
varying float vPart;
varying float vRag;
varying vec3 vPiece;
varying float vPleatK;
varying vec4 vClip;
const float MID = ${f(BALLOON_MID)};
const float NECK_TO = ${f(BALLOON_TUCK.neckTo)};
const vec3 KC = ${v3(BALLOON_KNOT_CENTER)};

void main() {
  // Ecran (px CSS) et taille d'un pixel, avant tout branchement
  vec2 px = vec2(gl_FragCoord.x / uPixelRatio, uView.y - gl_FragCoord.y / uPixelRatio);
  float aa = max(max(fwidth(px.x), fwidth(px.y)), 1e-4);
  float pxWorld = length(fwidth(vWorld));
  // Normale des facettes (lambeaux froisses : chaque pli se lit)
  vec3 Nf = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  float knot = step(0.5, vPart);
  float az = atan(vLocal.z, vLocal.x);
  float torn = step(0.5, uTear.w);

  // Dechirure : le latex libere se retracte ; les lignes de dechirure s'ouvrent (fente qui s'elargit), un
  // bourrelet roule le long du bord ; rien n'est etire entre deux lambeaux
  float roll = 0.0;
  float rag = knot < 0.5 ? vRag : 0.0;
  if (torn > 0.5 && knot < 0.5 && rag > 0.0005) {
    float theta = acos(clamp(normalize(vLocal - vec3(0.0, MID, 0.0)).y, -1.0, 1.0));
    float d = tearDist(az, theta);
    float band = 0.04 + 0.03 * rag;
    if (d < band || max(vPiece.x, max(vPiece.y, vPiece.z)) < 0.995) discard;
    roll = (1.0 - smoothstep(band, band + 0.07, d)) * rag;
  }

  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float outside = gl_FrontFacing ? 1.0 : 0.0;
  if (outside < 0.5) N = -N;
  // Lambeau : une seule paroi froissee, vue de son cote
  float ragK = smoothstep(0.05, 0.5, rag);
  if (dot(Nf, V) < 0.0) Nf = -Nf;
  N = normalize(mix(N, Nf, ragK * 0.6));
  outside = max(outside, step(0.05, rag));
  mat3 toLocal = transpose(uRot);

  // Latex jamais parfaitement lisse : ondulation lente (les reflets ondulent), grain fin le long des
  // meridiens (latex etire), lignes de tension qui rayonnent de la tige ; noeud : latex epais froisse
  vec3 Nr;
  if (knot < 0.5) {
    vec3 wob = vec3(snoise(vLocal * 2.1 + 3.0), snoise(vLocal * 2.1 + 17.0), snoise(vLocal * 2.1 + 31.0));
    vec3 tA = uRot * vec3(-sin(az), 0.0, cos(az));
    vec2 ring = vec2(cos(az), sin(az));
    float grain = 0.6 * snoise(vec3(ring * 46.0, vLocal.y * 3.0)) + 0.4 * snoise(vec3(ring * 140.0, vLocal.y * 9.0 + 5.0));
    // Plis en etoile vers le noeud : la pente du pli le long du tour
    // (pente adoucie : des pentes raides refletaient le studio en traits blancs, comme du verre)
    float pleatSlope = vPleatK * pleat(az, vLocal.y).y;
    Nr = normalize(N + uRot * wob * 0.028 + tA * (grain * 0.006 - 0.55 * clamp(pleatSlope, -1.0, 1.0)));
  } else {
    // Noeud : latex epais aux plis doux (pas de grain : il scintillait) ; levre roulee lisse
    vec3 q = vShape * 26.0;
    vec3 bump = vec3(snoise(q), snoise(q + 7.0), snoise(q + 13.0));
    Nr = normalize(N + uRot * bump * 0.06 * step(1.5, vPart));
  }

  float c = clamp(dot(N, V), 0.0, 1.0);
  vec3 nv = normalize(mat3(uViewM) * N);
  vec3 nr = normalize(mat3(uViewM) * Nr);
  vec3 vv = normalize(mat3(uViewM) * V);

  // Epaisseur : plus epais pres du col et au pole (le latex s'y etire moins), noeud et bord roule epais ;
  // marbrure du latex (epaisseur inegale, nuageuse)
  float neck = 1.0 - smoothstep(-1.42, -1.05, vLocal.y);
  float cap = exp(-dot(vLocal.xz, vLocal.xz) / 0.0018) * step(0.0, vLocal.y);
  float mottle = 0.13 * snoise(vLocal * 3.2 + 11.0) + 0.06 * snoise(vLocal * 9.0 + 4.0) + 0.03 * snoise(vLocal * 27.0);
  // Bout du ballon contre le noeud : latex a peine etire, presque aussi epais que le noeud ; entonnoir du
  // col ferme : latex fin, translucide (le jour passe au travers)
  float tip = 1.0 - smoothstep(-1.47, -1.34, vLocal.y);
  // Col (ouvert ou ferme en entonnoir) : hors de la sphere du ballon, meme latex que le reste (2026-12-25,
  // demande : la peau interieure du noeud qui se ferme n'avait pas la couleur du ballon)
  float neckZone = (1.0 - step(NECK_TO, vLocal.y)) * (1.0 - knot);
  // Col et entonnoir : l'epaisseur du corps (2026-12-26, demande : la peau interieure du noeud n'avait toujours
  // pas la texture du reste ; epais, le latex y saturait en rose lisse), raccordee en douceur au bout du ballon
  float nz = (1.0 - smoothstep(NECK_TO - 0.03, NECK_TO + 0.03, vLocal.y)) * (1.0 - knot);
  // (vu de dedans, le pole plus epais faisait une tache rouge au milieu de la vue)
  float th = uThick * (1.0 + (1.6 * neck * neck + 2.2 * tip * tip) * (1.0 - nz) + 1.3 * cap * mix(0.2, 1.0, outside) + 2.5 * roll) * (1.0 + mottle) * mix(1.0, 3.4, knot);
  vec3 sigma = -log(max(uTransmit, vec3(1e-3)));
  vec3 Tw = exp(-sigma * th / max(c, 0.4));
  float F = 0.045 + 0.955 * uSheen * pow(1.0 - c, 5.0);

  // Paroi avant : reflet du studio, fenetres nettes, halo satine, lueur autour des sources
  vec3 r = reflect(-vv, nr);
  // Plis du latex ramasse vers le noeud : reflets satines (nets, ils s'y brisaient en eclats blancs)
  float pz = uClose * (1.0 - smoothstep(NECK_TO, -1.12, vLocal.y)) * (1.0 - knot);
  vec3 spec = mix(studio(r, 0.008), studio(r, 0.28), max(uSatin, 0.85 * pz));
  spec += vec3(1.0, 0.97, 0.98) * uWindow * 0.9 * (1.0 - 0.75 * pz) * studioLights(r, 0.6);

  // Au travers des deux parois (meme incidence sur une sphere) : le papier flou et refracte, ombre comprise
  vec2 off = vec2(nv.x, -nv.y) * uRefract * (1.0 - c);
  vec2 bp = px - off;
  vec3 paper = toLinear(backgroundColor(bp, aa, uBlur * mix(4.0, 1.0, outside))) * pow(shadowAt(bp), vec3(2.2));
  // Vu de dedans, le jour au travers du latex : le papier fondu (ses amas de points y faisaient des taches)
  paper = mix(paper, toLinear(uPaper) * pow(shadowAt(bp), vec3(2.2)), (1.0 - outside) * 0.92);
  vec3 through = paper * Tw * Tw;
  // Reflet des fenetres sur la paroi du fond, vu de dedans (en miroir, en bas a droite)
  vec3 r2 = vec3(-2.0 * nv.z * nv.x, -2.0 * nv.z * nv.y, 2.0 * nv.z * nv.z - 1.0);
  vec3 inner = F * mix(studio(r2, 0.1), studio(r2, 0.35), 0.5) * Tw * 1.6;
  // Lumiere de la fenetre entree par la paroi eclairee, diffusee par la paroi du fond : tache coloree
  vec3 dirL = normalize(toLocal * -V);
  vec3 oc = vShape - vec3(0.0, uBody.y, 0.0);
  float bq = dot(oc, dirL);
  float cq = dot(oc, oc) - uBody.w * uBody.w;
  float chord = max(-bq + sqrt(max(bq * bq - cq, 0.0)), 0.05);
  vec3 nb = normalize(oc + dirL * chord);
  vec3 keyL = toLocal * normalize(transpose(mat3(uViewM)) * KEY);
  float lit = max(dot(nb, -keyL), 0.0);
  // (pas dans le col : hors de la sphere, la corde n'a pas de sens, la tache y faisait un rose vif)
  vec3 glow = uGlow * (0.05 + uGlowSpot * 0.8 * pow(lit, 4.0) * (1.0 - neckZone)) * Tw * (1.0 - knot);

  // Galaxie dedans : de la paroi avant a celle du fond (dehors), ou de l'entree dans la sphere a la paroi
  // vue de dedans (dans le col, par l'ouverture, par la dechirure)
  vec3 gEntry = vShape;
  vec3 gDir = dirL;
  float gChord = chord;
  if (outside < 0.5) {
    vec3 rd = normalize(vShape - uCamLocal);
    vec3 oc2 = uCamLocal - vec3(0.0, uBody.y, 0.0);
    float b2 = dot(oc2, rd);
    float disc = b2 * b2 - (dot(oc2, oc2) - uBody.w * uBody.w);
    float dist = length(vShape - uCamLocal);
    float t0 = 0.0;
    float t1 = 0.0;
    if (disc > 0.0) {
      float sq = sqrt(disc);
      t0 = clamp(-b2 - sq, 0.0, dist);
      t1 = clamp(-b2 + sq, 0.0, dist);
    }
    gEntry = uCamLocal + rd * t0;
    gDir = rd;
    gChord = max(t1 - t0, 0.0);
  }
  // (pas dans l'entonnoir du col ferme ; dechire, la paroi vue de dedans laisse la galaxie a son fantome, qui
  // garde la forme du ballon un instant)
  vec4 space = vec4(0.0);
  bool inBall = vLocal.y > NECK_TO || uClose < 0.5 || outside < 0.5;
  if (uNight > 0.001 && knot < 0.5 && gChord > 0.002 && rag < 0.05 && inBall && (outside > 0.5 || torn < 0.5)) {
    if (uGalaxyOn < 0.999) space = galaxy(gEntry, gDir, gChord, pxWorld, length(uCamPos - vWorld), 1.0 - outside);
    // Vraie galaxie (le tunnel et ses objets, rendus par le portail avec une camera calee sur la notre) : lue a
    // l'ecran, opaque selon la corde comme l'autre
    if (uGalaxyOn > 0.001) {
      vec2 suv = vClip.xy / vClip.w * 0.5 + 0.5;
      vec3 real = toLinear(texture2D(uGalaxy, suv).rgb);
      float cov = clamp(gChord / (2.0 * max(uBody.w, 0.1)), 0.0, 1.0);
      // (vue de dedans, on est dans l'espace : tout ce qu'on voit en est, comme dans le tunnel ; de dehors,
      // dense, le ballon est une fenetre sur la galaxie)
      float ar = mix(1.0 - exp(-5.0 * cov), 1.0, 1.0 - outside);
      space = mix(space, vec4(real * ar, ar), uGalaxyOn);
    }
  }
  // Col et entonnoir du noeud (hors de la sphere, vus de dehors ou par l'ouverture) : la meme vraie galaxie que
  // le corps, lue a l'ecran, dense comme lui (2026-12-26, demande)
  if (uGalaxyOn > 0.001 && uNight > 0.001 && neckZone > 0.5 && rag < 0.05 && torn < 0.5) {
    vec2 suvN = vClip.xy / vClip.w * 0.5 + 0.5;
    space = mix(space, vec4(toLinear(texture2D(uGalaxy, suvN).rgb) * 0.9, 0.9), uGalaxyOn);
  }
  // Vraie galaxie : sans le voile de la nuit (elle est deja la nuit du tunnel, rosie), moins teintee par la paroi
  // (ses objets gardent leurs couleurs), le latex diffuse moins de rose par-dessus
  float nightK = mix(uNight, 1.0, uGalaxyOn);
  vec3 interior = (through + inner + glow) * (1.0 - space.a * nightK) + space.rgb * mix(Tw, vec3(1.0), mix(0.45, 0.8, uGalaxyOn)) * nightK;

  // Latex lui-meme : diffusion (teinte saturee, plus vive du cote de la fenetre), eclat net de la lumiere
  // et son lustre plus large
  float lam = 0.5 + 0.5 * dot(nv, KEY);
  float absorbed = 1.0 - dot(Tw, vec3(0.3333));
  vec3 body = uDeep * absorbed * (0.22 + 0.78 * lam) * 0.55 * (1.0 - 0.55 * space.a * uGalaxyOn);
  vec3 h = normalize(KEY + vv);
  float nh = max(dot(nr, h), 0.0);
  float spot = pow(nh, 420.0) * 1.6 + pow(nh, 60.0) * 0.06;

  vec3 col = (1.0 - F) * interior + body + F * spec + vec3(spot);
  // Contour de la paroi du fond, juste en dedans de la silhouette : filet clair (le ballon se lit en volume)
  col += uRimTint * 0.2 * exp(-pow((c - 0.3) / 0.08, 2.0)) * (1.0 - knot) * (1.0 - 0.4 * uNight);

  // Noeud, levre et queue : latex epais, presque opaque, sature ; ses bords fins laissent passer la
  // lumiere ; creux entre les tours plus sombres
  vec3 nl = toLocal * N;
  vec3 fromKnot = vShape - KC;
  float ao = 0.42 + 0.58 * smoothstep(-0.5, 0.7, dot(nl, normalize(fromKnot + vec3(0.0, -0.01, 0.0))));
  ao *= 1.0 - 0.35 * smoothstep(0.0, 1.0, nl.y) * (1.0 - smoothstep(KC.y, KC.y + 0.12, vShape.y));
  vec3 knotCol = (uDeep * (0.18 + 0.82 * lam) * 0.85 + uGlow * 0.3 * pow(1.0 - c, 1.5) * lam) * ao * mix(0.35, 1.0, outside);
  // Latex epais satine (pas une perle de verre) : reflets du studio adoucis, eclat discret
  vec3 knotSpec = mix(studio(r, 0.06), studio(r, 0.3), 0.65);
  knotCol += F * knotSpec * 0.9 * ao + vec3(spot) * 0.45 * ao;
  col = mix(col, knotCol, knot);
  // Bord roule de la dechirure : latex ramasse, plus sombre, avec son reflet
  col = mix(col, uDeep * (0.4 + 0.6 * lam) + F * spec * 0.6 + vec3(spot), roll * 0.85);

  // Paroi vue de dedans : le jour au travers d'une paroi, le latex, la galaxie entre l'oeil et elle
  vec3 within = paper * Tw + body * 0.8 + glow * 0.6;
  vec3 tintIn = uGlow / max(max(uGlow.r, max(uGlow.g, uGlow.b)), 1e-3);
  within = within * (1.0 - space.a * mix(min(uNight * 1.33, 0.97), 1.0, uGalaxyOn)) + space.rgb * mix(vec3(1.0), tintIn, 0.55 * (1.0 - 0.9 * uGalaxyOn)) * nightK;
  // Dedans du col (vu de dehors par l'ouverture, ou de dedans en sortant) et de l'entonnoir du noeud : la teinte
  // du corps du ballon (epaisseur du corps, deux parois, assombri par la nuit comme lui), pas le magenta du latex
  // epais du col (2026-12-25, demande : la peau interieure du noeud qui se ferme n'avait pas sa couleur)
  vec3 TwB = exp(-sigma * uThick * (1.0 + mottle) / max(c, 0.4));
  // (la vraie galaxie aussi, comme le corps)
  vec3 neckIn = paper * TwB * TwB * mix(1.0, 0.62, uNight) * (1.0 - space.a) + space.rgb * mix(TwB, vec3(1.0), 0.8) + body * 0.6 * (1.0 - 0.55 * space.a) + F * spec * 0.5;
  within = mix(within, neckIn, neckZone * (1.0 - outside));
  col = mix(within, col, max(outside, knot));

  // Lambeau : latex retracte, bien plus epais (sature, presque opaque), une seule paroi, ses plis
  if (rag > 0.0005) {
    float thR = uThick * (2.4 + 4.5 * rag) * (1.0 + mottle) + 2.0 * roll;
    vec3 TwR = exp(-sigma * thR / max(c, 0.35));
    vec3 bodyR = uDeep * (1.0 - dot(TwR, vec3(0.3333))) * (0.2 + 0.8 * lam) * 0.72;
    vec3 colR = (1.0 - F) * (paper * TwR + bodyR + glow * 0.4) + F * spec * 0.75 + vec3(spot) * 0.8;
    col = mix(col, colR, ragK);
  }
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
  vec3 axis = uKnotPos + vec3(0.0, -0.012 - s * uLength, -0.02);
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

/** Ombre portee sur le fond : facteur multiplie (DstColor, Zero), ecrit tel quel. */
export const SHADOW_FS = /* glsl */ `
${SHADOW_GLSL}
uniform vec2 uView;
uniform float uPixelRatio;
void main() {
  vec2 px = vec2(gl_FragCoord.x / uPixelRatio, uView.y - gl_FragCoord.y / uPixelRatio);
  gl_FragColor = vec4(shadowAt(px), 1.0);
}`;
