import { NOISE_GLSL } from '@/components/background/shaders/noise';

// Objets de l'espace du tunnel de la fin (`space.ts`) : planetes (geante gazeuse et son anneau, monde
// oceanique et ses nuages, lune crateree, monde desertique), halos d'atmosphere, asteroides, engins
// (satellites, sonde, station en anneau), comete. Rendu realiste (2026-12-25, demande : "un effet reel pas
// cartoon") : un soleil dur de cote (face de nuit noire, terminateur), ciel presque noir, contre-jour faible
// de la lumiere du bout teintee par la formule ; teintes et details d'images d'astronomie. Rendus dans la
// cible lineaire HDR du tunnel : les parties vives (feux, reflets) passent le seuil du bloom. ASCII uniquement.

const SPACE_COMMON = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uAmbient;
uniform vec3 uEndPos;
uniform vec3 uEndColor;
uniform float uReveal;
uniform vec2 uFade;
uniform float uTime;

// Parait avec les etoiles ; sort du lointain en approchant (plein a uFade.x, absent a uFade.y)
float spaceFade(vec3 world) {
  float dist = length(world - cameraPosition);
  return uReveal * (1.0 - smoothstep(uFade.x, uFade.y, dist));
}

// Soleil dur (enveloppe seulement pour les atmospheres epaisses), ciel presque noir, contre-jour faible de
// la lumiere du bout
vec3 spaceShade(vec3 albedo, vec3 N, vec3 V, vec3 P, float wrap, float shadow) {
  float ndl = dot(N, uSunDir);
  float diff = max((ndl + wrap) / (1.0 + wrap), 0.0) * shadow;
  vec3 L2 = normalize(uEndPos - P);
  float back = max(dot(N, L2), 0.0);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  float sky = 0.5 + 0.5 * N.y;
  return albedo * (uSunColor * diff + uAmbient * sky + uEndColor * back * 0.08) + uEndColor * back * rim * 0.12;
}

float spaceSpec(vec3 N, vec3 V, float power) {
  vec3 H = normalize(uSunDir + V);
  return pow(max(dot(N, H), 0.0), power) * step(0.0, dot(N, uSunDir));
}

// Reflet du ciel : bleu nuit, bande claire de la Voie lactee
vec3 skyReflect(vec3 R) {
  float band = exp(-pow(R.y * 3.0, 2.0));
  return vec3(0.03, 0.05, 0.12) + vec3(0.12, 0.16, 0.32) * band;
}

// Relief : normale inclinee par la pente de la hauteur a l'ecran (bump de Mikkelsen)
vec3 bumpNormal(vec3 n, vec3 pos, float h) {
  vec3 dpx = dFdx(pos);
  vec3 dpy = dFdy(pos);
  float dhx = dFdx(h);
  float dhy = dFdy(h);
  vec3 r1 = cross(dpy, n);
  vec3 r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * n - grad);
}

// Anneau de la geante (comme Saturne) : anneau C mince et pale, B dense, division de Cassini, A plus
// clair-seme et sa division d'Encke ; myriade d'anneaux fins (sommes de sinus, moyennees au-dela de la
// taille du pixel fw, en part de la largeur) ; r en rayons de la planete
float ringletSum(float x, float fw) {
  float sum = 0.0;
  float freq = 37.0;
  float amp = 0.5;
  for (int i = 0; i < 5; i++) {
    float keep = 1.0 - smoothstep(0.15, 0.5, fw * freq);
    sum += amp * keep * sin(x * freq * 6.2831853 + float(i) * 1.7 + sin(x * freq * 0.37) * 2.0);
    freq *= 2.13;
    amp *= 0.72;
  }
  return sum;
}

float ringDensity(float r, float inner, float outer, float fw) {
  float x = (r - inner) / (outer - inner);
  if (x < 0.0 || x > 1.0) return 0.0;
  float edge = smoothstep(0.0, 0.01, x) * (1.0 - smoothstep(0.985, 1.0, x));
  float c = mix(0.06, 0.2, smoothstep(0.0, 0.22, x));
  float b = mix(0.7, 1.0, smoothstep(0.22, 0.45, x)) * (1.0 - 0.15 * smoothstep(0.45, 0.6, x));
  float a = 0.55 + 0.1 * smoothstep(0.66, 0.85, x);
  float d = mix(c, b, smoothstep(0.21, 0.235, x));
  d = mix(d, 0.04, smoothstep(0.595, 0.605, x) * (1.0 - smoothstep(0.655, 0.665, x)));
  d = mix(d, a, smoothstep(0.655, 0.665, x));
  d *= 1.0 - 0.92 * (1.0 - smoothstep(0.003, 0.007, abs(x - 0.93)));
  d *= 1.0 + 0.6 * ringletSum(x, fw);
  return clamp(d, 0.0, 1.0) * edge;
}
`;

const SPACE_NOISE = /* glsl */ `
${NOISE_GLSL}
float spaceFbm(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * snoise(p);
    p = p * 2.03 + vec3(7.1, 3.3, 5.9);
    amp *= 0.5;
  }
  return sum;
}

// Plus de details (planetes vues de pres)
float spaceFbm6(vec3 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 6; i++) {
    sum += amp * snoise(p);
    p = p * 2.03 + vec3(7.1, 3.3, 5.9);
    amp *= 0.5;
  }
  return sum;
}

vec3 spaceHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
`;

export const PLANET_VS = /* glsl */ `
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vObj = position;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Planete : `KIND` 0 geante gazeuse, 1 monde oceanique, 2 lune crateree, 3 monde desertique (type Mars). */
export const PLANET_FS = /* glsl */ `
uniform vec3 uColA;
uniform vec3 uColB;
uniform vec3 uColC;
uniform vec4 uAtmo;
uniform float uSeed;
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uAxis;
uniform vec4 uRing;
uniform float uCloudTurn;
uniform mat3 uRot;
varying vec3 vObj;
varying vec3 vWorld;
varying vec3 vNormal;
${SPACE_NOISE}
${SPACE_COMMON}

#if KIND >= 2
float craters(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float h = 0.0;
  for (int z = -1; z <= 1; z++)
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 r = spaceHash(i + o);
    float size = 0.16 + 0.34 * r.x * r.x;
    float d = length(f - o - r) / size;
    float bowl = (d * d - 1.0) * (1.0 - smoothstep(0.8, 1.0, d));
    float rim = exp(-pow((d - 1.0) * 4.0, 2.0)) * 0.35;
    h += (bowl + rim) * step(0.3, r.y);
  }
  return h;
}

#if KIND == 2
float moonHeight(vec3 p) {
  return craters(p * 3.2 + uSeed) * 0.55 + craters(p * 7.5 + uSeed * 2.0) * 0.3 + craters(p * 16.0 + uSeed * 3.0) * 0.12 + spaceFbm(p * 5.0 + uSeed) * 0.12;
}
#else
// Canyon (ride etroite pres de l'equateur), crateres, relief doux
float canyonAt(vec3 p) {
  float ridge = abs(snoise(vec3(p.x * 1.6, p.y * 7.0, p.z * 1.6) + uSeed * 1.3));
  return (1.0 - smoothstep(0.0, 0.07, ridge)) * exp(-pow((p.y + 0.12) / 0.16, 2.0)) * smoothstep(-0.2, 0.3, p.x);
}
float moonHeight(vec3 p) {
  return craters(p * 4.0 + uSeed) * 0.4 + craters(p * 9.0 + uSeed * 2.0) * 0.2 + spaceFbm(p * 3.0 + uSeed) * 0.2 - canyonAt(p) * 0.9;
}
#endif
#endif

void main() {
  vec3 p = normalize(vObj);
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  // Bord net et lisse : distance du rayon au centre, rampe d'un pixel a l'interieur de la silhouette
  vec3 rd = -V;
  float hh = length(cameraPosition + rd * dot(uCenter - cameraPosition, rd) - uCenter);
  float edgeAA = clamp((uRadius - hh) / max(fwidth(hh), 1e-5), 0.0, 1.0);
  vec3 albedo = uColA;
  vec3 glow = vec3(0.0);
  float spec = 0.0;
  float wrap = 0.0;
  float atmo = uAtmo.a;

#if KIND == 0
  // Geante (Jupiter, Saturne) : zones claires et ceintures de largeurs inegales, peu contrastees ; bords
  // tourmentes (festons, ondes), filaments etires en longitude, grande tache discrete, poles gris-bleu,
  // limbe assombri
  float lat = p.y;
  vec3 q = p * vec3(3.0, 14.0, 3.0) + uSeed;
  vec3 wq = vec3(snoise(q * 0.8), snoise(q * 0.8 + 4.1), snoise(q * 0.8 + 8.3));
  float turb = spaceFbm6(q + wq * 0.7);
  // Bords des bandes : ondes et festons fins, etires en longitude (pas de marbrure a grande echelle)
  float y = lat + turb * 0.007 + snoise(p * vec3(9.0, 40.0, 9.0) + uSeed + wq * 0.5) * 0.004;
  float b1 = snoise(vec2(y * 7.0, uSeed));
  float b2 = snoise(vec2(y * 17.0, uSeed + 7.0));
  float b3 = snoise(vec2(y * 43.0, uSeed + 3.0));
  float zone = smoothstep(-0.4, 0.4, b1 + 0.35 * b2);
  vec3 c = mix(uColB, uColA, zone);
  c = mix(c, uColC, smoothstep(0.1, 0.9, b2) * 0.3);
  float fil = spaceFbm(p * vec3(4.0, 90.0, 4.0) + wq * 0.8 + uSeed);
  c *= 0.95 + 0.06 * fil + 0.035 * b3 + 0.025 * turb;
  float grey = dot(c, vec3(0.3, 0.5, 0.2));
  c = mix(c, vec3(grey) * vec3(0.86, 0.9, 0.98), smoothstep(0.6, 0.93, abs(lat)) * 0.7);
  vec3 sc = normalize(vec3(0.82, -0.3, 0.47));
  float sd = length((p - sc) * vec3(1.0, 2.1, 1.0)) + turb * 0.015;
  float spot = 1.0 - smoothstep(0.055, 0.09, sd);
  float spotRim = exp(-pow((sd - 0.075) / 0.014, 2.0));
  c = mix(c, uColB * vec3(1.1, 0.8, 0.68), spot * 0.5);
  c = mix(c, uColA, spotRim * 0.3);
  albedo = c * mix(0.62, 1.0, pow(max(dot(N, V), 0.0), 0.45));
  wrap = 0.05;
#elif KIND == 1
  // Monde oceanique (vu d'orbite) : ocean profond presque noir, hauts-fonds, continents aux teintes
  // d'images satellite (forets sombres, savanes, deserts ocres des tropiques, montagnes), calottes, nuages
  // en volutes et leur ombre, reflet du soleil sur l'eau, voile bleu de l'atmosphere, villes la nuit
  vec3 wp = vec3(snoise(p * 1.4 + uSeed), snoise(p * 1.4 + uSeed + 3.7), snoise(p * 1.4 + uSeed + 7.1));
  float h = spaceFbm6(p * 1.7 + wp * 0.35 + uSeed);
  float land = smoothstep(0.025, 0.045, h);
  float shallow = smoothstep(-0.08, 0.025, h) * (1.0 - land);
  vec3 ocean = mix(uColA, uColA * vec3(1.5, 2.1, 2.2) + vec3(0.0, 0.025, 0.03), shallow * 0.7);
  float latAbs = abs(p.y);
  float tropic = exp(-pow((latAbs - 0.42) / 0.13, 2.0));
  float arid = smoothstep(-0.15, 0.45, snoise(p * 2.4 + uSeed * 2.0) * 0.7 + tropic * 0.6 - 0.15);
  vec3 forest = uColB;
  vec3 savanna = mix(uColB, uColC, 0.55) * vec3(1.0, 0.95, 0.85);
  vec3 ground = mix(forest, savanna, smoothstep(0.0, 0.5, arid));
  ground = mix(ground, uColC, smoothstep(0.5, 0.9, arid));
  ground = mix(ground, vec3(0.36, 0.33, 0.3), smoothstep(0.22, 0.4, h) * 0.6);
  ground *= 0.82 + 0.32 * (0.5 + 0.5 * spaceFbm(p * 16.0 + uSeed));
  float ice = smoothstep(0.8, 0.86, latAbs + 0.05 * snoise(p * 4.0 + uSeed));
  albedo = mix(mix(ocean, ground, land), vec3(0.82, 0.86, 0.9), ice);
  float ct = uCloudTurn;
  vec3 cp = vec3(p.x * cos(ct) - p.z * sin(ct), p.y, p.x * sin(ct) + p.z * cos(ct));
  vec3 warp = vec3(snoise(cp * 1.6 + 3.1), snoise(cp * 1.6 + 7.4), snoise(cp * 1.6 + 1.9));
  float belt = 0.18 * exp(-pow(cp.y / 0.1, 2.0)) + 0.15 * exp(-pow((abs(cp.y) - 0.7) / 0.15, 2.0)) - 0.12 * tropic;
  float cl = spaceFbm6(cp * 2.8 + warp * 0.8 + uSeed * 3.0) + belt + 0.12 * snoise(cp * vec3(18.0, 40.0, 18.0) + warp);
  float clouds = smoothstep(0.02, 0.45, cl) * 0.95;
  // Ombre des nuages : les memes nuages decales vers le soleil
  vec3 sunLocal = uSunDir * uRot;
  vec3 sp = normalize(cp + (sunLocal - p * dot(sunLocal, p)) * 0.012);
  float cls = spaceFbm(sp * 2.8 + warp * 0.8 + uSeed * 3.0) + belt;
  albedo *= 1.0 - 0.45 * smoothstep(0.02, 0.45, cls) * (1.0 - clouds);
  float water = (1.0 - land) * (1.0 - ice) * (1.0 - clouds);
  spec = (spaceSpec(N, V, 40.0) * 0.25 + spaceSpec(N, V, 400.0) * 2.5) * water;
  albedo = mix(albedo, vec3(0.9, 0.91, 0.93) * (0.88 + 0.12 * cl), clouds);
  float night = 1.0 - smoothstep(-0.12, 0.05, dot(N, uSunDir));
  float city = smoothstep(0.5, 0.85, snoise(p * 46.0 + uSeed)) * smoothstep(0.0, 0.5, snoise(p * 5.0 + uSeed * 4.0)) * (1.0 - smoothstep(0.0, 0.08, h - 0.03) * 0.5);
  glow = vec3(1.0, 0.6, 0.26) * city * land * (1.0 - ice) * (1.0 - clouds * 0.8) * night * 0.6;
  wrap = 0.02;
#elif KIND == 2
  // Crateres sur trois echelles, mers sombres ; relief par differences finies sur la sphere (la pente a
  // l'ecran ferait des blocs de 2 x 2 px), normale ramenee dans le monde par uRot
  float hgt = moonHeight(p);
  vec3 t1 = normalize(cross(p, abs(p.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(p, t1);
  float e = 0.004;
  float h1 = moonHeight(normalize(p + t1 * e));
  float h2 = moonHeight(normalize(p + t2 * e));
  N = normalize(uRot * normalize(p - (t1 * (h1 - hgt) + t2 * (h2 - hgt)) * (0.05 / e)));
  float mare = smoothstep(-0.15, 0.25, spaceFbm(p * 1.4 + uSeed * 5.0));
  albedo = mix(uColA, uColB, mare) * (0.85 + 0.3 * clamp(hgt, -0.5, 0.5)) * (0.9 + 0.2 * spaceFbm(p * 24.0 + uSeed));
#else
  // Monde desertique (type Mars) : sol rouille et ocre, grandes regions sombres, crateres, canyon,
  // calotte polaire ; relief par differences finies sur la sphere
  float hgt = moonHeight(p);
  vec3 t1 = normalize(cross(p, abs(p.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(p, t1);
  float e = 0.004;
  float h1 = moonHeight(normalize(p + t1 * e));
  float h2 = moonHeight(normalize(p + t2 * e));
  N = normalize(uRot * normalize(p - (t1 * (h1 - hgt) + t2 * (h2 - hgt)) * (0.03 / e)));
  float base = spaceFbm6(p * 2.2 + uSeed);
  float dark = smoothstep(0.02, 0.38, spaceFbm(p * 1.3 + uSeed * 3.0));
  vec3 soil = mix(uColA, uColC, smoothstep(-0.35, 0.45, base));
  soil = mix(soil, uColB, dark * 0.7);
  soil *= 0.85 + 0.25 * (0.5 + 0.5 * spaceFbm(p * 20.0 + uSeed));
  float cap = smoothstep(0.86, 0.9, p.y + 0.04 * snoise(p * 6.0 + uSeed));
  albedo = mix(soil, vec3(0.9, 0.88, 0.86), cap);
#endif

  // Ombre de l'anneau sur le globe
  float shadow = 1.0;
  if (uRing.w > 0.5) {
    float den = dot(uSunDir, uAxis);
    if (abs(den) > 1e-3) {
      float t = dot(uCenter - vWorld, uAxis) / den;
      if (t > 0.0) shadow *= 1.0 - ringDensity(length(vWorld + uSunDir * t - uCenter) / uRadius, uRing.x, uRing.y, 0.01) * uRing.z * 0.85;
    }
  }
  vec3 col = spaceShade(albedo, N, V, vWorld, wrap, shadow);
  col += uSunColor * spec * shadow;
  // Atmosphere vue au travers : voile qui s'epaissit vers le limbe, cote jour seulement (rougi au
  // terminateur)
  vec3 Ng = normalize(vNormal);
  float mu = max(dot(Ng, V), 0.0);
  float sunUp = dot(Ng, uSunDir);
  float day = smoothstep(-0.12, 0.35, sunUp);
  float path = pow(1.0 - mu, 2.5);
  vec3 haze = mix(uAtmo.rgb * vec3(1.4, 0.75, 0.5), uAtmo.rgb, smoothstep(-0.05, 0.3, sunUp));
  col = mix(col, haze * uSunColor * day, clamp(atmo * path * 0.9, 0.0, 0.85) * day);
  col += glow;
  // Pas encore sorti du lointain : rien, pas meme la profondeur (sinon un trou dans ce qui passe derriere)
  float alpha = spaceFade(vWorld) * edgeAA;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

export const SHELL_VS = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Halo d'atmosphere : faces arriere d'une coquille, distance du rayon au centre de la planete. */
export const SHELL_FS = /* glsl */ `
uniform vec3 uCenter;
uniform float uRadius;
uniform float uOuter;
uniform vec4 uAtmo;
varying vec3 vWorld;
${SPACE_COMMON}
void main() {
  vec3 rd = normalize(vWorld - cameraPosition);
  vec3 oc = uCenter - cameraPosition;
  vec3 off = cameraPosition + rd * dot(oc, rd) - uCenter;
  float h = length(off);
  float x = (h - uRadius) / (uRadius * (uOuter - 1.0));
  if (x < 0.0) discard;
  // Limbe : couche fine, cote jour seulement (le soleil la traverse), bleu vers rouge au terminateur
  float glow = exp(-x * 5.0) * (1.0 - smoothstep(0.5, 1.0, x)) * smoothstep(0.0, 0.08, x + 0.04);
  vec3 dir = off / max(h, 1e-4);
  float sd = dot(dir, uSunDir);
  float sun = smoothstep(-0.3, 0.55, sd);
  vec3 tint = mix(uAtmo.rgb * vec3(1.3, 0.7, 0.45), uAtmo.rgb, smoothstep(-0.1, 0.4, sd));
  float back = smoothstep(0.2, 0.95, dot(dir, normalize(uEndPos - uCenter)));
  vec3 col = tint * uSunColor * glow * sun * 0.9 + uEndColor * glow * back * 0.12;
  gl_FragColor = vec4(col * uAtmo.a * spaceFade(uCenter), 1.0);
  #include <colorspace_fragment>
}`;

export const RING_PLANET_VS = /* glsl */ `
varying vec3 vWorld;
varying vec2 vLocal;
void main() {
  vLocal = position.xy;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** Anneau de la geante : bandes, ombre de la planete, diffusion vers l'avant de la lumiere du bout. */
export const RING_PLANET_FS = /* glsl */ `
uniform vec3 uCenter;
uniform float uRadius;
uniform vec3 uAxis;
uniform vec4 uRing;
uniform vec3 uRingA;
uniform vec3 uRingB;
varying vec3 vWorld;
varying vec2 vLocal;
${SPACE_COMMON}
void main() {
  float r = length(vLocal);
  float x = (r - uRing.x) / (uRing.y - uRing.x);
  float fw = fwidth(x);
  float dens = ringDensity(r, uRing.x, uRing.y, fw);
  if (dens < 0.002) discard;
  // Teinte : B plus chaud et plus clair, C gris ; variations fines
  vec3 c = mix(uRingB, uRingA, smoothstep(0.15, 0.4, x) * (1.0 - 0.35 * smoothstep(0.6, 0.9, x)));
  c *= 0.9 + 0.1 * ringletSum(x * 1.3 + 0.2, fw);
  vec3 V = normalize(cameraPosition - vWorld);
  float mu0 = abs(dot(uAxis, uSunDir));
  float mu = max(abs(dot(uAxis, V)), 0.04);
  // Face eclairee vue (lumiere renvoyee), sinon lumiere diffusee au travers (parties minces plus claires)
  bool litSide = dot(uAxis, uSunDir) * dot(uAxis, V) > 0.0;
  float lit = litSide ? mu0 / (mu0 + mu) * 1.3 : mu0 / (mu0 + mu) * 1.2 * (1.0 - dens) + 0.03;
  vec3 oc = vWorld - uCenter;
  float b = dot(oc, uSunDir);
  float h = sqrt(max(dot(oc, oc) - b * b, 0.0));
  float shade = b < 0.0 ? smoothstep(uRadius * 0.985, uRadius * 1.015, h) : 1.0;
  float fwd = pow(max(dot(-V, normalize(uEndPos - vWorld)), 0.0), 8.0);
  vec3 col = c * (uSunColor * lit * mix(0.02, 1.0, shade) + uAmbient * 0.2) + uEndColor * fwd * 0.2 * dens;
  // Opacite : profondeur optique (C et A translucides, B presque opaque) allongee par l'obliquite du regard
  float tau = dens * dens * 1.4;
  float alpha = (1.0 - exp(-tau / max(mu, 0.25))) * uRing.z;
  gl_FragColor = vec4(col, alpha * spaceFade(uCenter));
  #include <colorspace_fragment>
}`;

/**
 * Asteroides instancies : sphere deformee par le bruit (bosses, facettes d'eclatement adoucies), etiree,
 * qui tourne sur elle-meme ; normales lisses calculees par differences finies sur la forme.
 */
export const ROCK_VS = /* glsl */ `
attribute vec4 iPos;
attribute vec4 iAxis;
attribute vec4 iShape;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying float vSeed;
varying float vCav;
varying float vSize;
${NOISE_GLSL}
vec3 rotateAxis(vec3 p, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}
float rockBump(vec3 d) {
  float k = iShape.w;
  float big = snoise(d * 0.9 + k * 31.0) * 0.3 + snoise(d * 1.9 + k * 13.0) * 0.1;
  // Facettes d'eclatement : creux nets de la valeur absolue du bruit
  float chip = -abs(snoise(d * 2.6 + k * 7.0)) * 0.06;
  return 1.0 + big + chip + snoise(d * 5.0 + k * 5.0) * 0.012;
}
void main() {
  vec3 d = normalize(position);
  vec3 t1 = normalize(cross(d, abs(d.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(d, t1);
  float e = 0.03;
  float r0 = rockBump(d);
  vec3 p0 = d * r0;
  vec3 da = normalize(d + t1 * e);
  vec3 db = normalize(d + t2 * e);
  vec3 n = normalize(cross(da * rockBump(da) - p0, db * rockBump(db) - p0));
  if (dot(n, d) < 0.0) n = -n;
  vLocal = p0;
  vCav = r0 - 1.0;
  vec3 p = p0 * iShape.xyz;
  n = normalize(n / iShape.xyz);
  float ang = uTime * iAxis.w + iShape.w * 6.2831853;
  p = rotateAxis(p, iAxis.xyz, ang);
  vNormal = rotateAxis(n, iAxis.xyz, ang);
  vec3 w = iPos.xyz + p * iPos.w;
  vWorld = w;
  vSeed = iShape.w;
  vSize = iPos.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

export const ROCK_FS = /* glsl */ `
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying float vSeed;
varying float vCav;
varying float vSize;
${NOISE_GLSL}
${SPACE_COMMON}
float pits(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float h = 0.0;
  for (int z = 0; z <= 1; z++)
  for (int y = 0; y <= 1; y++)
  for (int x = 0; x <= 1; x++) {
    vec3 o = vec3(float(x), float(y), float(z));
    vec3 r = fract(sin(vec3(dot(i + o, vec3(127.1, 311.7, 74.7)), dot(i + o, vec3(269.5, 183.3, 246.1)), dot(i + o, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
    float dd = length(f - o - r) / (0.25 + 0.3 * r.x);
    h += (dd * dd - 1.0) * (1.0 - smoothstep(0.7, 1.0, dd)) * step(0.45, r.y);
  }
  return h;
}
void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(cameraPosition - vWorld);
  // Grain, crateres et eclats : relief en repere de la roche (il tourne avec elle)
  float grit = snoise(vLocal * 9.0 + vSeed * 9.0) * 0.5 + snoise(vLocal * 23.0 + vSeed * 4.0) * 0.25;
  float pit = pits(vLocal * 3.0 + vSeed * 17.0);
  float h = (grit * 0.01 + pit * 0.035) * vSize;
  N = bumpNormal(N, vWorld, h);
  if (dot(N, V) < 0.0) N = normalize(N + V * (0.01 - dot(N, V)));
  // Albedo de chondrite : gris charbon a gris brun, taches plus claires, creux assombris
  vec3 albedo = mix(vec3(0.07, 0.066, 0.062), vec3(0.2, 0.175, 0.15), fract(vSeed * 7.31));
  albedo *= 0.8 + 0.35 * (0.5 + 0.5 * snoise(vLocal * 2.2 + vSeed * 3.0)) + 0.15 * grit;
  albedo *= mix(0.55, 1.0, smoothstep(-0.35, 0.1, vCav)) * mix(0.75, 1.0, smoothstep(-0.6, 0.0, pit));
  vec3 col = spaceShade(albedo, N, V, vWorld, 0.0, 1.0) + uSunColor * spaceSpec(N, V, 18.0) * 0.03;
  float alpha = spaceFade(vWorld);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

export const CRAFT_VS = /* glsl */ `
attribute float aPart;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vObj;
varying vec2 vUv;
varying float vPart;
varying float vBlink;
void main() {
  vObj = position;
  vUv = uv;
  vPart = aPart;
  vBlink = fract(dot(modelMatrix[3].xyz, vec3(0.37, 0.71, 0.13)));
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/**
 * Engins : `aPart` 0 feuille d'or froissee, 1 cellules solaires (cadre argent), 2 metal, 3 peinture
 * blanche, 4 feux clignotants (rouge a gauche, vert a droite), 5 anneau habite (hublots allumes) ; vaisseau
 * du demi-tour : 6 coque du module habite (panneaux, hublots), 7 radiateurs, 8 tuyeres vues dedans, 9
 * composite sombre, 10 feux de navigation et eclats, 11 couverture matelassee des reservoirs. Derivees
 * calculees hors des branches (elles dependent de `aPart`).
 */
export const CRAFT_FS = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vObj;
varying vec2 vUv;
varying float vPart;
varying float vBlink;
${NOISE_GLSL}
${SPACE_COMMON}
void main() {
  float part = floor(vPart + 0.5);
  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 R = reflect(-V, N);
  vec3 L2 = normalize(uEndPos - vWorld);
  // Couverture multicouche froissee : plis nets (valeur absolue du bruit) sur deux echelles
  float foil = (0.5 - abs(snoise(vObj * 26.0))) * 0.7 + (0.5 - abs(snoise(vObj * 71.0 + 3.0))) * 0.3;
  vec3 Nf = bumpNormal(N, vWorld, foil * 0.006);
  // Couverture matelassee : coutures en losange, toile bombee entre elles (moyennee quand elle devient minuscule)
  vec2 qd = vec2(vUv.x * 18.0 + vUv.y * 9.0, vUv.x * 18.0 - vUv.y * 9.0) * 0.7071;
  vec2 qf = fract(qd) - 0.5;
  vec2 qw = max(fwidth(qd), vec2(1e-4));
  float quiltFade = 1.0 - smoothstep(0.15, 0.5, max(qw.x, qw.y));
  float puff = (1.0 - 4.0 * qf.x * qf.x) * (1.0 - 4.0 * qf.y * qf.y);
  vec3 Nq = bumpNormal(N, vWorld, puff * 0.004 * quiltFade);
  vec2 cells = vUv * vec2(12.0, 4.0);
  vec2 gd = abs(fract(cells - 0.5) - 0.5) / max(fwidth(cells), vec2(1e-4));
  // Cadre des cellules : filet d'un pixel, remplace par sa part moyenne quand les cellules deviennent minuscules
  float cellBlur = smoothstep(0.08, 0.3, max(fwidth(cells).x, fwidth(cells).y));
  float line = mix(1.0 - clamp(min(gd.x, gd.y) - 0.5, 0.0, 1.0), 0.12, cellBlur);
  float slots = vUv.x * 96.0;
  float slotBlur = smoothstep(0.35, 0.9, fwidth(slots));
  vec3 col;
  if (part < 0.5) {
    vec3 F0 = vec3(1.0, 0.74, 0.32);
    vec3 Rf = reflect(-V, Nf);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(Nf, V), 0.0), 5.0);
    col = F * (skyReflect(Rf) * 0.5 + uSunColor * spaceSpec(Nf, V, 90.0) * 8.0 + uSunColor * spaceSpec(Nf, V, 12.0) * 0.25 + uEndColor * pow(max(dot(Rf, L2), 0.0), 30.0) * 1.2);
    col += F0 * spaceShade(vec3(0.05), Nf, V, vWorld, 0.0, 1.0);
  } else if (part < 1.5) {
    float tone = 0.5 + 0.5 * snoise(vec3(floor(cells), 3.0) * 0.7);
    // Cellules bleu nuit presque noires, fils collecteurs fins, reflet net du soleil (verre de protection)
    vec3 cell = mix(vec3(0.006, 0.01, 0.03), vec3(0.016, 0.026, 0.07), tone);
    vec2 sub = cells * vec2(1.0, 6.0);
    float bus = 1.0 - clamp(abs(fract(sub.y) - 0.5) / max(fwidth(sub.y), 1e-4) - 0.5, 0.0, 1.0);
    cell = mix(cell, vec3(0.12), mix(bus * 0.25, 0.03, smoothstep(0.2, 0.6, fwidth(sub.y))));
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    vec3 refl = skyReflect(R) * fres * 2.0 + uSunColor * spaceSpec(N, V, 400.0) * 12.0 + uSunColor * spaceSpec(N, V, 40.0) * 0.1 + uEndColor * pow(max(dot(R, L2), 0.0), 80.0) * 2.0;
    col = cell * (uSunColor * max(dot(N, uSunDir), 0.0) * 0.6 + uAmbient) + refl;
    vec3 frame = spaceShade(vec3(0.5), N, V, vWorld, 0.0, 1.0) + uSunColor * spaceSpec(N, V, 50.0) * 0.6;
    col = mix(col, frame, line * 0.7);
  } else if (part < 2.5) {
    // Aluminium brosse : reflet etire, peu de diffus
    float brush = snoise(vObj * vec3(4.0, 160.0, 4.0)) * 0.5 + 0.5;
    col = spaceShade(vec3(0.16 + 0.04 * brush), N, V, vWorld, 0.0, 1.0) + vec3(0.9, 0.91, 0.93) * (skyReflect(R) * 0.6 + uSunColor * (spaceSpec(N, V, 70.0) * 2.0 + spaceSpec(N, V, 12.0) * 0.12) * (0.8 + 0.4 * brush));
  } else if (part < 3.5) {
    // Peinture blanche thermique : mate, legerement salie
    float grime = 0.92 + 0.08 * snoise(vObj * 9.0);
    col = spaceShade(vec3(0.7, 0.7, 0.68) * grime, N, V, vWorld, 0.0, 1.0) + uSunColor * spaceSpec(N, V, 24.0) * 0.06;
  } else if (part < 4.5) {
    float side = vObj.x < 0.0 ? 0.0 : 0.5;
    float blink = step(0.9, fract(uTime * 0.75 + vBlink + side));
    vec3 lamp = vObj.x < 0.0 ? vec3(1.0, 0.12, 0.08) : vec3(0.15, 1.0, 0.35);
    col = lamp * (0.25 + 9.0 * blink);
  } else if (part < 5.5) {
    // Anneau habite : toile beta blanc casse en panneaux (joints sombres, teinte de chaque panneau, coulures),
    // assombrie pres des joints
    vec2 pan = vec2(vUv.x * 60.0, vUv.y * 6.0);
    vec2 pf = abs(fract(pan) - 0.5);
    vec2 pw = max(fwidth(pan), vec2(1e-4));
    float seam = 1.0 - clamp(min((0.5 - pf.x) / pw.x, (0.5 - pf.y) / pw.y) - 0.6, 0.0, 1.0);
    float seamFade = 1.0 - smoothstep(0.15, 0.5, max(pw.x, pw.y));
    float ptone = 0.93 + 0.07 * fract(sin(dot(floor(pan), vec2(12.9898, 78.233))) * 43758.5453);
    float edgeAo = 1.0 - 0.12 * pow(max(pf.x, pf.y) * 2.0, 6.0) * seamFade;
    float streak = 0.96 + 0.04 * snoise(vec3(vUv.x * 300.0, vUv.y * 8.0, 1.0));
    vec3 cloth = vec3(0.72, 0.71, 0.68) * ptone * edgeAo * streak;
    cloth *= 1.0 - 0.6 * seam * seamFade;
    col = spaceShade(cloth, N, V, vWorld, 0.0, 1.0) + uSunColor * spaceSpec(N, V, 20.0) * 0.05;
    float around = min(vUv.y, 1.0 - vUv.y);
    float strip = 1.0 - smoothstep(0.035, 0.06, around);
    float slot = fract(slots);
    float lit = step(0.3, fract(sin(floor(slots) * 12.9898) * 43758.5453));
    float win = mix(step(0.25, slot) * step(slot, 0.75) * lit, 0.35, slotBlur) * strip;
    col = mix(col, vec3(1.0, 0.72, 0.38) * 2.2, win);
  } else if (part < 6.5) {
    // Coque du module habite : panneaux blancs (joints, teinte de chaque panneau, salissures), deux couronnes
    // de hublots, un sur deux allume ; moyennes quand ils deviennent minuscules
    vec2 pan = vec2(vUv.x * 24.0, vUv.y * 5.0);
    vec2 pf = abs(fract(pan) - 0.5);
    vec2 pw = max(fwidth(pan), vec2(1e-4));
    float seam = 1.0 - clamp(min((0.5 - pf.x) / pw.x, (0.5 - pf.y) / pw.y) - 0.6, 0.0, 1.0);
    float seamFade = 1.0 - smoothstep(0.15, 0.5, max(pw.x, pw.y));
    float ptone = 0.9 + 0.1 * fract(sin(dot(floor(pan), vec2(12.9898, 78.233))) * 43758.5453);
    float grime = 0.9 + 0.1 * snoise(vObj * vec3(3.0, 14.0, 14.0));
    vec3 paint = vec3(0.74, 0.74, 0.72) * ptone * grime * (1.0 - 0.55 * seam * seamFade);
    col = spaceShade(paint, N, V, vWorld, 0.0, 1.0) + uSunColor * spaceSpec(N, V, 40.0) * 0.1 + skyReflect(R) * 0.04;
    float wx = vUv.x * 40.0;
    float row = min(abs(vUv.y - 0.32), abs(vUv.y - 0.68));
    float wRow = 1.0 - smoothstep(0.03, 0.05, row);
    float wBlur = smoothstep(0.35, 0.9, fwidth(wx));
    float lit = step(0.45, fract(sin(floor(wx) * 7.137 + step(0.5, vUv.y) * 3.1) * 43758.5453));
    float win = mix(step(abs(fract(wx) - 0.5), 0.22), 0.44, wBlur) * wRow;
    col = mix(col, mix(vec3(0.015, 0.02, 0.03), vec3(1.0, 0.78, 0.5) * 2.4, lit), win);
  } else if (part < 7.5) {
    // Radiateurs : panneaux gris ardoise a caloducs fins (le long du panneau), revetement satine, cadre clair
    float ribs = vUv.x * 24.0;
    float rw = max(fwidth(ribs), 1e-4);
    float rib = mix(1.0 - clamp(abs(fract(ribs) - 0.5) / rw - 0.8, 0.0, 1.0), 0.18, smoothstep(0.25, 0.7, rw));
    float mott = 0.9 + 0.1 * snoise(vObj * 7.0);
    vec3 base = mix(vec3(0.05, 0.055, 0.06), vec3(0.13, 0.135, 0.14), rib) * mott;
    vec2 edge = min(vUv, 1.0 - vUv) / max(fwidth(vUv), vec2(1e-4));
    base = mix(base, vec3(0.35), (1.0 - clamp(min(edge.x, edge.y) - 1.0, 0.0, 1.0)) * 0.6);
    float fres = 0.05 + 0.95 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    col = spaceShade(base, N, V, vWorld, 0.0, 1.0) + skyReflect(R) * fres * 0.6 + uSunColor * (spaceSpec(N, V, 90.0) * 1.6 + spaceSpec(N, V, 14.0) * 0.06) + uEndColor * pow(max(dot(R, L2), 0.0), 40.0) * 0.5;
  } else if (part < 8.5) {
    // Tuyere vue dedans : paroi chauffee, plus vive vers le col (au fond), scintille un peu
    float deep = smoothstep(-3.2, -2.88, vObj.x);
    float flick = 0.94 + 0.06 * sin(uTime * 37.0 + vObj.y * 40.0);
    col = mix(vec3(0.25, 0.32, 0.9), vec3(0.85, 0.92, 1.0), deep) * (1.5 + 5.0 * deep) * flick;
  } else if (part < 9.5) {
    // Composite sombre (reacteur) : presque noir, reflet large et terne
    float fres = 0.04 + 0.96 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
    col = spaceShade(vec3(0.035), N, V, vWorld, 0.0, 1.0) + skyReflect(R) * fres * 0.5 + uSunColor * spaceSpec(N, V, 30.0) * 0.25;
  } else if (part < 10.5) {
    // Feux de navigation (rouge d'un cote, vert de l'autre, lents) ; eclats blancs doubles au bout des radiateurs
    float strobe = step(1.0, abs(vObj.y));
    float flash = step(0.95, fract(uTime * 0.6 + vBlink)) + step(0.95, fract(uTime * 0.6 + vBlink + 0.08));
    vec3 nav = vObj.z < 0.0 ? vec3(1.0, 0.1, 0.06) : vec3(0.12, 1.0, 0.3);
    float slow = 0.6 + 0.4 * step(0.5, fract(uTime * 0.25 + vBlink));
    col = mix(nav * 3.0 * slow, vec3(1.0, 0.98, 0.95) * (0.3 + 14.0 * flash), strobe);
  } else {
    // Couverture des reservoirs : toile beta blanc casse matelassee, coutures sombres, legerement jaunie
    float stitch = 1.0 - clamp(min((0.5 - abs(qf.x)) / qw.x, (0.5 - abs(qf.y)) / qw.y) - 0.5, 0.0, 1.0);
    float tone = 0.93 + 0.07 * snoise(vObj * 6.0);
    vec3 cloth = vec3(0.7, 0.69, 0.64) * tone * (1.0 - 0.45 * stitch * quiltFade) * mix(1.0, 0.9 + 0.1 * puff, quiltFade);
    col = spaceShade(cloth, Nq, V, vWorld, 0.0, 1.0) + uSunColor * spaceSpec(Nq, V, 16.0) * 0.05;
  }
  float alpha = spaceFade(vWorld);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

/** Panache des tuyeres du vaisseau : cones ouverts derriere elles (x local de -3,22 vers l'arriere). */
export const PLUME_VS = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying float vAlong;
void main() {
  vAlong = clamp((-3.22 - position.x) / 2.8, 0.0, 1.0);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/**
 * Jet de plasma tenu : coeur bleu blanc a la sortie, qui s'evase et s'eteint en bleu violet ; plus dense ou
 * le regard le traverse (face au regard), additif.
 */
export const PLUME_FS = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormal;
varying float vAlong;
${SPACE_COMMON}
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float facing = abs(dot(normalize(vNormal), V));
  float core = pow(facing, 4.0);
  float fall = exp(-vAlong * 4.5) * smoothstep(0.0, 0.04, vAlong);
  float flick = 0.92 + 0.08 * sin(uTime * 23.0 + vAlong * 9.0);
  vec3 col = mix(vec3(0.62, 0.74, 1.0) * 1.1, vec3(0.28, 0.3, 1.0) * 0.25, smoothstep(0.0, 0.35, vAlong));
  gl_FragColor = vec4(col * core * fall * flick * spaceFade(vWorld), 1.0);
  #include <colorspace_fragment>
}`;

/** Comete : ruban construit a l'ecran de la tete au bout de la queue (largeur en monde, perspective). */
export const COMET_VS = /* glsl */ `
attribute vec2 aQuad;
uniform vec3 uHead;
uniform vec3 uTail;
uniform vec2 uResolution;
uniform float uComa;
uniform float uWidth;
varying float vAlong;
varying float vAcross;
varying float vComa;
varying float vLength;
varying float vWidthPx;
void main() {
  vec4 ch = projectionMatrix * viewMatrix * vec4(uHead, 1.0);
  vec4 ct = projectionMatrix * viewMatrix * vec4(uHead + uTail, 1.0);
  vAlong = 0.0;
  vAcross = 0.0;
  vComa = 1.0;
  vLength = 1.0;
  vWidthPx = 1.0;
  if (ch.w < 0.5 || ct.w < 0.5) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 half_ = uResolution * 0.5;
  vec2 sh = ch.xy / ch.w * half_;
  vec2 st = ct.xy / ct.w * half_;
  vec2 span = st - sh;
  float len = max(length(span), 1e-3);
  vec2 dir = span / len;
  vec2 nrm = vec2(-dir.y, dir.x);
  float focal = projectionMatrix[1][1] * half_.y;
  float coma = max(uComa * focal / ch.w, 1.5);
  float tail = max(uWidth * focal / ct.w, coma);
  float x = aQuad.x;
  float along = x < 0.0 ? x * coma * 2.5 : x * len;
  float w = x < 0.0 ? coma * 2.5 : mix(coma * 2.5, tail, x);
  vec2 p = sh + dir * along + nrm * aQuad.y * w;
  float z = mix(ch.z / ch.w, ct.z / ct.w, max(x, 0.0));
  gl_Position = vec4(p / half_, z, 1.0);
  vAlong = along;
  vAcross = aQuad.y * w;
  vComa = coma;
  vLength = len;
  vWidthPx = w;
}`;

export const COMET_FS = /* glsl */ `
uniform float uCycle;
varying float vAlong;
varying float vAcross;
varying float vComa;
varying float vLength;
varying float vWidthPx;
${NOISE_GLSL}
${SPACE_COMMON}
void main() {
  float r = length(vec2(vAlong, vAcross)) / vComa;
  float coma = exp(-r * r * 1.6) * 2.4 + exp(-r * 1.2) * 0.3;
  float t = clamp(vAlong / max(vLength, 1.0), 0.0, 1.0);
  float across = vAcross / max(vWidthPx, 1e-3);
  float streaks = 0.65 + 0.35 * snoise(vec2(t * 9.0 - uTime * 0.6, across * 2.0));
  float tail = step(0.0, vAlong) * exp(-t * 2.6) * exp(-across * across * (2.5 + 6.0 * (1.0 - t))) * streaks;
  vec3 col = vec3(0.85, 0.95, 1.0) * coma + mix(vec3(0.55, 0.75, 1.0), vec3(0.3, 0.45, 1.0), t) * tail * 0.9;
  gl_FragColor = vec4(col * uReveal * uCycle, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Trou noir du decor du demi-tour (2026-12-25, demande : "des planetes ou un trou noir, mais realiste") :
 * rayons lances depuis la camera et courbes par la gravite (orbite de photon de Schwarzschild exacte dans
 * cette parametrisation : acceleration -3/2 h^2 x / r^5, rayon de Schwarzschild = 1), pas proportionnels a
 * la distance ; disque d'accretion mince croise par le rayon (image directe, image du dessous et du dessus
 * courbees autour de l'ombre, anneaux de photons) : profil de temperature de Novikov-Thorne, volutes qui
 * tournent a la vitesse de Kepler, decalage Doppler (le cote qui vient vers nous plus vif et plus bleu) et
 * decalage gravitationnel ; ombre (parametre d'impact critique 3 sqrt(3) / 2), bord anticrenele. Le fond
 * n'est pas devie (le ciel du tunnel passe au travers). Quad face a la camera, premultiplie, HDR.
 */
export const BLACKHOLE_VS = /* glsl */ `
uniform vec3 uCenter;
uniform float uQuad;
varying vec3 vView;
void main() {
  vec4 c = viewMatrix * vec4(uCenter, 1.0);
  c.xy += position.xy * uQuad;
  vView = c.xyz;
  gl_Position = projectionMatrix * c;
}`;

export const BLACKHOLE_FS = /* glsl */ `
uniform vec3 uCenter;
uniform float uRs;
uniform vec3 uDiskN;
uniform vec3 uDiskU;
uniform float uShow;
uniform float uReveal;
uniform float uTime;
uniform float uSteps;
uniform vec3 uTint;
uniform float uRose;
uniform float uGain;
varying vec3 vView;
${SPACE_NOISE}

const float BOUND = 15.0;
const float RIN = 3.0;
const float ROUT = 10.5;
const float BCRIT = 2.598;

// Rampe du corps noir (temperature relative) : rouge sombre, orange, blanc chaud, blanc bleute
vec3 blackbody(float T) {
  vec3 c = mix(vec3(0.9, 0.16, 0.02), vec3(1.0, 0.5, 0.14), smoothstep(0.05, 0.4, T));
  c = mix(c, vec3(1.0, 0.86, 0.66), smoothstep(0.35, 0.8, T));
  c = mix(c, vec3(0.86, 0.9, 1.0), smoothstep(0.85, 1.4, T));
  return c;
}

void main() {
  // Dessine a chaque image (premier vrai dessin pendant le pivot : une image sautait sur telephone) ; rien a
  // calculer tant qu'il n'a pas paru
  if (uShow * uReveal < 0.002) discard;
  vec3 rd = normalize(transpose(mat3(viewMatrix)) * vView);
  vec3 ro = (cameraPosition - uCenter) / uRs;
  float b = dot(ro, rd);
  float disc = b * b - (dot(ro, ro) - BOUND * BOUND);
  // Parametre d'impact (conserve) : ombre anticrenelee
  float imp = length(cross(ro, rd));
  float aaI = max(fwidth(imp), 1e-4);
  if (disc <= 0.0) discard;
  vec3 x = ro + rd * max(-b - sqrt(disc), 0.0);
  vec3 v = rd;
  vec3 hv = cross(x, v);
  float h2 = dot(hv, hv);
  vec3 e1 = uDiskU;
  vec3 e2 = cross(uDiskN, uDiskU);
  vec3 acc = vec3(0.0);
  float trans = 1.0;
  float rmin = 1e3;
  float prevSide = dot(x, uDiskN);
  for (int i = 0; i < 170; i++) {
    if (float(i) >= uSteps) break;
    float r = length(x);
    rmin = min(rmin, r);
    if (r < 1.0) break;
    if (r > BOUND + 0.01 && dot(x, v) > 0.0) break;
    float dt = clamp(0.1 * r, 0.02, 0.9);
    vec3 a = -1.5 * h2 * x / pow(r, 5.0);
    vec3 xn = x + v * dt + 0.5 * a * dt * dt;
    float rn = length(xn);
    vec3 an = -1.5 * h2 * xn / pow(rn, 5.0);
    v += 0.5 * (a + an) * dt;
    float side = dot(xn, uDiskN);
    if (side * prevSide < 0.0) {
      vec3 hit = mix(x, xn, prevSide / (prevSide - side));
      vec3 pd = hit - uDiskN * dot(hit, uDiskN);
      float rr = length(pd);
      if (rr > RIN * 0.92 && rr < ROUT) {
        // Rotation de Kepler : les volutes tournent plus vite pres du bord interieur
        float phi = atan(dot(pd, e2), dot(pd, e1)) - uTime * 0.9 * pow(rr / RIN, -1.5);
        float lr = log(rr);
        // Volutes etirees le long de l'orbite (peu de stries radiales : pas un disque vinyle)
        vec3 qa = vec3(cos(phi) * 1.3, sin(phi) * 1.3, lr * 6.5);
        float n = 0.6 * snoise(qa) + 0.28 * snoise(qa * vec3(2.0, 2.0, 2.3) + 4.0) + 0.12 * snoise(vec3(cos(phi) * 4.0, sin(phi) * 4.0, lr * 16.0));
        float dens = smoothstep(RIN * 0.92, RIN * 1.15, rr) * (1.0 - smoothstep(ROUT * 0.5, ROUT, rr)) * clamp(0.7 + 0.4 * n, 0.0, 1.0);
        // Temperature (Novikov-Thorne simplifie), Doppler et decalage gravitationnel
        float T = 2.6 * pow(RIN / rr, 0.75) * pow(max(1.0 - sqrt(RIN * 0.92 / rr), 0.0), 0.25);
        float beta = min(sqrt(0.5 / rr), 0.62);
        vec3 flow = normalize(cross(uDiskN, pd));
        float cosT = dot(flow, -normalize(v));
        float gamma = inversesqrt(1.0 - beta * beta);
        float shift = sqrt(max(1.0 - 1.0 / rr, 0.0)) / (gamma * (1.0 - beta * cosT));
        vec3 em = blackbody(T * shift) * pow(shift, 3.5) * T * T * (0.75 + 0.5 * n);
        float op = clamp(dens * 1.15, 0.0, 0.96);
        acc += trans * em * op;
        trans *= 1.0 - op;
      }
    }
    prevSide = side;
    x = xn;
    if (trans < 0.01) break;
  }
  // Lueur autour de l'orbite des photons (lumiere du disque diffusee) et anneau de photons : filet fin et
  // lumineux juste au bord de l'ombre (lumiere qui a tourne autour du trou)
  vec3 halo = blackbody(0.9) * 0.05 * exp(-max(rmin - 1.5, 0.0) * 1.1) * (1.0 - smoothstep(9.0, BOUND, imp));
  float shadow = 1.0 - smoothstep(BCRIT - aaI, BCRIT + aaI, imp);
  float ring = exp(-max(imp - BCRIT, 0.0) / max(0.05, aaI)) * (1.0 - shadow);
  float alpha = max(1.0 - trans, max(shadow, ring * 0.9));
  vec3 col = acc * uGain + (halo + blackbody(1.05) * 0.9 * ring) * trans * (1.0 - shadow);
  // Dans le ballon : le jour qui passe le latex teinte la lumiere
  col = mix(col, col * uTint, uRose * 0.3);
  float k = uShow * uReveal;
  gl_FragColor = vec4(col * k, alpha * k);
  #include <colorspace_fragment>
}`;
