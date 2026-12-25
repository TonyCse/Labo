import { GLASS_MAX, SHAPE_TEXELS } from '../../glassLayer';

// Calque de verre (gouttes de la formule) : une passe plein ecran sur l'image de la scene rendue dans
// une cible (uScene, valeurs sRGB telles qu'a l'ecran). Hors du cadre des formes, l'image est recopiee
// texel pour texel. Dedans : formes en distance signee (disque, ou capsule a coins en superellipse),
// etirees a surface conservee (gelee), fusionnees par un minimum lisse dans leur groupe (pont de verre),
// materiaux meles selon la distance ; hauteur en profil squircle sur le biseau, normale par le gradient
// de la distance ; refraction de Snell du fond (une lecture par longueur d'onde : dispersion), sans
// inversion au bord (l'image s'etire le long du contour) ; saturation, luminosite, teinte, reflet de
// Fresnel du studio, reflets du biseau et lisere qui suivent la lumiere (le pointeur). Autour : l'ombre
// des pastilles (lueur, contact et caustique de leur couleur posees dessous, vues aussi au travers du
// verre ; ombre neutre), halo, filet sous le bord bas, anneau de focus. Vues de debogage (uDebug).
// Tout en sRGB, compose en un calque premultiplie sur l'image : sortie sans conversion.

export const DROPLET_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

export const DROPLET_FS = /* glsl */ `
#define MAX_SHAPES ${GLASS_MAX}
#define TEXELS ${SHAPE_TEXELS}
precision highp float;

uniform sampler2D uScene;
uniform highp sampler2D uShapes;
uniform int uCount;
uniform vec2 uView;
uniform vec4 uBox;
uniform float uFuse;
uniform float uIor;
uniform float uThickness;
uniform float uBevel;
uniform float uSlab;
uniform float uRefraction;
uniform float uNoInvert;
uniform float uDispersion;
uniform int uTaps;
uniform float uBlur;
uniform float uSaturation;
uniform float uBrightness;
uniform float uRimWidth;
uniform float uRim;
uniform float uRimOpposite;
uniform float uSpecular;
uniform float uFresnel;
uniform float uReflect;
uniform float uHoverRim;
uniform float uOutline;
uniform float uOutlineSpread;
uniform float uHaloSpread;
uniform float uBandWidth;
uniform float uFocusGap;
uniform float uFocusWidth;
uniform vec3 uFocusColor;
uniform vec2 uPointer;
uniform int uDebug;
varying vec2 vUv;

vec4 shapeTexel(int i, int k) {
  return texelFetch(uShapes, ivec2(k, i), 0);
}

// Calque premultiplie : chaque etape vaut mix(couleur, x, a) sur ce qui est dessous
void lay(inout vec4 layer, vec3 x, float a) {
  layer = vec4(x * a, a) + layer * (1.0 - a);
}

// Distance signee a la forme i (px) et direction sortante (gradient, unitaire)
vec3 shapeField(int i, vec2 px) {
  vec4 a = shapeTexel(i, 0);
  vec4 b = shapeTexel(i, 1);
  vec2 p = px - a.xy;
  float c = cos(b.z);
  float s = sin(b.z);
  // Repere de la gelee : etire de (1 + e) le long du mouvement, 1 / sqrt(1 + e) en travers
  vec2 l = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
  float along = max(1.0 + b.w, 0.3);
  float across = inversesqrt(along);
  vec2 q = vec2(l.x / along, l.y / across);
  float r = min(b.x, min(a.z, a.w));
  vec2 e = abs(q) - (a.zw - r);
  vec2 sg = vec2(q.x < 0.0 ? -1.0 : 1.0, q.y < 0.0 ? -1.0 : 1.0);
  float d;
  vec2 g;
  if (e.x > 0.0 && e.y > 0.0) {
    // Coin en superellipse (exposant 2 : arc de cercle)
    float m = max(e.x, e.y);
    vec2 en = pow(e / m, vec2(b.y));
    float len = m * pow(en.x + en.y, 1.0 / b.y);
    d = len - r;
    g = pow(e / len, vec2(b.y - 1.0));
  } else if (e.x > e.y) {
    d = e.x - r;
    g = vec2(1.0, 0.0);
  } else {
    d = e.y - r;
    g = vec2(0.0, 1.0);
  }
  g *= sg;
  g = vec2(g.x / along, g.y / across);
  g = vec2(c * g.x - s * g.y, s * g.x + c * g.y);
  float gl = length(g);
  return vec3(d * min(along, across), gl > 1e-6 ? g / gl : vec2(0.0, -1.0));
}

// Minimum lisse (fusion) avec son gradient
vec3 sminField(vec3 a, vec3 b, float k) {
  float h = max(k - abs(a.x - b.x), 0.0) / k;
  float w = a.x < b.x ? 0.5 * h : 1.0 - 0.5 * h;
  return vec3(min(a.x, b.x) - h * h * k * 0.25, mix(a.yz, b.yz, w));
}

// Ombre de couleur posee sous les pastilles (comme le sol de la fiole) : lueur gaussienne, coeur de
// contact du ton sombre, caustique claire ; la derniere forme par-dessus
vec4 groundAt(vec2 px) {
  vec4 g = vec4(0.0);
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec4 a = shapeTexel(i, 0);
    float alpha = shapeTexel(i, 2).y;
    vec4 box = shapeTexel(i, 10);
    vec2 pos = a.xy + box.xy;
    vec2 size = max(box.zw, vec2(1.0));
    vec4 glow = shapeTexel(i, 7);
    vec4 contact = shapeTexel(i, 8);
    vec4 caustic = shapeTexel(i, 9);
    vec2 e = (px - pos) / size;
    lay(g, glow.rgb, clamp(glow.a * exp(-2.0 * dot(e, e)), 0.0, 1.0) * alpha);
    vec2 cc = (px - pos + vec2(0.0, 0.18 * size.y)) / (size * vec2(0.6, 0.42));
    lay(g, contact.rgb, clamp(contact.a * exp(-2.0 * dot(cc, cc)), 0.0, 1.0) * alpha);
    vec2 f = (px - pos - vec2(0.0, 0.12 * size.y)) / (size * vec2(0.42, 0.34));
    lay(g, caustic.rgb, clamp(caustic.a * exp(-2.0 * dot(f, f)), 0.0, 1.0) * alpha);
  }
  return g;
}

// Profil du biseau (squircle) : hauteur 0 -> 1 et pente, x = profondeur / biseau
float profileHeight(float x) {
  float u = 1.0 - x;
  return pow(max(1.0 - u * u * u * u, 0.0), 0.25);
}

float profileSlope(float x) {
  float u = 1.0 - x;
  return u * u * u * pow(max(1.0 - u * u * u * u, 1e-4), -0.75);
}

// Pente de la surface (hauteur en px par px de profondeur)
float surfaceSlope(float depth) {
  return min(uThickness * profileSlope(clamp(depth / uBevel, 0.0, 1.0)) / uBevel, 60.0);
}

// Rayon vertical refracte a la surface (indice relatif eta), traversee du verre jusqu'au fond : decalage
// vers l'interieur (px)
float inwardShift(float depth, float eta) {
  if (depth >= uBevel) return 0.0;
  vec3 nrm = normalize(vec3(surfaceSlope(depth), 0.0, 1.0));
  vec3 ray = refract(vec3(0.0, 0.0, -1.0), nrm, eta);
  float z = uThickness * profileHeight(depth / uBevel) + uSlab;
  return -ray.x / max(-ray.z, 0.05) * z * uRefraction;
}

// Sans inversion : le point lu ne recule jamais en allant vers l'interieur (enveloppe basse), l'image
// s'etire le long du contour au lieu de s'y retourner
float shiftAt(float depth, float eta) {
  float o = inwardShift(depth, eta);
  if (uNoInvert <= 0.0 || depth >= uBevel) return o;
  float reach = depth + o;
  float span = uBevel - depth;
  for (int j = 1; j <= 6; j++) {
    float dj = depth + span * float(j) / 6.0;
    reach = min(reach, dj + inwardShift(dj, eta));
  }
  return mix(o, reach - depth, uNoInvert);
}

vec3 sceneAt(vec2 px) {
  return texture(uScene, vec2(px.x / uView.x, 1.0 - px.y / uView.y)).rgb;
}

// Poids de la longueur d'onde (0 : rouge, 1 : violet) dans chaque canal
vec3 spectral(float t) {
  vec3 dd = (vec3(t) - vec3(0.0, 0.5, 1.0)) / 0.32;
  return exp(-dd * dd);
}

vec3 hue(float h) {
  return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
}

void main() {
  vec2 px = vec2(vUv.x * uView.x, (1.0 - vUv.y) * uView.y);
  // Derivees hors de tout branchement
  float aa = max(max(fwidth(px.x), fwidth(px.y)), 1e-4);
  vec3 base = texelFetch(uScene, ivec2(gl_FragCoord.xy), 0).rgb;
  if (uCount == 0 || px.x < uBox.x || px.y < uBox.y || px.x > uBox.z || px.y > uBox.w) {
    gl_FragColor = vec4(base, 1.0);
    return;
  }

  // Forme : groupe 0 sans fusion (min), groupe 1 fusionne (minimum lisse)
  float k = max(uFuse, 1e-3);
  vec3 fieldA = vec3(1e5, 0.0, -1.0);
  vec3 fieldB = vec3(1e5, 0.0, -1.0);
  float dist[MAX_SHAPES];
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec3 f = shapeField(i, px);
    dist[i] = f.x;
    if (shapeTexel(i, 2).x < 0.5) {
      if (f.x < fieldA.x) fieldA = f;
    } else {
      fieldB = sminField(fieldB, f, k);
    }
  }
  bool fused = fieldB.x <= fieldA.x;
  vec3 field = fused ? fieldB : fieldA;
  float d = field.x;
  vec2 outward = length(field.yz) > 1e-5 ? normalize(field.yz) : vec2(0.0, -1.0);

  // Materiaux meles selon la distance (pont : les deux teintes), ombre neutre de chaque forme
  float wsum = 0.0;
  vec4 mTint = vec4(0.0);
  vec4 mAccent = vec4(0.0);
  vec4 mBand = vec4(0.0);
  vec4 mState = vec4(0.0);
  vec2 mLight = vec2(0.0);
  vec3 mCenter = vec3(0.0);
  float shade = 0.0;
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec4 st = shapeTexel(i, 2);
    vec4 lt = shapeTexel(i, 3);
    vec4 a = shapeTexel(i, 0);
    // Ombre neutre (decalee vers le bas, floue)
    vec4 sh = shapeTexel(i, 11);
    float blur = max(shapeTexel(i, 6).a, 0.5);
    float sd = shapeField(i, px - vec2(0.0, sh.x)).x;
    shade += (1.0 - shade) * lt.w * (1.0 - smoothstep(-blur, blur, sd)) * st.y;
    bool same = fused ? st.x >= 0.5 : st.x < 0.5;
    if (!same) continue;
    float w = fused ? exp(-(dist[i] - d) / (0.2 * k)) : (dist[i] <= d + 1e-3 ? 1.0 : 0.0);
    wsum += w;
    vec4 tint = shapeTexel(i, 4);
    mTint += w * vec4(tint.rgb, lt.z);
    mAccent += w * vec4(shapeTexel(i, 5).rgb, tint.a);
    vec4 band = shapeTexel(i, 6);
    mBand += w * vec4(band.rgb, shapeTexel(i, 5).a);
    mState += w * vec4(st.y, st.z, st.w, 0.0);
    mLight += w * lt.xy;
    mCenter += w * vec3(a.xy, max(a.z, a.w));
  }
  float inv = 1.0 / max(wsum, 1e-6);
  mTint *= inv;
  mAccent *= inv;
  mBand *= inv;
  mState *= inv;
  mCenter *= inv;
  vec2 light = length(mLight) > 1e-4 ? normalize(mLight) : vec2(-0.29, -0.96);
  float alpha = mState.x;
  float hover = mState.y;

  vec4 layer = groundAt(px);
  lay(layer, vec3(0.0), shade);
  // Occlusion serree le long du contour (le bord se lit sur le papier)
  lay(layer, vec3(0.0), clamp(uOutline * exp(-max(d, 0.0) / uOutlineSpread), 0.0, 1.0) * alpha);
  // Halo de sa couleur (plus fort sous la pastille, ravive pres du pointeur au survol)
  vec2 toPointer = px - uPointer;
  float nearPointer = hover * exp(-dot(toPointer, toPointer) / (2.0 * 90.0 * 90.0));
  float below = smoothstep(-mCenter.z, mCenter.z * 1.4, px.y - mCenter.y);
  float halo = mAccent.a * exp(-max(d, 0.0) / max(uHaloSpread, 1.0)) * mix(0.7, 1.0, below) * (1.0 + 0.8 * nearPointer);
  lay(layer, mAccent.rgb, clamp(halo * alpha, 0.0, 1.0));
  // Filet fin, seulement sous le bas (sinon un croissant)
  float bandMask = smoothstep(0.25, 0.95, outward.y);
  float band = smoothstep(-aa, aa, d) * exp(-max(d - uBandWidth, 0.0) / (uBandWidth * 0.8));
  lay(layer, mBand.rgb, clamp(mBand.a * bandMask * band * alpha, 0.0, 1.0));

  float depth = max(-d, 0.0);
  float x = clamp(depth / uBevel, 0.0, 1.0);
  float slope = surfaceSlope(depth);
  vec3 n = normalize(vec3(outward * slope, 1.0));
  float shift = 0.0;
  vec3 glass = base;
  if (d < aa) {
    // Fond vu au travers : une lecture par longueur d'onde (indice qui croit vers le violet), legerement
    // floutee (prises tournees de l'angle d'or)
    int taps = max(uTaps, 1);
    vec3 acc = vec3(0.0);
    vec3 weight = vec3(0.0);
    for (int j = 0; j < 16; j++) {
      if (j >= taps) break;
      float t = taps > 1 ? float(j) / float(taps - 1) : 0.5;
      float o = shiftAt(depth, 1.0 / (uIor + uDispersion * (t - 0.5)));
      float turn = float(j) * 2.39996;
      vec2 jitter = uBlur * sqrt((float(j) + 0.5) / float(taps)) * vec2(cos(turn), sin(turn));
      vec3 w = spectral(t);
      acc += sceneAt(px - outward * o + jitter) * w;
      weight += w;
    }
    vec3 seen = acc / max(weight, vec3(1e-4));
    shift = shiftAt(depth, 1.0 / uIor);
    vec4 groundSeen = groundAt(px - outward * shift);
    seen = groundSeen.rgb + seen * (1.0 - groundSeen.a);
    float luma = dot(seen, vec3(0.2126, 0.7152, 0.0722));
    seen = max(mix(vec3(luma), seen, uSaturation) * uBrightness, 0.0);
    glass = mix(seen, mTint.rgb, clamp(mTint.a, 0.0, 1.0));

    // Reflet du studio sur le bord (Fresnel), plus clair du cote de la lumiere
    float facing = dot(outward, light);
    float fresnel = uFresnel + (1.0 - uFresnel) * pow(1.0 - n.z, 5.0);
    vec3 env = vec3(mix(0.84, 1.0, 0.5 + 0.5 * facing));
    glass = mix(glass, env, clamp(fresnel * uReflect, 0.0, 1.0));
    // Reflets du biseau et lisere : cote de la lumiere (qui suit le pointeur), plus faible a l'oppose
    float boost = 1.0 + uHoverRim * hover;
    float spec = uSpecular * pow(max(facing, 0.0), 2.0) * exp(-pow((x - 0.18) / 0.2, 2.0)) * boost;
    float rimWidth = uRimWidth * (1.0 + 0.9 * nearPointer);
    float rimMask = smoothstep(0.0, aa, depth) * (1.0 - smoothstep(rimWidth, rimWidth + aa, depth));
    float rim = (uRim * pow(max(facing, 0.0), 0.7) + uRimOpposite * pow(max(-facing, 0.0), 0.7)) * rimMask * boost;
    glass = mix(glass, vec3(1.0), clamp(spec + rim, 0.0, 1.0));
    float inside = clamp(0.5 - d / aa, 0.0, 1.0);
    lay(layer, glass, inside * alpha);
  }

  // Anneau de focus clavier : sur la distance de la seule forme focalisee (le contour fusionne le
  // tirerait vers la voisine)
  float ring = 0.0;
  for (int i = 0; i < MAX_SHAPES; i++) {
    if (i >= uCount) break;
    vec4 st = shapeTexel(i, 2);
    if (st.w <= 0.0) continue;
    float di = dist[i];
    float mask = smoothstep(uFocusGap - aa, uFocusGap, di) * (1.0 - smoothstep(uFocusGap + uFocusWidth, uFocusGap + uFocusWidth + aa, di));
    ring = max(ring, mask * st.w * st.y);
  }
  lay(layer, uFocusColor, ring);

  vec3 color = layer.rgb + base * (1.0 - layer.a);
  if (uDebug == 1) {
    // Distance : bandes tous les 8 px, bleu dedans, orange dehors, contour blanc
    vec3 tone = d < 0.0 ? vec3(0.27, 0.46, 0.85) : vec3(0.86, 0.56, 0.27);
    color = tone * (0.72 + 0.28 * cos(d * 6.28318 / 8.0));
    color = mix(color, vec3(1.0), 1.0 - smoothstep(0.0, 1.5 * aa, abs(d)));
  } else if (uDebug == 2) {
    color = d < 0.0 ? n * 0.5 + 0.5 : base * 0.35;
  } else if (uDebug == 3) {
    // Decalage de la refraction : teinte = direction, intensite = longueur (30 px : plein)
    vec2 off = -outward * shift;
    float ang = atan(off.y, off.x) / 6.28318 + 0.5;
    color = d < 0.0 ? hue(ang) * clamp(length(off) / 30.0, 0.0, 1.0) : base * 0.35;
  } else if (uDebug == 4) {
    // Hauteur (blanc = haut) et ombres sur fond blanc
    vec4 g = groundAt(px);
    vec3 paper = g.rgb + vec3(1.0) * (1.0 - g.a);
    paper *= 1.0 - shade;
    color = d < 0.0 ? vec3(0.25 + 0.75 * profileHeight(x)) : paper;
  }
  gl_FragColor = vec4(color, 1.0);
}`;
