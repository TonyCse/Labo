// Astre de l'interrupteur clair / sombre (canvas/Astre.tsx) : soleil et lune sur des spheres calculees
// (silhouette nette a toute taille), textures des modeles fournis (astres.constants.ts). Le jour, le soleil ;
// a la bascule, la lune glisse devant lui (eclipse : couronne, protuberances, anneau de diamant), le ciel
// s'assombrit derriere, le soleil s'eteint et la lune s'eclaire par phases. Tout est fonction de uT (0 jour,
// 1 nuit) : le retour rejoue l'eclipse a rebours. Sortie sRGB premultipliee (pas de conversion : comme les
// autres calques, les melanges se font sur les valeurs sRGB). ASCII uniquement.

export const ASTRE_FS = /* glsl */ `
uniform vec2 uCenter;
uniform float uSize;
uniform float uPixel;
uniform float uScale;
uniform float uT;
uniform float uTime;
uniform vec2 uSpin;
uniform float uHover;
uniform float uOnDark;
uniform float uAlpha;
uniform sampler2D uSunMap;
uniform sampler2D uMoonMap;
uniform vec2 uLod;
uniform float uShell;
uniform float uHot;
uniform float uGlare;
uniform float uCorona;
uniform float uMoonLight;
uniform float uStars;
varying vec2 vPx;

#define PI 3.14159265

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash13(i), hash13(i + vec3(1.0, 0.0, 0.0)), u.x), mix(hash13(i + vec3(0.0, 1.0, 0.0)), hash13(i + vec3(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(hash13(i + vec3(0.0, 0.0, 1.0)), hash13(i + vec3(1.0, 0.0, 1.0)), u.x), mix(hash13(i + vec3(0.0, 1.0, 1.0)), hash13(i + vec3(1.0, 1.0, 1.0)), u.x), u.y),
    u.z);
}

float fbm3(vec3 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    s += a * noise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / 0.875;
}

vec3 toLin(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

vec3 toSrgb(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
}

// Carte equirectangulaire (longitude 0 face a nous, nord en haut ; texture retournee par three)
vec2 sphereUv(vec3 n, float spin) {
  float lon = atan(n.x, n.z) + spin;
  float lat = asin(clamp(n.y, -1.0, 1.0));
  return vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5);
}

// Soleil : disque (texture du modele : coeur et coquille qui tournent a deux vitesses), eblouissement (jour),
// couronne (eclipse) ; premultiplie, sRGB
vec4 sunBody(vec2 q, float R, float vis, float ecl) {
  float r = length(q) / R;
  float aa = 1.2 * uPixel / R;
  vec4 o = vec4(0.0);
  if (r < 1.0 + aa) {
    float rr = min(r, 0.9999);
    float z = sqrt(1.0 - rr * rr);
    vec3 n = vec3(q / R, z);
    // Mip plus grossier vers le bord (texture ecrasee le long du rayon)
    float lod = uLod.x + 0.5 * log2(1.0 / max(z, 0.15));
    vec4 core = textureLod(uSunMap, sphereUv(n, uSpin.x), lod);
    vec4 shell = textureLod(uSunMap, sphereUv(n, uSpin.y), lod);
    // Coquille : la meme image, plus vive ou elle passe sur les granules du coeur (bouillonnement)
    vec3 surf = mix(core.rgb, max(core.rgb, shell.rgb), uShell * shell.a);
    float mu = z;
    float limb = 1.0 - 0.52 * (1.0 - mu) - 0.2 * (1.0 - mu) * (1.0 - mu);
    // Couleurs du modele (orange vif), coeur dore chauffe a blanc, bord plus rouge et plus sombre
    vec3 col = toLin(surf) * (0.5 + 0.7 * limb);
    col = mix(col, vec3(1.0, 0.72, 0.3), uHot * pow(mu, 2.5));
    col *= mix(vec3(1.0), vec3(1.0, 0.5, 0.26), pow(1.0 - mu, 1.6));
    col *= limb * 1.15 * (1.0 + 0.15 * uHover);
    col = toSrgb(min(col, vec3(1.0)));
    float cover = 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.5, r);
    o = vec4(col * cover, cover) * vis;
  }
  float e = max(r - 1.0, 0.0);
  float th = atan(q.y, q.x);
  // Eblouissement de jour (chaud) : dans le ciel, pas une couronne
  float glare = (exp(-e * 6.0) * 0.6 + exp(-e * 2.4) * 0.14) * (1.0 + 0.4 * uHover) * uGlare;
  glare *= smoothstep(1.0 - 2.5 * aa, 1.0, r);
  vec3 gc = mix(vec3(1.0, 0.58, 0.18), vec3(1.0, 0.84, 0.5), exp(-e * 4.0));
  float ga = glare * vis * (1.0 - ecl);
  // Couronne d'eclipse : nacree, jets, protuberances roses au ras du limbe
  vec2 dir = vec2(cos(th), sin(th));
  float str = fbm3(vec3(dir * 2.2, uTime * 0.03));
  float jets = pow(max(noise(vec3(dir * 5.0, 3.7)), 0.0), 2.0);
  float eq = pow(abs(cos(th - 0.35)), 3.0);
  float cor = exp(-e * mix(3.2, 1.4, eq * str)) * (0.3 + 0.9 * str * (0.5 + jets)) + exp(-e * 11.0) * 0.75;
  cor *= smoothstep(0.98, 1.01, r) * uCorona;
  float prom = smoothstep(0.62, 0.78, fbm3(vec3(dir * 6.0, e * 18.0 + uTime * 0.05))) * exp(-e * 22.0) * smoothstep(0.995, 1.01, r);
  vec3 cc = vec3(0.93, 0.95, 1.0) * cor + vec3(1.0, 0.3, 0.42) * prom * 1.4;
  float ca = clamp(cor * 0.9 + prom, 0.0, 1.0) * ecl;
  // Lumiere : plus de couleur que de couverture (lumineuse sur le noir, teinte sur le papier)
  vec3 add = gc * ga * mix(0.92, 1.7, uOnDark) + cc * ecl;
  float aAdd = clamp(ga * mix(1.05, 0.8, uOnDark) + ca, 0.0, 1.0);
  o.rgb += add * (1.0 - o.a);
  o.a += aAdd * (1.0 - o.a);
  return o;
}

// Lune : albedo du modele (face visible), eclairee par phases (Lommel-Seeliger), lumiere cendree, halo
vec4 moonBody(vec2 q, float R, vec3 L, float glow, float vis) {
  float r = length(q) / R;
  float aa = 1.2 * uPixel / R;
  vec4 o = vec4(0.0);
  if (r < 1.0 + aa) {
    float rr = min(r, 0.9999);
    float z = sqrt(1.0 - rr * rr);
    vec3 n = vec3(q / R, z);
    float lod = uLod.y + 0.5 * log2(1.0 / max(z, 0.15));
    vec3 alb = toLin(textureLod(uMoonMap, sphereUv(n, 0.0), lod).rgb);
    // Terminateur adouci (pas de taches cote nuit)
    float mu0 = max(dot(n, L), 0.0) * smoothstep(-0.12, 0.08, dot(n, L));
    float mu = max(z, 0.02);
    float ls = 2.0 * mu0 / (mu0 + mu);
    vec3 lit = alb * (0.78 * ls + 0.3 * mu0) * uMoonLight;
    vec3 earth = alb * vec3(0.55, 0.68, 1.0) * 0.012;
    vec3 col = toSrgb(1.0 - exp(-(lit + earth) * vec3(0.98, 0.97, 0.94) * 2.0));
    float cover = 1.0 - smoothstep(1.0 - aa, 1.0 + aa * 0.5, r);
    o = vec4(col * cover, cover);
  }
  float e = max(r - 1.0, 0.0);
  float h = (exp(-e * 6.0) * 0.35 + exp(-e * 1.8) * 0.12) * glow * smoothstep(1.0 - aa, 1.0 + aa * 2.0, r);
  o.rgb += vec3(0.78, 0.84, 1.0) * h * (1.0 - o.a);
  o.a += h * (1.0 - o.a);
  return o * vis;
}

vec4 over(vec4 top, vec4 bot) {
  return vec4(top.rgb + bot.rgb * (1.0 - top.a), top.a + bot.a * (1.0 - top.a));
}

void main() {
  // y vers le haut, rapporte a l'echelle du survol (la boite reste celle du bouton)
  vec2 q = (vPx - uCenter) * vec2(1.0, -1.0) / uScale;
  float S = uSize;
  float t = uT;
  float halfS = S * 0.5;
  float win = 1.0 - smoothstep(0.8, 1.0, length(q) / halfS);

  float sR = S * 0.27;
  float mR = sR * 1.035;
  // La lune arrive d'en haut a gauche, couvre le soleil (eclipse), puis s'eclaire (phases)
  vec2 from = normalize(vec2(-0.82, 0.57)) * sR * 3.1;
  float slide = smoothstep(0.02, 0.46, t);
  vec2 mc = from * (1.0 - slide);
  float sVis = 1.0 - smoothstep(0.54, 0.8, t);
  float ecl = smoothstep(0.3, 0.46, t) * (1.0 - smoothstep(0.62, 0.9, t));
  float ph = mix(3.08, 0.55, smoothstep(0.56, 1.0, t));
  float mGlow = smoothstep(0.62, 1.0, t);
  float mVis = smoothstep(0.0, 0.08, t);
  vec2 ld = normalize(vec2(-0.78, 0.62));

  // Ciel de nuit derriere (disque), etoiles qui s'allument
  float rq = length(q) / halfS;
  float skyK = smoothstep(0.26, 0.46, t);
  float sky = skyK * (1.0 - smoothstep(0.93, 0.985, rq));
  vec3 skyc = vec3(0.039, 0.039, 0.05);
  vec2 cell = floor(q / (S * 0.1));
  vec3 hs = hash33(vec3(cell, 7.0));
  vec2 sp = (cell + 0.2 + 0.6 * hs.xy) * S * 0.1;
  vec2 dq = q - sp;
  float star = exp(-dot(dq, dq) / ((0.35 + hs.z * 0.9) * uPixel)) * step(0.62, hs.z);
  star *= 0.6 + 0.4 * sin(uTime * (1.0 + 2.0 * hs.x) + 6.28 * hs.y);
  star *= smoothstep(0.5, 1.0, t) * uStars * (1.0 - smoothstep(0.7, 0.9, rq));
  vec4 back = vec4((skyc + vec3(0.9, 0.93, 1.0) * star) * sky, sky);

  vec4 sun = vec4(0.0);
  if (sVis > 0.0 || ecl > 0.0) sun = sunBody(q, sR, sVis, ecl);
  vec4 moon = vec4(0.0);
  if (mVis > 0.0) moon = moonBody(q - mc, mR, vec3(ld * sin(ph), cos(ph)), mGlow, mVis);
  vec4 o = over(moon, over(sun, back));

  // Anneau de diamant : dernier eclat du soleil avant la totalite
  vec2 P = -normalize(from) * sR;
  float ring = exp(-pow((t - 0.445) / 0.022, 2.0));
  vec2 rp = q - P;
  float flare = exp(-dot(rp, rp) / pow(0.16 * sR, 2.0)) * 1.6
              + exp(-abs(rp.y) / (0.025 * sR)) * exp(-abs(rp.x) / (0.9 * sR)) * 0.9
              + exp(-abs(rp.x) / (0.025 * sR)) * exp(-abs(rp.y) / (0.9 * sR)) * 0.9;
  o.rgb += vec3(1.0, 0.98, 0.94) * flare * ring;
  o.a = max(o.a, clamp(flare * ring, 0.0, 1.0));

  gl_FragColor = o * win * uAlpha;
}
`;
