// Astre de l'interrupteur clair / sombre (canvas/Astre.tsx) : soleil et lune sur des spheres calculees
// (silhouette nette a toute taille), textures des modeles fournis (astres.constants.ts). Le jour, le soleil ;
// a la bascule, la lune tombe du haut de l'ecran devant lui (position uMoon calculee sur le CPU), eclairee par
// le soleil qui est derriere elle (croissant tourne vers lui, noire devant lui) ; eclipse : couronne doree,
// protuberances, anneau de diamant la ou le soleil depasse encore ; puis (uNight 0 -> 1) le soleil s'eteint et
// la lune s'eclaire par phases, sans ciel autour (le papier). Le retour rejoue tout a rebours. Sortie sRGB
// premultipliee (pas de conversion : comme les autres calques, les melanges se font sur les valeurs sRGB).
// ASCII uniquement.

export const ASTRE_FS = /* glsl */ `
uniform vec2 uCenter;
uniform float uSize;
uniform float uPixel;
uniform float uScale;
uniform vec2 uMoon;
uniform float uMoonVis;
uniform float uNight;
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
varying vec2 vPx;

#define PI 3.14159265

float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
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
// couronne doree (eclipse), lueurs bornees par win ; premultiplie, sRGB
vec4 sunBody(vec2 q, float R, float vis, float ecl, float win) {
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
  float ga = glare * vis * (1.0 - ecl) * win;
  // Couronne d'eclipse : doree comme le soleil (blanc chaud au ras du limbe, orange au large), jets,
  // protuberances rouges au ras du limbe
  vec2 dir = vec2(cos(th), sin(th));
  float str = fbm3(vec3(dir * 2.2, uTime * 0.03));
  float jets = pow(max(noise(vec3(dir * 5.0, 3.7)), 0.0), 2.0);
  float eq = pow(abs(cos(th - 0.35)), 3.0);
  float cor = exp(-e * mix(3.2, 1.4, eq * str)) * (0.3 + 0.9 * str * (0.5 + jets)) + exp(-e * 11.0) * 0.75;
  cor *= smoothstep(0.98, 1.01, r) * uCorona;
  float prom = smoothstep(0.62, 0.78, fbm3(vec3(dir * 6.0, e * 18.0 + uTime * 0.05))) * exp(-e * 22.0) * smoothstep(0.995, 1.01, r);
  vec3 gold = mix(vec3(1.0, 0.6, 0.14), vec3(1.0, 0.88, 0.5), exp(-e * 5.0));
  vec3 cc = gold * cor + vec3(1.0, 0.34, 0.12) * prom * 1.4;
  ecl *= win;
  float ca = clamp(cor * 0.9 + prom, 0.0, 1.0) * ecl;
  // Lumiere : plus de couleur que de couverture (lumineuse sur le noir, teinte sur le papier)
  vec3 add = gc * ga * mix(0.92, 1.7, uOnDark) + cc * ecl;
  float aAdd = clamp(ga * mix(1.05, 0.8, uOnDark) + ca, 0.0, 1.0);
  o.rgb += add * (1.0 - o.a);
  o.a += aAdd * (1.0 - o.a);
  return o;
}

// Lune : albedo du modele (face visible), eclairee depuis L (Lommel-Seeliger), lumiere cendree (earth), halo
vec4 moonBody(vec2 q, float R, vec3 L, float glow, float vis, float earth) {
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
    vec3 ash = alb * vec3(0.55, 0.68, 1.0) * earth;
    vec3 col = toSrgb(1.0 - exp(-(lit + ash) * vec3(0.98, 0.97, 0.94) * 2.0));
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
  float halfS = S * 0.5;
  // Lueurs (eblouissement, couronne, halo de la lune) bornees a la boite du bouton ; la lune qui tombe, non
  float win = 1.0 - smoothstep(0.8, 1.0, length(q) / halfS);

  float sR = S * 0.27;
  float mR = sR * 1.035;
  vec2 mc = uMoon;
  float D = length(mc);
  // La couronne parait quand la lune couvre le soleil ; puis la nuit (uNight) l'eteint avec le soleil
  float cov = 1.0 - smoothstep(0.03 * sR, 0.6 * sR, D);
  float k = uNight;
  float sVis = 1.0 - smoothstep(0.2, 0.65, k);
  float ecl = cov * (1.0 - smoothstep(0.35, 0.83, k));
  float mGlow = smoothstep(0.35, 1.0, k);
  // Lumiere de la lune : le soleil, derriere elle (croissant tourne vers lui, noire devant lui), puis les
  // phases de la nuit (lumiere d'en haut a gauche)
  vec3 L;
  if (k < 0.24) {
    L = normalize(vec3(-mc / sR, -2.5));
  } else {
    float ph = mix(3.08, 0.55, smoothstep(0.24, 1.0, k));
    L = vec3(normalize(vec2(-0.78, 0.62)) * sin(ph), cos(ph));
  }
  // Lumiere cendree : la face sombre se lit en tombant, noire pendant l'eclipse
  float earth = mix(0.05, 0.012, cov * (1.0 - smoothstep(0.35, 0.6, k)));

  vec4 sun = vec4(0.0);
  if (win > 0.0 && (sVis > 0.0 || ecl > 0.0)) sun = sunBody(q, sR, sVis, ecl, win);
  vec4 moon = vec4(0.0);
  float rm = length(q - mc) / mR;
  if (uMoonVis > 0.0 && (rm < 1.1 || mGlow * win > 0.0)) moon = moonBody(q - mc, mR, L, mGlow * win, uMoonVis, earth);
  vec4 o = over(moon, sun);

  // Anneau de diamant : le dernier eclat du soleil, la ou il depasse encore de la lune (avant la totalite, et
  // quand la lune, posee, s'enfonce un peu)
  float th = D - (mR - sR);
  float bead = smoothstep(0.0, 0.012 * sR, th) * (1.0 - smoothstep(0.03 * sR, 0.22 * sR, th)) * sVis * win;
  if (bead > 0.0) {
    vec2 P = -mc / max(D, 1e-4) * sR;
    vec2 rp = q - P;
    float flare = exp(-dot(rp, rp) / pow(0.16 * sR, 2.0)) * 1.6
                + exp(-abs(rp.y) / (0.025 * sR)) * exp(-abs(rp.x) / (0.9 * sR)) * 0.9
                + exp(-abs(rp.x) / (0.025 * sR)) * exp(-abs(rp.y) / (0.9 * sR)) * 0.9;
    o.rgb += vec3(1.0, 0.93, 0.74) * flare * bead;
    o.a = max(o.a, clamp(flare * bead, 0.0, 1.0));
  }

  gl_FragColor = o * uAlpha;
}
`;
