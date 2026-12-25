import { BACKGROUND_GLSL } from './backgroundGlsl';

// Shaders de l'éclatement de la fiole (fin de /bizarre). ASCII uniquement.
// - Gouttes (passe hors scène) : épaisseur des gouttes en vol et des gouttes qui pendent, additionnée
//   dans une cible flottante en px CSS (ellipsoïdes étirés par le flou de bougé, masse conservée) ;
// - liquide (calque plein écran, px CSS, sortie sRGB prémultipliée) : trois nappes d'épaisseur (gouttes,
//   film sur les lettres invisibles lu dans la simulation enregistrée et rogné par la SDF du mot, flaque
//   au sol vue écrasée). Rendu physique simplifié, en linéaire : fond réfracté selon la pente de la
//   surface, absorbé (Beer-Lambert, coefficients tirés de la teinte du liquide) et diffusé selon
//   l'épaisseur traversée, bord plus sombre en incidence rasante, foyer lumineux du côté opposé à la
//   lumière, reflets du studio (Fresnel de l'eau, fenêtres, point brillant net), flaque qui reflète le
//   mot ; ombre colorée et caustique du film sur le fond, ombre douce des gouttes, brume de l'éclatement ;
// - éclats (scène 3D) : verre presque transparent, Fresnel, reflets des fenêtres, éclat net quand une
//   face passe dans la lumière, tranche épaisse vert sombre qui s'allume face à la lumière, gouttes de
//   liquide sur certains ; traînée de bougé ; ombre projetée sur le sol.

export const DROPS_VS = /* glsl */ `
uniform vec2 uView;
attribute vec4 aA;
attribute vec4 aB;
varying vec2 vLocal;
varying vec4 vShape;
varying float vSmear;
// aA : centre (px), rayon (px), masse conservee le long de la trainee (0 ou 1) ; aB : direction,
// trainee (px, le long de -direction), aplatissement (rayon le long / rayon en travers)
void main() {
  vec2 d = aB.xy;
  vec2 across = vec2(-d.y, d.x);
  float r = aA.z;
  float ru = r * aB.w;
  float rw = r / aB.w;
  float len = aB.z;
  vec2 c = position.xy + 0.5;
  float u = mix(-len - ru - 1.5, ru + 1.5, c.x);
  float w = mix(-rw - 1.5, rw + 1.5, c.y);
  vLocal = vec2(u, w);
  vShape = vec4(ru, rw, len, r);
  vSmear = aA.w;
  vec2 px = aA.xy + d * u + across * w;
  // Rangee 0 de la cible = haut de l'ecran : le calque la lit en p / taille
  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, px.y / uView.y * 2.0 - 1.0, 0.0, 1.0);
}`;

export const DROPS_FS = /* glsl */ `
varying vec2 vLocal;
varying vec4 vShape;
varying float vSmear;
// R : epaisseur (px) ; G : couverture (part du temps de pose ou la goutte couvre le pixel). Le calque
// ombre une goutte nette d'epaisseur R / G et la pose avec l'opacite G : vrai flou de bouge (la trainee
// est plus transparente, pas plus mince). A : hauteur de la surface, melangee en max (union des gouttes :
// une masse liquide reste lisse, sans les coutures des gouttes qu'elle contient).
void main() {
  float u = vLocal.x;
  float w = vLocal.y;
  float len = vShape.z;
  float uc = u - clamp(u, -len, 0.0);
  float d2 = uc * uc / (vShape.x * vShape.x) + w * w / (vShape.y * vShape.y);
  float core = sqrt(max(1.0 - d2, 0.0));
  float f;
  if (vSmear > 0.5) {
    // Part du temps de pose : la goutte (corde c a cette hauteur) est passee de -len a 0
    float c = vShape.x * sqrt(max(1.0 - w * w / (vShape.y * vShape.y), 0.0));
    float span = max(len, 1.0);
    f = clamp((min(span, c - u) - max(0.0, -u - c)) / span, 0.0, 1.0);
    f *= clamp((vShape.y - abs(w)) + 0.5, 0.0, 1.0);
  } else {
    f = clamp((1.0 - sqrt(d2)) * min(vShape.x, vShape.y) + 0.5, 0.0, 1.0);
  }
  gl_FragColor = vec4(2.0 * vShape.w * core * f, f, 0.0, vShape.w * core * f);
}`;

export const LIQUID_VS = /* glsl */ `
uniform vec2 uView;
uniform vec3 uZoom;
varying vec2 vPx;
void main() {
  vec2 f = position.xy + 0.5;
  // Zoom de la fin (plongee dans le trou du R ; identite sinon) : point de la scene vu par ce pixel
  vPx = uZoom.xy + vec2(f.x, 1.0 - f.y) * uView * uZoom.z;
  gl_Position = vec4(position.xy * 2.0, 0.0, 1.0);
}`;

const STUDIO_GLSL = /* glsl */ `
// Fenetre du studio vue dans la direction r (projection gnomonique autour de son axe)
float windowPanes(vec3 r, vec3 axis, vec2 halfSize, float soft) {
  vec3 d = normalize(axis);
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), d));
  vec3 w = cross(d, u);
  float cd = dot(r, d);
  if (cd <= 0.0) return 0.0;
  vec2 q = vec2(dot(r, u), dot(r, w)) / cd;
  vec2 e = 1.0 - smoothstep(halfSize - soft, halfSize + soft, abs(q));
  return e.x * e.y;
}

float studioWindows(vec3 r) {
  return windowPanes(r, vec3(-0.67, 0.74, -0.1), vec2(0.45, 0.35), 0.04)
    + 0.8 * windowPanes(r, vec3(0.77, 0.63, 0.0), vec2(0.25, 0.22), 0.04);
}
`;

/** Lecture bicubique (B-spline, pente continue) : liquide et portail de la fin. */
export const BICUBIC_GLSL = /* glsl */ `
// B-spline cubique en quatre lectures bilineaires (pente continue : pas de facettes dans les reflets)
vec4 cubicWeights(float v) {
  vec4 n = vec4(1.0, 2.0, 3.0, 4.0) - v;
  vec4 s = n * n * n;
  float x = s.x;
  float y = s.y - 4.0 * s.x;
  float z = s.z - 4.0 * s.y + 6.0 * s.x;
  return vec4(x, y, z, 6.0 - x - y - z) * (1.0 / 6.0);
}

vec4 bicubic(sampler2D tex, vec2 size, vec2 uv) {
  vec2 st = uv * size - 0.5;
  vec2 fxy = fract(st);
  st -= fxy;
  vec4 xc = cubicWeights(fxy.x);
  vec4 yc = cubicWeights(fxy.y);
  vec4 c = st.xxyy + vec2(-0.5, 1.5).xyxy;
  vec4 s = vec4(xc.xz + xc.yw, yc.xz + yc.yw);
  vec4 off = (c + vec4(xc.yw, yc.yw) / s) / size.xxyy;
  vec4 s0 = texture2D(tex, off.xz);
  vec4 s1 = texture2D(tex, off.yz);
  vec4 s2 = texture2D(tex, off.xw);
  vec4 s3 = texture2D(tex, off.yw);
  float sx = s.x / (s.x + s.y);
  float sy = s.z / (s.z + s.w);
  return mix(mix(s3, s2, sx), mix(s1, s0, sx), sy);
}
`;

export const LIQUID_FS = /* glsl */ `
${BACKGROUND_GLSL}
${STUDIO_GLSL}
uniform sampler2D uDrops;
uniform vec2 uDropsSize;
uniform sampler2D uFilm;
uniform vec2 uFilmSize;
uniform vec4 uFilmRect;
uniform float uFilmMix;
uniform sampler2D uSdf;
uniform vec2 uSdfSize;
uniform vec4 uSdfRect;
uniform sampler2D uFloor;
uniform vec2 uFloorSize;
uniform vec4 uFloorRect;
uniform float uFloorMix;
uniform float uSquash;
uniform float uLu;
uniform float uHMax;
uniform vec3 uSigma;
uniform vec3 uBodyColor;
uniform float uScatter;
uniform float uRefract;
uniform float uGloss;
uniform float uEdge;
uniform vec2 uRim;
uniform float uTintDepth;
uniform float uWetAt;
uniform float uRipple;
uniform vec2 uShadowOffset;
uniform float uShadow;
uniform float uCaustic;
uniform float uClock;
uniform vec4 uMist;
uniform float uOpacity;
uniform float uDry;
uniform float uBevel;
uniform float uDryRefract;
uniform float uDryShadow;
varying vec2 vPx;

const vec3 LIGHT = vec3(-0.45, 0.62, 0.64);

vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

${BICUBIC_GLSL}
// Distance au mot (px), prolongee hors de son rectangle
float wordSdf(vec2 p) {
  vec2 uv = (p - uSdfRect.xy) / uSdfRect.zw;
  vec2 c = clamp(uv, 0.0, 1.0);
  return bicubic(uSdf, uSdfSize, c).r + length((uv - c) * uSdfRect.zw);
}

// Film enregistre (px de reference) : deux images entrelacees ; mouvement entre elles
float filmRaw(vec2 p, out float motion) {
  vec2 uv = clamp((p - uFilmRect.xy) / uFilmRect.zw, 0.0, 1.0);
  vec2 rg = bicubic(uFilm, uFilmSize, uv).rg;
  vec2 hh = rg * rg * uHMax;
  motion = abs(hh.y - hh.x);
  return mix(hh.x, hh.y, uFilmMix);
}

// Film sur les lettres : rogne par le mot, arrondi contre le bord (menisque sur uEdge px de reference)
// et bourrelet le long du bord (le liquide s'accroche a l'arete de la lettre : uRim = hauteur, largeur)
float filmAt(vec2 p, float sdf, out float motion, out float raw) {
  float h = filmRaw(p, motion);
  raw = h;
  float d = max(-sdf, 0.0);
  float edge = sqrt(clamp(d / max(uEdge * uLu, 0.75), 0.0, 1.0));
  float rimW = max(uRim.y * uLu, 1.2);
  float wet = smoothstep(0.05, 0.4, h);
  float bead = wet * uRim.x * exp(-d / rimW) * sqrt(clamp(d / max(0.35 * rimW, 0.6), 0.0, 1.0));
  return h * edge + bead;
}

// Flaque au sol : profondeur = ecart sous la ligne de base / ecrasement
float floorAt(vec2 p) {
  float depth = (p.y - uFloorRect.y) / uSquash;
  vec2 uv = vec2((p.x - uFloorRect.x) / uFloorRect.z, depth / uFloorRect.w);
  vec2 rg = bicubic(uFloor, uFloorSize, clamp(uv, 0.0, 1.0)).rg;
  vec2 hh = rg * rg * uHMax;
  float inside = step(0.0, uv.x) * step(uv.x, 1.0) * smoothstep(-0.004, 0.004, uv.y) * step(uv.y, 1.0);
  return mix(hh.x, hh.y, uFloorMix) * inside;
}

// Corps du liquide vu au travers (lineaire) : fond refracte, absorbe et diffuse sur l'epaisseur H
// (px de reference) x allongement du trajet
vec3 liquidBody(vec2 p, float H, vec3 n, float path, float aa) {
  vec2 off = -vec2(n.x, -n.y) * H * uLu * uRefract;
  // Fond flou au travers d'une epaisseur (la trame ne crepite pas dans les grosses gouttes)
  vec3 bg = toLinear(backgroundColor(p + off, aa, clamp(H * uLu * 0.2, 0.0, 5.0)));
  // Epaisseur optique bornee (2,5 x l'epaisseur du ton moyen) : les grosses gouttes restent ambrees,
  // pas noires (la lumiere qui les traverse est concentree)
  float L = H * path;
  L = L / (1.0 + L / (1.8 * uTintDepth));
  vec3 T = exp(-uSigma * L);
  float S = 1.0 - exp(-uScatter * L);
  float lit = 0.6 + 0.4 * max(dot(n, normalize(LIGHT)), 0.0);
  return mix(bg * T, uBodyColor * lit, S);
}

vec3 studio(vec3 r) {
  float up = smoothstep(-0.6, 0.85, r.y);
  vec3 env = mix(vec3(0.4, 0.4, 0.42), vec3(0.97), up);
  env *= mix(1.0, 0.5, smoothstep(0.3, 1.0, r.z));
  // Boite a lumiere face au mot (derriere l'objectif, un peu haute) : lustre doux des surfaces de face
  float box = windowPanes(r, vec3(-0.08, 0.16, 1.0), vec2(0.32, 0.22), 0.12);
  return env + vec3(2.4 * studioWindows(r) + 3.5 * box);
}

// Surface vue de face (gouttes, film) : n en espace de vue (y vers le haut)
vec3 shadeFront(vec2 p, float H, vec3 n, float aa) {
  vec3 L = normalize(LIGHT);
  float c = clamp(n.z, 0.0, 1.0);
  vec3 body = liquidBody(p, H, n, 1.0, aa);
  // Incidence rasante : la refraction ramene la piece sombre derriere l'objectif
  body *= 1.0 - 0.55 * smoothstep(0.2, 0.85, 1.0 - c);
  // Foyer : la lumiere entree en haut a gauche se concentre en bas a droite, contre le bord
  vec2 away = -normalize(L.xy);
  float side = dot(n.xy, away) / max(length(n.xy), 1e-3);
  float ring = smoothstep(0.06, 0.4, 1.0 - c) * (1.0 - smoothstep(0.55, 0.9, 1.0 - c));
  body += uBodyColor * smoothstep(0.2, 0.9, side) * ring * 0.55 * (1.0 - exp(-H * 0.5));
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  float F = 0.02 + 0.98 * pow(1.0 - c, 5.0);
  vec3 col = body * (1.0 - F) + studio(r) * F * uGloss;
  vec3 hv = normalize(L + vec3(0.0, 0.0, 1.0));
  col += vec3(1.6 * uGloss) * pow(max(dot(n, hv), 0.0), 700.0);
  return col;
}

void main() {
  vec2 p = vPx;
  float aa = abs(dFdx(p.x));

  // Nappes (et leurs pentes) hors de tout branchement
  vec3 dr = bicubic(uDrops, uDropsSize, p / uDropsSize).rga;
  float coverD = clamp(dr.y, 0.0, 1.0);
  // Epaisseur d'une goutte nette (masse / part du temps de pose) ; dans un filet, celle de l'union
  // (hauteur en max) : pas de bosses la ou les perles et leurs cols se chevauchent
  float hd = min(dr.x / clamp(dr.y, 1e-3, 1.0), 2.0 * dr.z / clamp(dr.y, 1e-3, 1.0));
  float sdf = wordSdf(p);
  float motion;
  float hraw;
  float hf = filmAt(p, sdf, motion, hraw);
  float hp = floorAt(p);
  vec2 gf = vec2(dFdx(hf), dFdy(hf)) / aa * uLu;
  vec2 gp = vec2(dFdx(hp), dFdy(hp)) / aa * uLu;
  float sdfW = max(fwidth(sdf), 1e-3);
  // Pente du champ du mot (vers l'exterieur, y vers le haut de l'ecran) : biseau des lettres seches
  vec2 gs = vec2(dFdx(sdf), dFdy(sdf)) / aa;

  // Ombre du film et des gouttes sur le fond (decalees, lumiere en haut a gauche)
  vec2 q = p - uShadowOffset;
  float dummy;
  float hq = filmRaw(q, dummy);
  float sdfQ = wordSdf(q);
  float hs = hq * clamp(0.5 + (hq - uWetAt) / max(fwidth(hq), 1e-4), 0.0, 1.0) * clamp(0.5 - sdfQ / max(fwidth(sdfQ), 1e-3), 0.0, 1.0);
  float hds = texture2D(uDrops, (p - uShadowOffset * 2.2) / uDropsSize).r / max(uLu, 0.2);
  vec3 paper = toLinear(uPaper);
  vec4 o = vec4(0.0);
  float sh = uShadow * (1.0 - exp(-0.8 * hs)) + 0.35 * uShadow * (1.0 - exp(-0.15 * hds));
  // Ombre douce des lettres seches (verre clair : a peine)
  sh += uDry * uDryShadow * clamp(0.5 - (sdfQ - 3.0 * uLu) / (6.0 * uLu), 0.0, 1.0) * (1.0 - smoothstep(-0.5, 0.5, -sdf));
  if (sh > 0.002) {
    vec3 tint = paper * mix(vec3(1.0), exp(-uSigma * max(hs, 1.5) * 0.7), 0.9) * 0.82;
    o = vec4(toSrgb(tint), 1.0) * min(sh, 0.9);
    // Caustique : la lumiere concentree par les bourrelets epais
    float ca = uCaustic * smoothstep(1.5, 5.0, hs) * (1.0 - smoothstep(5.0, 11.0, hs));
    o.rgb += toSrgb(uBodyColor) * ca * 0.6;
  }

  // Lettres seches : le mot, en verre clair, se devine (demande : lisible meme la ou le liquide n'est
  // pas alle) ; biseau arrondi qui refracte le fond et prend les reflets du studio, voile tres leger,
  // lisere sombre au bord (reflexion totale), eclat net dans la lumiere
  float inWord = clamp(0.5 - sdf / sdfW, 0.0, 1.0);
  if (uDry > 0.001 && inWord > 0.0) {
    float d = max(-sdf, 0.0);
    float bev = max(uBevel * uLu, 1.5);
    float k = clamp(d / bev, 0.0, 1.0);
    // Profil en quart de cercle : raide au bord, plat au milieu
    float q1 = 1.0 - k;
    float slope = min(q1 / sqrt(max(1.0 - q1 * q1, 0.03)), 4.0);
    vec3 n = normalize(vec3(gs * slope, 1.0));
    vec2 off = -vec2(n.x, -n.y) * uDryRefract * bev;
    vec3 bg = toLinear(backgroundColor(p + off, aa, 0.8));
    float c = clamp(n.z, 0.0, 1.0);
    float F = 0.04 + 0.96 * pow(1.0 - c, 5.0);
    vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
    vec3 glass = bg * vec3(0.955, 0.962, 0.97) * (1.0 - F) + studio(r) * F;
    glass *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 1.4 * aa + 0.4, d));
    vec3 hv = normalize(normalize(LIGHT) + vec3(0.0, 0.0, 1.0));
    glass += vec3(1.3) * pow(max(dot(n, hv), 0.0), 300.0) * q1;
    float a = inWord * uDry;
    o = vec4(toSrgb(glass), 1.0) * a + o * (1.0 - a);
  }

  // Film sur les lettres et flaque (au fond), puis gouttes (devant) ; ligne de contact nette (bord du
  // mouille)
  float wetW = max(fwidth(hraw), 1e-4);
  float coverF = inWord * clamp(0.5 + (hraw - uWetAt) / wetW, 0.0, 1.0);
  float coverP = smoothstep(0.08, 0.3, hp);
  if (coverF > 0.0 || coverP > 0.0) {
    vec3 col;
    if (coverF >= coverP) {
      // Film : surface face a nous, rides qui descendent la ou il coule
      vec3 n = normalize(vec3(-gf.x, -gf.y, 1.0));
      vec2 rip = vec2(valueNoise(vec2(p.x * 0.12, p.y * 0.04 - uClock * 7.0)), valueNoise(vec2(p.x * 0.09 + 7.0, p.y * 0.05 - uClock * 6.0)));
      n = normalize(n + vec3(rip * uRipple * min(motion * 2.0, 1.0), 0.0));
      col = shadeFront(p, hf, n, aa);
      o = vec4(toSrgb(col), 1.0) * coverF + o * (1.0 - coverF);
    } else {
      // Flaque vue en rasant : reflet du mot et du fond (miroir de la ligne de base), corps profond
      vec3 n = normalize(vec3(-gp.x, 1.0, gp.y * uSquash));
      vec3 v = normalize(vec3(0.0, -uSquash, -1.0));
      float c = clamp(dot(-v, n), 0.0, 1.0);
      float F = 0.02 + 0.98 * pow(1.0 - c, 5.0);
      vec2 pm = vec2(p.x + n.x * 30.0 * uLu, 2.0 * uFloorRect.y - p.y - n.z * 20.0 * uLu);
      float sdfM = wordSdf(pm);
      float motionM;
      float rawM;
      float hm = filmAt(pm, sdfM, motionM, rawM) * clamp(0.5 - sdfM, 0.0, 1.0);
      vec3 mirror = toLinear(backgroundColor(pm, aa, 1.0));
      mirror = mix(mirror, liquidBody(pm, hm, vec3(0.0, 0.0, 1.0), 1.0, aa), smoothstep(0.03, 0.15, hm));
      vec3 body = liquidBody(p, hp, vec3(0.0, 0.0, 1.0), 1.0 / max(uSquash, 0.1), aa);
      vec3 r = reflect(v, n);
      col = mix(body, mirror, clamp(F * 2.2, 0.0, 0.85)) + vec3(2.0 * uGloss) * studioWindows(r) * F;
      o = vec4(toSrgb(col), 1.0) * coverP + o * (1.0 - coverP);
    }
  }
  float hdr = hd / max(uLu, 0.2);
  if (coverD > 0.002) {
    // Pente par differences centrees sur 1,5 px (lisse : pas de couture entre gouttes qui se touchent)
    vec2 e = vec2(1.5, 0.0);
    float rx0 = bicubic(uDrops, uDropsSize, (p - e.xy) / uDropsSize).a;
    float rx1 = bicubic(uDrops, uDropsSize, (p + e.xy) / uDropsSize).a;
    float ry0 = bicubic(uDrops, uDropsSize, (p - e.yx) / uDropsSize).a;
    float ry1 = bicubic(uDrops, uDropsSize, (p + e.yx) / uDropsSize).a;
    vec2 gd = vec2(rx1 - rx0, ry1 - ry0) / (2.0 * e.x) / max(coverD, 0.35);
    vec3 n = normalize(vec3(-gd.x, gd.y, 1.0));
    vec3 col = shadeFront(p, hdr, n, aa);
    o = vec4(toSrgb(col), 1.0) * coverD + o * (1.0 - coverD);
  }

  // Brume de l'eclatement
  if (uMist.w > 0.0) {
    float m = uMist.w * (1.0 - smoothstep(0.0, 1.0, length(p - uMist.xy) / uMist.z));
    m *= 0.55 + 0.45 * valueNoise(p * 0.018 + uClock * 0.6);
    o = vec4(vec3(0.97), 1.0) * m + o * (1.0 - m);
  }
  gl_FragColor = o * uOpacity;
}`;

export const SHARD_VS = /* glsl */ `
uniform sampler2D uPose;
uniform float uScale;
uniform float uExposure;
attribute float aShard;
attribute float aEdge;
varying vec3 vNormalView;
varying vec3 vView;
varying float vEdge;
varying float vSeed;
varying float vSmear;

vec3 qrot(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

// Eclat : pose lue dans la texture (position + rayon, rotation, vitesse) ; les sommets du cote qui
// fuit sont tires en arriere (trainee de bouge, plus pale)
void main() {
  int id = int(aShard + 0.5);
  vec4 P = texelFetch(uPose, ivec2(0, id), 0);
  vec4 Q = texelFetch(uPose, ivec2(1, id), 0);
  vec4 V = texelFetch(uPose, ivec2(2, id), 0);
  vec3 local = qrot(Q, position * uScale);
  vec3 n = qrot(Q, normal);
  float sp = length(V.xyz);
  float trail = sp * uExposure;
  if (sp > 1e-5 && dot(local, V.xyz) < 0.0) local -= V.xyz / sp * trail;
  vSmear = P.w / (P.w + trail);
  vec4 mv = viewMatrix * vec4(P.xyz + local, 1.0);
  vView = mv.xyz;
  vNormalView = normalize(mat3(viewMatrix) * n);
  vEdge = aEdge;
  vSeed = aShard;
  gl_Position = projectionMatrix * mv;
}`;

export const SHARD_FS = /* glsl */ `
${STUDIO_GLSL}
uniform vec3 uWet;
uniform float uWetK;
uniform float uFade;
varying vec3 vNormalView;
varying vec3 vView;
varying float vEdge;
varying float vSeed;
varying float vSmear;

float hash1(float n) {
  return fract(sin(n * 12.9898 + 1.618) * 43758.5453);
}

void main() {
  vec3 n = normalize(vNormalView);
  vec3 v = normalize(-vView);
  if (dot(n, v) < 0.0) n = -n;
  float c = clamp(dot(n, v), 0.0, 1.0);
  float F = 0.04 + 0.96 * pow(1.0 - c, 5.0);
  vec3 r = reflect(-v, n);
  float win = studioWindows(r);
  float env = mix(0.82, 1.0, smoothstep(-0.4, 0.9, r.y));
  vec3 L = normalize(vec3(-0.45, 0.62, 0.64));
  vec3 hv = normalize(L + v);
  float nh = max(dot(n, hv), 0.0);
  // Indice de l'eclat arrondi (la valeur interpolee bouge d'un rien d'un pixel a l'autre)
  float seed = floor(vSeed + 0.5);
  vec4 o;
  if (vEdge > 0.5) {
    // Tranche : verre vu dans son epaisseur, gris vert translucide, blanche face a la lumiere
    float lit = clamp(win * 1.3 + pow(nh, 30.0) * 1.1, 0.0, 1.0);
    float a = mix(0.18, 0.95, lit);
    o = vec4(mix(vec3(0.44, 0.54, 0.52), vec3(1.0), lit), 1.0) * a;
  } else {
    // Face : presque rien de face, voile gris vert en biais, reflets du studio et eclat net
    float a = 0.02 + 0.1 * pow(1.0 - c, 2.0);
    o = vec4(vec3(0.5, 0.58, 0.56), 1.0) * a;
    float wet = uWetK * step(0.6, hash1(seed * 7.31)) * (0.4 + 0.6 * hash1(seed * 3.7));
    o = vec4(uWet, 1.0) * wet + o * (1.0 - wet);
    float spec = clamp(win * 1.6 * F + pow(nh, 900.0) * 8.0, 0.0, 1.0);
    // Reflet du studio clair (fond et sol blancs, drapeaux noirs sur les cotes) : en biais, le verre
    // prend la couleur du decor, il ne grise pas
    float flag = smoothstep(0.7, 0.9, abs(r.x)) * (1.0 - smoothstep(0.2, 0.6, r.y));
    float refl = clamp(F * 1.1, 0.0, 0.9);
    o = vec4(vec3(mix(0.96, 0.25, flag) * env + 0.0), 1.0) * refl + o * (1.0 - refl);
    o = vec4(1.0) * spec + o * (1.0 - spec);
  }
  gl_FragColor = o * vSmear * uFade;
}`;

export const SHARD_SHADOW_VS = /* glsl */ `
uniform sampler2D uPose;
uniform float uScale;
uniform float uFloor;
uniform vec3 uLightDir;
attribute float aShard;
attribute float aEdge;
varying float vLift;
varying float vEdge;

vec3 qrot(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

// Ombre : l'eclat projete sur le sol le long de la lumiere ; elle s'efface quand il est haut
void main() {
  int id = int(aShard + 0.5);
  vec4 P = texelFetch(uPose, ivec2(0, id), 0);
  vec4 Q = texelFetch(uPose, ivec2(1, id), 0);
  vec3 world = P.xyz + qrot(Q, position * uScale);
  float lift = max(world.y - uFloor, 0.0);
  world -= uLightDir * (lift / max(uLightDir.y, 0.1));
  world.y = uFloor;
  vLift = (P.y - uFloor) / max(P.w, 1e-3);
  vEdge = aEdge;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}`;

export const SHARD_SHADOW_FS = /* glsl */ `
uniform float uShadow;
uniform float uFade;
varying float vLift;
varying float vEdge;
void main() {
  if (vEdge > 0.5) discard;
  float a = 0.5 * uShadow * (1.0 - smoothstep(0.3, 3.0, vLift)) * uFade;
  gl_FragColor = vec4(vec3(0.16, 0.17, 0.19) * a, a);
}`;
