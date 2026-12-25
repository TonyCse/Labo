import { NOISE_GLSL } from '@/components/background/shaders/noise';

// Objets de l'espace du tunnel de la fin (`space.ts`) : planetes (geante gazeuse et son anneau, monde
// oceanique et ses nuages, lune crateree, monde de lave), halos d'atmosphere, asteroides, engins (satellites,
// sonde, station en anneau), comete. Lumiere commune : soleil derriere la camera (cle), ciel bleu
// (ambiance), lumiere du bout du tunnel teintee par la formule (contre-jour). Rendus dans la cible lineaire
// HDR du tunnel : les parties vives (laves, feux, reflets) passent le seuil du bloom. ASCII uniquement.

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

// Diffus (avec enveloppe pour les atmospheres), ciel, contre-jour colore de la lumiere du bout
vec3 spaceShade(vec3 albedo, vec3 N, vec3 V, vec3 P, float wrap, float shadow) {
  float ndl = dot(N, uSunDir);
  float diff = max((ndl + wrap) / (1.0 + wrap), 0.0) * shadow;
  vec3 L2 = normalize(uEndPos - P);
  float back = max(dot(N, L2), 0.0);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 2.0);
  float sky = 0.6 + 0.4 * N.y;
  return albedo * (uSunColor * diff + uAmbient * sky + uEndColor * back * 0.3) + uEndColor * back * rim * 0.55;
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

// Anneau de la geante : bandes, grande division, bord interieur pale (r en rayons de la planete)
float ringDensity(float r, float inner, float outer) {
  float x = (r - inner) / (outer - inner);
  if (x < 0.0 || x > 1.0) return 0.0;
  float edge = smoothstep(0.0, 0.02, x) * (1.0 - smoothstep(0.97, 1.0, x));
  float bands = 0.55 + 0.25 * sin(x * 63.0 + sin(x * 17.0) * 2.0) + 0.2 * sin(x * 151.0 + 1.3);
  float gap = 1.0 - (1.0 - smoothstep(0.012, 0.03, abs(x - 0.64))) * 0.94;
  float gap2 = 1.0 - (1.0 - smoothstep(0.004, 0.01, abs(x - 0.87))) * 0.7;
  float faint = mix(0.22, 1.0, smoothstep(0.0, 0.25, x));
  return clamp(bands, 0.0, 1.0) * gap * gap2 * faint * edge;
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

/** Planete : `KIND` 0 geante gazeuse, 1 monde oceanique, 2 lune crateree, 3 monde de lave. */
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

#if KIND == 2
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

float moonHeight(vec3 p) {
  return craters(p * 3.2 + uSeed) * 0.55 + craters(p * 7.5 + uSeed * 2.0) * 0.3 + spaceFbm(p * 5.0 + uSeed) * 0.12;
}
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
  // Zones claires et ceintures sombres de largeurs inegales (bruit de la latitude), tourbillons (domaine
  // deforme), filets fins, poles gris-bleu, grande tache ovale cernee, bord assombri
  float lat = p.y;
  vec3 q = p * vec3(1.8, 5.0, 1.8) + uSeed;
  vec3 wq = vec3(snoise(q * 1.3), snoise(q * 1.3 + 4.1), snoise(q * 1.3 + 8.3));
  float turb = spaceFbm(q + wq * 0.6);
  float y = lat + turb * 0.035 + snoise(p * vec3(6.0, 30.0, 6.0) + uSeed) * 0.006;
  float b1 = snoise(vec2(y * 9.0, uSeed));
  float b2 = snoise(vec2(y * 23.0, uSeed + 7.0));
  float zone = smoothstep(-0.5, 0.2, b1);
  vec3 c = mix(uColB, uColA, zone);
  c = mix(c, uColC, smoothstep(0.2, 0.8, b2) * 0.4 * zone);
  c *= 0.92 + 0.16 * b2;
  c *= 0.94 + 0.06 * snoise(vec2(y * 140.0, uSeed + 3.0));
  c = mix(c, c * vec3(0.72, 0.76, 0.86), smoothstep(0.55, 0.95, abs(lat)));
  vec3 sc = normalize(vec3(0.82, -0.3, 0.47));
  float sd = length((p - sc) * vec3(1.0, 2.3, 1.0)) + turb * 0.02;
  float spot = 1.0 - smoothstep(0.08, 0.14, sd);
  float spotRim = exp(-pow((sd - 0.115) / 0.022, 2.0));
  c = mix(c, uColB * vec3(1.15, 0.7, 0.55), spot * 0.85);
  c = mix(c, uColC, spotRim * 0.6);
  albedo = c * mix(0.6, 1.0, pow(max(dot(N, V), 0.0), 0.4));
  wrap = 0.12;
#elif KIND == 1
  // Oceans, cotes claires, continents, calottes, nuages en volutes, reflet du soleil, villes la nuit
  float h = spaceFbm(p * 1.9 + uSeed);
  float land = smoothstep(0.03, 0.08, h);
  float coast = smoothstep(-0.14, 0.05, h);
  vec3 ocean = mix(uColA, uColA * 1.9 + vec3(0.0, 0.04, 0.05), coast * (1.0 - land));
  float dry = smoothstep(-0.1, 0.35, snoise(p * 3.1 + uSeed * 2.0));
  vec3 ground = mix(uColB, uColC, dry) * (0.8 + 0.3 * snoise(p * 9.0 + uSeed));
  float ice = smoothstep(0.76, 0.84, abs(p.y) + 0.06 * snoise(p * 4.0 + uSeed));
  albedo = mix(mix(ocean, ground, land), vec3(0.85, 0.9, 0.95), ice);
  float ct = uCloudTurn;
  vec3 cp = vec3(p.x * cos(ct) - p.z * sin(ct), p.y, p.x * sin(ct) + p.z * cos(ct));
  vec3 warp = vec3(snoise(cp * 1.6 + 3.1), snoise(cp * 1.6 + 7.4), snoise(cp * 1.6 + 1.9));
  float cl = spaceFbm(cp * 3.0 + warp * 0.55 + uSeed * 3.0) + 0.18 * snoise(cp * 14.0 + warp);
  float clouds = smoothstep(0.08, 0.5, cl) * 0.88;
  spec = spaceSpec(N, V, 70.0) * 0.9 * (1.0 - land) * (1.0 - ice) * (1.0 - clouds);
  albedo = mix(albedo, vec3(0.92, 0.94, 0.97), clouds);
  float night = 1.0 - smoothstep(-0.15, 0.08, dot(N, uSunDir));
  float city = smoothstep(0.55, 0.8, snoise(p * 38.0 + uSeed)) * smoothstep(0.1, 0.4, snoise(p * 6.0 + uSeed * 4.0));
  glow = vec3(1.0, 0.62, 0.28) * city * land * (1.0 - ice) * (1.0 - clouds) * night * 0.9;
  wrap = 0.08;
#elif KIND == 2
  // Crateres sur deux echelles, mers sombres ; relief par differences finies sur la sphere (la pente a
  // l'ecran ferait des blocs de 2 x 2 px), normale ramenee dans le monde par uRot
  float hgt = moonHeight(p);
  vec3 t1 = normalize(cross(p, abs(p.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(p, t1);
  float e = 0.004;
  float h1 = moonHeight(normalize(p + t1 * e));
  float h2 = moonHeight(normalize(p + t2 * e));
  N = normalize(uRot * normalize(p - (t1 * (h1 - hgt) + t2 * (h2 - hgt)) * (0.05 / e)));
  float mare = smoothstep(-0.15, 0.25, spaceFbm(p * 1.4 + uSeed * 5.0));
  albedo = mix(uColA, uColB, mare) * (0.85 + 0.3 * clamp(hgt, -0.5, 0.5));
#else
  // Croute sombre fendue de lave : fissures incandescentes, mares, coeurs blancs
  vec3 w = vec3(snoise(p * 2.0 + uSeed), snoise(p * 2.0 + uSeed + 5.2), snoise(p * 2.0 + uSeed + 9.7));
  float cr = 1.0 - abs(snoise(p * 3.4 + w * 0.35));
  float cr2 = 1.0 - abs(snoise(p * 8.5 + w * 0.6 + 3.0));
  float cracks = smoothstep(0.86, 0.97, cr) + smoothstep(0.9, 0.985, cr2) * 0.6;
  float pools = smoothstep(0.35, 0.7, spaceFbm(p * 1.6 + uSeed * 2.0));
  float crust = spaceFbm(p * 6.0 + uSeed);
  N = bumpNormal(N, vWorld, (crust * 0.01 - cracks * 0.02) * uRadius);
  albedo = mix(uColA, uColB, 0.5 + 0.5 * crust) * (1.0 - 0.6 * pools);
  float pulse = 0.85 + 0.15 * sin(uTime * 1.3 + cr * 6.0);
  glow = uColC * (cracks * 2.6 + pools * 0.55) * pulse + uColC * vec3(1.0, 0.85, 0.7) * smoothstep(0.965, 1.0, cr) * 2.0;
#endif

  // Ombre de l'anneau sur le globe
  float shadow = 1.0;
  if (uRing.w > 0.5) {
    float den = dot(uSunDir, uAxis);
    if (abs(den) > 1e-3) {
      float t = dot(uCenter - vWorld, uAxis) / den;
      if (t > 0.0) shadow *= 1.0 - ringDensity(length(vWorld + uSunDir * t - uCenter) / uRadius, uRing.x, uRing.y) * uRing.z * 0.8;
    }
  }
  vec3 col = spaceShade(albedo, N, V, vWorld, wrap, shadow);
  col += uSunColor * spec * shadow;
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float day = smoothstep(-0.25, 0.5, dot(N, uSunDir));
  col += uAtmo.rgb * atmo * fres * (0.15 + 0.85 * day);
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
  float glow = exp(-x * 6.0) * (1.0 - smoothstep(0.6, 1.0, x));
  vec3 dir = off / max(h, 1e-4);
  float sun = smoothstep(-0.4, 0.7, dot(dir, uSunDir));
  float back = smoothstep(-0.1, 0.9, dot(dir, normalize(uEndPos - uCenter)));
  vec3 col = uAtmo.rgb * glow * (0.1 + 0.9 * sun) + uEndColor * glow * back * 0.4;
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
  float dens = ringDensity(r, uRing.x, uRing.y);
  if (dens < 0.002) discard;
  float x = (r - uRing.x) / (uRing.y - uRing.x);
  vec3 c = mix(uRingA, uRingB, 0.5 + 0.5 * sin(x * 37.0 + 0.6) * sin(x * 11.0));
  float lit = 0.3 + 0.7 * abs(dot(uAxis, uSunDir));
  vec3 oc = vWorld - uCenter;
  float b = dot(oc, uSunDir);
  float h = sqrt(max(dot(oc, oc) - b * b, 0.0));
  float shade = b < 0.0 ? smoothstep(uRadius * 0.96, uRadius * 1.04, h) : 1.0;
  vec3 V = normalize(cameraPosition - vWorld);
  float fwd = pow(max(dot(-V, normalize(uEndPos - vWorld)), 0.0), 6.0);
  vec3 col = c * (uSunColor * lit * mix(0.06, 1.0, shade) + uAmbient * 0.5) + uEndColor * fwd * 0.5 * dens;
  gl_FragColor = vec4(col, dens * uRing.z * spaceFade(uCenter));
  #include <colorspace_fragment>
}`;

/** Asteroides instancies : icosaedre bossele par le bruit, etire, qui tourne sur lui-meme ; facettes. */
export const ROCK_VS = /* glsl */ `
attribute vec4 iPos;
attribute vec4 iAxis;
attribute vec4 iShape;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vLocal;
varying float vSeed;
${NOISE_GLSL}
vec3 rotateAxis(vec3 p, vec3 axis, float a) {
  float c = cos(a);
  float s = sin(a);
  return p * c + cross(axis, p) * s + axis * dot(axis, p) * (1.0 - c);
}
void main() {
  vec3 p = position;
  p *= 1.0 + snoise(p * 1.2 + iShape.w * 31.0) * 0.3 + snoise(p * 2.7 + iShape.w * 13.0) * 0.12;
  vLocal = p;
  p *= iShape.xyz;
  p = rotateAxis(p, iAxis.xyz, uTime * iAxis.w + iShape.w * 6.2831853);
  vec3 w = iPos.xyz + p * iPos.w;
  vWorld = w;
  vSeed = iShape.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

export const ROCK_FS = /* glsl */ `
varying vec3 vWorld;
varying vec3 vLocal;
varying float vSeed;
${NOISE_GLSL}
${SPACE_COMMON}
void main() {
  vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 V = normalize(cameraPosition - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  vec3 albedo = mix(vec3(0.12, 0.11, 0.1), vec3(0.3, 0.26, 0.22), fract(vSeed * 7.31));
  albedo *= 0.75 + 0.5 * (0.5 + 0.5 * snoise(vLocal * 3.5 + vSeed * 9.0));
  vec3 col = spaceShade(albedo, N, V, vWorld, 0.0, 1.0) + uSunColor * spaceSpec(N, V, 24.0) * 0.08;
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
 * blanche, 4 feux clignotants (rouge a gauche, vert a droite), 5 anneau habite (hublots allumes).
 * Derivees calculees hors des branches (elles dependent de `aPart`).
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
  float foil = snoise(vObj * 42.0) * 0.6 + snoise(vObj * 95.0) * 0.4;
  vec3 Nf = bumpNormal(N, vWorld, foil * 0.004);
  vec2 cells = vUv * vec2(12.0, 4.0);
  vec2 gd = abs(fract(cells - 0.5) - 0.5) / max(fwidth(cells), vec2(1e-4));
  float line = 1.0 - clamp(min(gd.x, gd.y) - 0.5, 0.0, 1.0);
  float slots = vUv.x * 96.0;
  float slotBlur = smoothstep(0.35, 0.9, fwidth(slots));
  vec3 col;
  if (part < 0.5) {
    vec3 F0 = vec3(1.0, 0.74, 0.32);
    vec3 Rf = reflect(-V, Nf);
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(Nf, V), 0.0), 5.0);
    col = F * (skyReflect(Rf) * 1.4 + uSunColor * spaceSpec(Nf, V, 40.0) * 3.0 + uEndColor * pow(max(dot(Rf, L2), 0.0), 20.0) * 2.0);
    col += F0 * spaceShade(vec3(0.1), Nf, V, vWorld, 0.0, 1.0);
  } else if (part < 1.5) {
    float tone = 0.5 + 0.5 * snoise(vec3(floor(cells), 3.0) * 0.7);
    vec3 cell = mix(vec3(0.012, 0.025, 0.08), vec3(0.03, 0.05, 0.14), tone);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
    vec3 refl = skyReflect(R) * (0.25 + 0.75 * fres) + uSunColor * spaceSpec(N, V, 180.0) * 6.0 + uEndColor * pow(max(dot(R, L2), 0.0), 60.0) * 3.0;
    col = cell * (uSunColor * max(dot(N, uSunDir), 0.0) * 0.6 + uAmbient) + refl;
    vec3 frame = spaceShade(vec3(0.5), N, V, vWorld, 0.0, 1.0) + uSunColor * spaceSpec(N, V, 50.0) * 0.6;
    col = mix(col, frame, line * 0.8);
  } else if (part < 2.5) {
    col = spaceShade(vec3(0.32), N, V, vWorld, 0.0, 1.0) + 0.55 * (skyReflect(R) + uSunColor * spaceSpec(N, V, 60.0) * 1.5);
  } else if (part < 3.5) {
    col = spaceShade(vec3(0.78, 0.78, 0.8), N, V, vWorld, 0.1, 1.0) + uSunColor * spaceSpec(N, V, 30.0) * 0.3;
  } else if (part < 4.5) {
    float side = vObj.x < 0.0 ? 0.0 : 0.5;
    float blink = step(0.9, fract(uTime * 0.75 + vBlink + side));
    vec3 lamp = vObj.x < 0.0 ? vec3(1.0, 0.12, 0.08) : vec3(0.15, 1.0, 0.35);
    col = lamp * (0.25 + 9.0 * blink);
  } else {
    col = spaceShade(vec3(0.74, 0.75, 0.78), N, V, vWorld, 0.1, 1.0) + uSunColor * spaceSpec(N, V, 30.0) * 0.25;
    float around = min(vUv.y, 1.0 - vUv.y);
    float strip = 1.0 - smoothstep(0.035, 0.06, around);
    float slot = fract(slots);
    float lit = step(0.3, fract(sin(floor(slots) * 12.9898) * 43758.5453));
    float win = mix(step(0.25, slot) * step(slot, 0.75) * lit, 0.35, slotBlur) * strip;
    col = mix(col, vec3(1.0, 0.72, 0.38) * 2.2, win);
  }
  float alpha = spaceFade(vWorld);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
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
