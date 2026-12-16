import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { SURFACE_GLSL, SURFACE_UNIFORMS_GLSL } from './surface';

// Liquide (variante A) : translucide, éclairé par le calcul exact du trajet de la lumière.
// Le rayon de vue est intersecté analytiquement avec le ballon (sphère) et le col (cylindre),
// sous la surface libre ondulée (marche puis sécante) ; un rayon qui entre par la surface y est
// réfracté (eau, n = 1,33) : longueur traversée L. Deux passes sur les faces arrière du
// volume : absorption (le fond est multiplié par la transmittance de Beer-Lambert exp(-sigma L),
// sigma déduit de la couleur du liquide) puis lumière additive (diffusion interne, reflets du studio
// sur la surface, ménisque, caustiques sur la paroi du fond, lueur en sombre). Le liquide n'est vu
// qu'à travers le FBO du verre. Variante B (debug) : CSM sur MeshPhysicalMaterial.

export const LIQUID_UNIFORMS_GLSL = /* glsl */ `
${SURFACE_UNIFORMS_GLSL}
uniform vec3 uColor;
uniform vec3 uDeep;
uniform vec3 uLight;
uniform float uRadius;
uniform float uOpacity;
uniform float uFresnelPower;
uniform float uMeniscusWidth;
uniform float uMeniscusIntensity;
uniform float uNoiseScale;
uniform float uNoiseStrength;
uniform float uTheme;
uniform float uDensity;
uniform float uRefThickness;
uniform vec3 uAxis;
uniform float uNeckRadius;
uniform float uNeckBase;
uniform float uNeckTop;
uniform samplerCube uEnv;
uniform float uEnvIntensity;
uniform float uScatter;
uniform float uGlow;
uniform float uHeat;
uniform float uCaustics;
uniform float uFocus;
uniform float uSpecular;
uniform float uRim;
uniform float uBandShade;
uniform float uBandDepth;
uniform float uUnder;
`;

/** Fonctions communes aux deux variantes (shader maison et CSM physique). */
export const LIQUID_COMMON_GLSL = /* glsl */ `
${NOISE_GLSL}
${SURFACE_GLSL}

const vec3 LIQUID_LIGHT_DIR = vec3(-0.3713907, 0.8253127, 0.4126563);

// Distance le long du rayon jusqu'au plan moyen de la surface (pente comprise), -1 si parallele.
float surfacePlaneT(vec3 origin, vec3 dir, out float denom) {
  denom = dir.y - dot(dir.xz, uTilt);
  if (abs(denom) < 1e-5) return -1.0;
  return (uSurfaceY + dot(origin.xz - uCenter.xz, uTilt) - origin.y) / denom;
}

// Face arriere : la surface libre est visible si le rayon la traverse avant d'atteindre
// le fragment, a l'interieur de la sphere du liquide.
bool liquidCap(vec3 worldPos, out vec3 hit, out bool fromAbove) {
  vec3 dir = normalize(worldPos - cameraPosition);
  float denom;
  float t = surfacePlaneT(cameraPosition, dir, denom);
  hit = cameraPosition + dir * t;
  fromAbove = denom < 0.0;
  return t > 0.0 && t < length(worldPos - cameraPosition) && length(hit - uCenter) < uRadius;
}

// Couleur du volume : clair sous la surface, profond vers le fond, legeres volutes.
vec3 liquidBody(vec3 local, float depth) {
  vec3 c = mix(uLight, uColor, smoothstep(0.0, 0.05, depth));
  c = mix(c, uDeep, smoothstep(0.25, 1.2, depth / uRadius));
  float n = snoise(local * uNoiseScale + vec3(0.0, uTime * 0.11, uTime * 0.07));
  return c * (1.0 + n * uNoiseStrength);
}

// Couvercle vu du dessus (reflet rasant, rides, menisque) ou du dessous (reflexion totale).
vec3 liquidCapColor(vec3 hit, bool fromAbove, vec3 viewDir) {
  vec3 n = surfaceNormal(hit.xz);
  if (!fromAbove) n = -n;
  float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  if (!fromAbove) return mix(uDeep, uLight * 1.1, fres);
  vec3 col = mix(uColor, uLight, 0.35);
  vec3 sky = mix(vec3(1.0), uLight * 0.35 + vec3(0.08, 0.1, 0.16), uTheme);
  col = mix(col, sky, fres * 0.5);
  col += pow(max(dot(reflect(-LIQUID_LIGHT_DIR, n), viewDir), 0.0), 90.0) * 0.9;
  float edge = smoothstep(uRadius - uMeniscusWidth * 1.6, uRadius, length(hit - uCenter));
  return mix(col, uLight * 1.2 + 0.15, edge * uMeniscusIntensity);
}
`;

/** Trajet du rayon de vue dans le liquide (ballon + col, sous la surface ondulée). */
export const LIQUID_RAY_GLSL = /* glsl */ `
struct LiquidRay {
  float len;
  float t0;
  bool viaSurface;
  bool viaUnder;
  vec3 wall;
  vec3 entry;
  vec3 exit;
};

void sphereSpan(vec3 ro, vec3 rd, out float a, out float b) {
  vec3 oc = ro - uCenter;
  float bb = dot(oc, rd);
  float h = bb * bb - (dot(oc, oc) - uRadius * uRadius);
  if (h < 0.0) { a = 1.0; b = 0.0; return; }
  h = sqrt(h);
  a = -bb - h;
  b = -bb + h;
}

// Col : cylindre d'axe uAxis (passant par le centre du ballon), de uNeckBase a l'ouverture uNeckTop
void neckSpan(vec3 ro, vec3 rd, out float a, out float b) {
  vec3 oc = ro - uCenter;
  vec3 dp = rd - dot(rd, uAxis) * uAxis;
  vec3 op = oc - dot(oc, uAxis) * uAxis;
  float qa = dot(dp, dp);
  float qb = dot(dp, op);
  float h = qb * qb - qa * (dot(op, op) - uNeckRadius * uNeckRadius);
  if (h < 0.0 || qa < 1e-6) { a = 1.0; b = 0.0; return; }
  h = sqrt(h);
  a = (-qb - h) / qa;
  b = (-qb + h) / qa;
  float s0 = dot(oc, uAxis);
  float sd = dot(rd, uAxis);
  if (abs(sd) < 1e-6) {
    if (s0 < uNeckBase || s0 > uNeckTop) { a = 1.0; b = 0.0; }
    return;
  }
  float tBase = (uNeckBase - s0) / sd;
  float tTop = (uNeckTop - s0) / sd;
  a = max(a, min(tBase, tTop));
  b = min(b, max(tBase, tTop));
}

float surfaceGap(vec3 ro, vec3 rd, float t) {
  vec3 p = ro + rd * t;
  return surfaceHeight(p.xz) - p.y;
}

// Premier passage du rayon a travers la surface ondulee. Elle reste a +-amp de son plan moyen :
// marche sur cette bande puis secante. B > 0 : le rayon entre dans le liquide, sinon il en sort.
// La marche est bornee au trajet dans le ballon [tmin, tmax] : vue par la tranche (B presque nul), la bande
// s'etend sur des dizaines d'unites et 12 pas manqueraient les vagues.
float surfaceCrossing(vec3 ro, vec3 rd, float A, float B, float tmin, float tmax) {
  float amp = surfaceAmplitude() + 1e-4;
  float ta = (-A - amp) / B;
  float tb = (-A + amp) / B;
  float lo = max(min(ta, tb), tmin);
  float hi = min(max(ta, tb), tmax);
  float s = B > 0.0 ? 1.0 : -1.0;
  // Bande hors du trajet : tout le trajet est du meme cote de la surface
  if (lo >= hi) return surfaceGap(ro, rd, 0.5 * (tmin + tmax)) * s > 0.0 ? tmin - 1.0 : tmax + 1.0;
  float prevT = lo;
  float prevF = surfaceGap(ro, rd, lo) * s;
  if (prevF > 0.0) return lo - 1e-3;
  for (int i = 1; i <= 12; i++) {
    float t = mix(lo, hi, float(i) / 12.0);
    float f = surfaceGap(ro, rd, t) * s;
    if (f > 0.0) {
      float tc = prevT + (t - prevT) * (-prevF) / (f - prevF + 1e-6);
      float fc = surfaceGap(ro, rd, tc) * s;
      if (fc > 0.0) tc = prevT + (tc - prevT) * (-prevF) / (fc - prevF + 1e-6);
      else tc = tc + (t - tc) * (-fc) / (f - fc + 1e-6);
      return tc;
    }
    prevT = t;
    prevF = f;
  }
  return hi < tmax ? hi : tmax + 1.0;
}

LiquidRay traceLiquid(vec3 worldPos) {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(worldPos - ro);
  // Sous la surface : f(t) = A + B t + rides > 0 (plan incline par le ballottement)
  float A = uSurfaceY + dot(ro.xz - uCenter.xz, uTilt) - ro.y;
  float B = dot(rd.xz, uTilt) - rd.y;
  float s0, s1, n0, n1;
  sphereSpan(ro, rd, s0, s1);
  neckSpan(ro, rd, n0, n1);
  float tmin = 1e5;
  float tmax = -1e5;
  if (s1 > s0) { tmin = s0; tmax = s1; }
  if (n1 > n0) { tmin = min(tmin, n0); tmax = max(tmax, n1); }
  float p0 = -1e5;
  float p1 = 1e5;
  if (tmax > tmin) {
    if (abs(B) > 1e-5) {
      float tp = surfaceCrossing(ro, rd, A, B, tmin, tmax);
      if (B > 0.0) p0 = tp; else p1 = tp;
    } else if (A <= 0.0) {
      p0 = 1.0;
      p1 = 0.0;
    }
  }
  float a0 = max(s0, p0);
  float a1 = min(s1, p1);
  float b0 = max(n0, p0);
  float b1 = min(n1, p1);
  float la = max(a1 - a0, 0.0);
  float lb = max(b1 - b0, 0.0);
  float overlap = max(min(a1, b1) - max(a0, b0), 0.0);
  LiquidRay r;
  r.len = la + lb - overlap;
  r.t0 = la > 0.0 ? (lb > 0.0 ? min(a0, b0) : a0) : b0;
  r.viaSurface = p0 > -1e4 && abs(r.t0 - p0) < 1e-4;
  r.wall = ro + rd * min(tmin, 1e3);
  r.entry = ro + rd * r.t0;
  r.exit = ro + rd * (r.t0 + r.len);
  // Sortie par la surface (vue d'en dessous, oeil sous son plan) : miroir de reflexion totale
  r.viaUnder = !r.viaSurface && r.len > 0.0 && p1 < 1e4 && abs(r.t0 + r.len - p1) < 1e-4;
  // Entree par la surface (dans le ballon) : le rayon plonge, refracte par la vague
  if (r.viaSurface && r.len > 0.0 && length(r.entry - uCenter) < uRadius) {
    vec3 rr = refract(rd, surfaceNormal(r.entry.xz), 0.7519);
    if (dot(rr, rr) > 0.0) {
      float e0, e1;
      sphereSpan(r.entry, rr, e0, e1);
      float bent = max(e1, 0.0);
      r.exit = r.entry + rr * bent;
      // Nappe vue d'en haut : la lumiere qui en ressort a traverse la couche eclairee sous la
      // surface, pas tout le trajet jusqu'au fond (la nappe reste doree, pas brune)
      r.len = min(bent, uBandDepth);
    }
  }
  return r;
}

// Reflexion de Fresnel de l'eau sur la surface ridee (Schlick, F0 = 0,02)
float surfaceFresnel(vec3 p, vec3 V) {
  float ndv = clamp(dot(surfaceNormal(p.xz), V), 0.0, 1.0);
  return 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
}

// Part transmise au point d'entree. Par la surface : ce que la reflexion ne prend pas, et le regard
// plonge vers le fond et le sol, plus sombres. Au bord, en rasant la paroi, la refraction renvoie
// le sombre du studio.
vec3 liquidRim(LiquidRay r, vec3 rd) {
  if (r.viaSurface) {
    // Nappe : teinte tiree vers la nuance profonde du liquide (ambre pour le jaune, pas olive)
    vec3 deep = uDeep / max(max(uDeep.r, uDeep.g), max(uDeep.b, 1e-3));
    return mix(vec3(1.0), deep, 0.35) * uBandShade * (1.0 - surfaceFresnel(r.entry, -rd));
  }
  vec3 n = normalize(r.entry - uCenter);
  float edge = 1.0 - abs(dot(n, rd));
  // Sur les flancs seulement : le fond, lui, recoit la lumiere concentree par le ballon
  float flank = smoothstep(-0.8, -0.35, n.y);
  return mix(vec3(1.0), uDeep * 0.8, uRim * pow(edge, 2.5) * flank);
}

// Dessous de la surface vu depuis le liquide (Schlick sur l'angle transmis, eau n = 1,33) : 1 en
// reflexion totale (regard rasant), la vague qui fait face au regard laisse voir l'air au-dessus.
float underReflect(vec3 p, vec3 rd) {
  float c = clamp(dot(rd, surfaceNormal(p.xz)), 0.0, 1.0);
  float ct = sqrt(max(1.0 - 1.7689 * (1.0 - c * c), 0.0));
  return 0.02 + 0.98 * pow(1.0 - ct, 5.0);
}

// Bord de la surface sur la paroi (vue par la tranche, il est net) : part du pixel couverte par le liquide,
// d'apres l'ecart a la surface au premier point de paroi touche (continu d'un pixel a l'autre). A calculer
// avant tout discard (derivees).
float liquidCover(LiquidRay r) {
  float g = surfaceHeight(r.wall.xz) - r.wall.y;
  float cover = clamp(g / max(fwidth(g), 1e-6), 0.0, 1.0);
  return r.viaSurface ? 1.0 : cover;
}

// Coefficient d'absorption : a l'epaisseur de reference, la transmittance vaut la couleur du liquide
vec3 liquidSigma() {
  vec3 c = clamp(uColor, vec3(0.004), vec3(0.999));
  return -log(c) / uRefThickness * uDensity;
}

// Reseau de caustiques (cretes de bruit animees)
float liquidCaustic(vec3 p) {
  float a = 1.0 - abs(snoise(p * 4.0 + vec3(0.0, uTime * 0.3, uTime * 0.18)));
  float b = 1.0 - abs(snoise(p * 7.5 - vec3(uTime * 0.22, 0.0, uTime * 0.33) + 3.7));
  return pow(a, 10.0) * 0.8 + pow(b, 12.0) * 0.45;
}
`;

export const LIQUID_VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

/** Passe 1 : transmittance (mélange multiplicatif : fond × T). Pas d'encodage : un facteur, pas une couleur. */
export const LIQUID_ABSORB_FRAGMENT = /* glsl */ `
${LIQUID_UNIFORMS_GLSL}
varying vec3 vWorld;
${LIQUID_COMMON_GLSL}
${LIQUID_RAY_GLSL}

void main() {
  LiquidRay r = traceLiquid(vWorld);
  float cover = liquidCover(r);
  if (r.len <= 0.0) discard;
  vec3 rd = normalize(vWorld - cameraPosition);
  float mirror = r.viaUnder ? underReflect(r.exit, rd) : 0.0;
  gl_FragColor = vec4(mix(vec3(1.0), exp(-liquidSigma() * r.len) * liquidRim(r, rd) * (1.0 - mirror), cover), 1.0);
}`;

/** Passe 2 : lumière ajoutée (mélange additif). */
export const LIQUID_LIGHT_FRAGMENT = /* glsl */ `
${LIQUID_UNIFORMS_GLSL}
varying vec3 vWorld;
${LIQUID_COMMON_GLSL}
${LIQUID_RAY_GLSL}

void main() {
  LiquidRay r = traceLiquid(vWorld);
  float cover = liquidCover(r);
  if (r.len <= 0.0) discard;
  vec3 V = normalize(cameraPosition - r.entry);
  vec3 T = exp(-liquidSigma() * r.len);
  float absorbed = 1.0 - (T.r + T.g + T.b) / 3.0;
  float depth0 = max(surfaceHeight(r.entry.xz) - r.entry.y, 0.0);

  // Diffusion interne : la lumiere entre par la surface, le liquide s'eclaire pres d'elle
  vec3 col = uLight * uScatter * absorbed * (0.3 + 0.7 * exp(-depth0 * 3.5));
  if (r.viaSurface) col *= uBandShade;

  // Caustiques sur la paroi du fond (point de sortie du rayon), sous la surface
  float meanT = (T.r + T.g + T.b) / 3.0;
  float below = surfaceHeight(r.exit.xz) - r.exit.y;
  if (below > 0.0) {
    float fade = smoothstep(0.0, 0.04, below) * (1.0 - smoothstep(0.2, 0.9, below / uRadius));
    col += uLight * liquidCaustic(r.exit - uCenter) * uCaustics * fade * meanT;
  }

  // Foyer du ballon : la lumiere entree par la surface converge au fond, qui s'illumine.
  // Profondeur relative du point d'entree : 0 sous la surface, 1 au fond du ballon
  float bottomY = uCenter.y - uRadius;
  float sink = clamp((uSurfaceY - r.entry.y) / max(uSurfaceY - bottomY, 0.05), 0.0, 1.0);
  col += uLight * sqrt(T) * uFocus * smoothstep(0.5, 1.0, sink);

  if (r.viaSurface) {
    // Surface vue d'en haut : reflet du studio (fresnel de l'eau), rides comprises
    vec3 n = surfaceNormal(r.entry.xz);
    float fres = surfaceFresnel(r.entry, V);
    vec3 R = reflect(-V, n);
    vec3 env = textureCube(uEnv, R).rgb;
    // Studio vu en reflet rasant : horizon sombre, haut clair. Chaque pente de vague renvoie
    // l'un ou l'autre : la houle se lit en lignes claires et sombres
    float sky = smoothstep(0.12, 0.42, R.y);
    vec3 backdrop = mix(vec3(0.1, 0.095, 0.09), vec3(1.0, 0.99, 0.97), sky);
    env = max(env, backdrop * (1.0 - uTheme * 0.85));
    col += env * fres * uEnvIntensity * (1.0 - uTheme * 0.7);
    // Creux reflechissants : une pointe d'ambre plutot qu'un olive eteint
    col += uDeep * fres * 0.25 * (1.0 - uTheme);
    // Eclats nets sur les cretes : lumiere principale et contre-jour du fond du studio
    const vec3 BACK_LIGHT = vec3(0.1961, 0.3922, -0.8987);
    float glint = pow(max(dot(reflect(-LIQUID_LIGHT_DIR, n), V), 0.0), 400.0);
    glint += pow(max(dot(reflect(-BACK_LIGHT, n), V), 0.0), 400.0) * 1.6;
    col += (uLight * 0.3 + 0.7) * glint * uSpecular * (1.0 - uTheme * 0.5);
    float edge = smoothstep(uRadius - uMeniscusWidth * 1.6, uRadius, length(r.entry - uCenter));
    col += (uLight * 0.6 + 0.4) * edge * uMeniscusIntensity * 0.45;
  } else {
    // Paroi juste sous la surface : menisque, mince filet clair
    float meniscus = 1.0 - smoothstep(0.0, uMeniscusWidth, depth0);
    col += (uLight * 0.7 + 0.3) * meniscus * uMeniscusIntensity * 0.5;
  }

  if (r.viaUnder) {
    // Dessous de la surface : miroir qui renvoie le liquide eclaire et le fond clair sous la fiole, vus a
    // travers tout le trajet reflechi ; les vagues alternent miroir et transparence (lignes claires)
    vec3 rd = -V;
    vec3 n = surfaceNormal(r.exit.xz);
    float mirror = underReflect(r.exit, rd);
    vec3 R = reflect(rd, n);
    float e0, e1;
    sphereSpan(r.exit, R, e0, e1);
    // Comme la nappe vue d'en haut : la couche eclairee sous la surface, pas tout le trajet jusqu'au fond
    vec3 T2 = exp(-liquidSigma() * (r.len + min(max(e1, 0.0), uBandDepth)));
    vec3 floorTint = mix(vec3(0.86, 0.85, 0.83), uColor * uGlow * 0.6, uTheme);
    col += mirror * (floorTint * T2 + uLight * uScatter * 0.5);
    // Plis des vagues vus d'en dessous (regard tangent a la surface) : filets clairs superposes
    float c = dot(rd, swellNormal(r.exit.xz));
    float fold = exp(-c * c * 400.0);
    col += (uLight * 0.5 + 0.5) * fold * uUnder * (1.0 - uTheme * 0.5);
  }

  // Sombre : liquide lumineux (valeurs HDR captees par le bloom)
  col += uColor * uTheme * uGlow * (0.35 + 0.65 * absorbed);
  // Surchauffe : lueur interne qui pulse, plus chaude au fond (HDR, bloom)
  float pulse = 0.8 + 0.2 * sin(uTime * 9.0) * sin(uTime * 5.3 + 1.1);
  col += mix(uLight, vec3(1.0, 0.8, 0.55), 0.3) * uHeat * pulse * (0.3 + 0.7 * absorbed) * (0.6 + 0.6 * sink);
  gl_FragColor = vec4(col * cover, 1.0);
  #include <colorspace_fragment>
}`;

// Variante B : CustomShaderMaterial sur MeshPhysicalMaterial (transmission three).
// Même découpe et même couvercle, éclairage physique de three.
export const LIQUID_CSM_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vLocal = position;
}`;

export const LIQUID_CSM_FRAGMENT = /* glsl */ `
${LIQUID_UNIFORMS_GLSL}
varying vec3 vWorld;
varying vec3 vLocal;
${LIQUID_COMMON_GLSL}

void main() {
  float h = surfaceHeight(vWorld.xz);
  vec3 V = normalize(cameraPosition - vWorld);
  float glow = 1.0 + uTheme * 1.2;
  if (gl_FrontFacing) {
    if (vWorld.y > h) discard;
    csm_DiffuseColor = vec4(liquidBody(vLocal, h - vWorld.y), uOpacity);
  } else {
    vec3 hit;
    bool fromAbove;
    if (liquidCap(vWorld, hit, fromAbove)) {
      vec3 n = surfaceNormal(hit.xz);
      csm_FragNormal = normalize((viewMatrix * vec4(fromAbove ? n : -n, 0.0)).xyz);
      csm_DiffuseColor = vec4(liquidCapColor(hit, fromAbove, V), min(0.96, uOpacity + 0.06));
    } else {
      if (vWorld.y > h) discard;
      csm_DiffuseColor = vec4(liquidBody(vLocal, h - vWorld.y) * 0.85, uOpacity);
    }
  }
  csm_Emissive = csm_DiffuseColor.rgb * uTheme * 0.9 * glow;
}`;
