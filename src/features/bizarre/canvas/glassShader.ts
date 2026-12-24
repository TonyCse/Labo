import { BACKGROUND_GLSL } from './backgroundGlsl';

// Bouton en Liquid Glass : quad cale sur le bouton DOM (marges pour l'ombre et le halo), opaque. Il
// redessine le fond (fonction partagee : raccord exact avec DotField) puis, dans la pilule, le fond
// refracte par un biseau en quart de cercle (une lecture par canal : dispersion), voile laiteux,
// teinte du coloris, reflets des biseaux qui suivent le pointeur, filet du bord et eclats aux coins.
// Autour : ombre neutre, halo du coloris et bande saturee sous le bord bas, anneau de focus clavier.
// Tout est compose en un calque premultiplie sur le fond : opaque (bouton : calque + fond redessine),
// ou OVERLAY (pastilles de la formule : calque seul, melange premultiplie, elles passent devant la
// fiole et les unes devant les autres ; ombre de couleur posee dessous, filet fin au lieu de la bande).

export const GLASS_VS = /* glsl */ `
uniform vec4 uQuad;
uniform vec2 uView;
varying vec2 vPx;
void main() {
  vec2 local = position.xy + 0.5;
  vec2 px = uQuad.xy + vec2(local.x, 1.0 - local.y) * uQuad.zw;
  vPx = px;
  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.0, 1.0);
}`;

export const GLASS_FS = /* glsl */ `
${BACKGROUND_GLSL}
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform float uBevel;
uniform float uRefract;
uniform float uDispersion;
uniform float uFrost;
uniform float uFrostBlur;
uniform vec3 uGlass;
uniform vec3 uAccent;
uniform vec3 uBandColor;
uniform float uTint;
uniform float uShade;
uniform float uEdgeTint;
uniform float uRim;
uniform float uRimWidth;
uniform float uBottomLight;
uniform float uSpecular;
uniform float uSpecularLow;
uniform float uGlint;
uniform float uBand;
uniform float uBandWidth;
uniform float uHalo;
uniform float uHaloSpread;
uniform float uShadow;
uniform float uShadowBlur;
uniform float uShadowOffset;
uniform float uHover;
uniform vec2 uLight;
uniform vec2 uPointer;
uniform float uHoverGlow;
uniform float uGlowWhite;
uniform float uHoverRim;
uniform float uFocus;
uniform float uFocusGap;
uniform float uFocusWidth;
uniform vec3 uFocusColor;
uniform float uFade;
uniform vec4 uQuad;
varying vec2 vPx;

// Calque premultiplie : chaque etape vaut mix(couleur, x, a) sur ce qui est dessous
void lay(inout vec4 layer, vec3 x, float a) {
  layer = vec4(x * a, a) + layer * (1.0 - a);
}

#ifdef OVERLAY
// Ombre de couleur posee sous la pastille (comme le sol de la fiole) : lueur gaussienne, coeur de
// contact du ton sombre, caustique claire ; vue autour de la pastille et, refractee, au travers
uniform vec3 uGlowColor;
uniform vec3 uContactColor;
uniform vec3 uCausticColor;
uniform float uGlow;
uniform float uContact;
uniform float uCaustic;
uniform vec2 uGlowPos;
uniform vec2 uGlowSize;

vec4 groundLayer(vec2 p) {
  vec4 g = vec4(0.0);
  vec2 e = (p - uGlowPos) / uGlowSize;
  lay(g, uGlowColor, clamp(uGlow * exp(-2.0 * dot(e, e)), 0.0, 1.0));
  vec2 c = (p - uGlowPos + vec2(0.0, 0.18 * uGlowSize.y)) / (uGlowSize * vec2(0.6, 0.42));
  lay(g, uContactColor, clamp(uContact * exp(-2.0 * dot(c, c)), 0.0, 1.0));
  vec2 f = (p - uGlowPos - vec2(0.0, 0.12 * uGlowSize.y)) / (uGlowSize * vec2(0.42, 0.34));
  lay(g, uCausticColor, clamp(uCaustic * exp(-2.0 * dot(f, f)), 0.0, 1.0));
  return g;
}
#endif

// Pilule (stade) : distance signee au bord et direction sortante
float stadium(vec2 p, vec2 halfSize, out vec2 outward) {
  float segment = max(halfSize.x - halfSize.y, 0.0);
  vec2 v = p - vec2(clamp(p.x, -segment, segment), 0.0);
  float len = length(v);
  outward = len > 1e-4 ? v / len : vec2(0.0, -1.0);
  return len - halfSize.y;
}

void main() {
  vec2 px = vPx;
  float aa = max(max(fwidth(px.x), fwidth(px.y)), 1e-4);
  vec2 p = px - uCenter;
  vec2 outward;
  float d = stadium(p, uHalf, outward);
  float depth = max(-d, 0.0);

  // Biseau en quart de cercle : normale horizontale au bord, verticale sur le plat
  float k = 1.0 - clamp(depth / uBevel, 0.0, 1.0);
  vec3 n = vec3(outward * k, sqrt(max(1.0 - k * k, 0.0)));
  vec2 shift = n.xy * uRefract;
  // Empreinte du fond refracte (derivees hors de tout branchement)
  vec2 fw = fwidth(px - shift);
  float aaRefract = max(max(fw.x, fw.y), aa);

  #ifdef OVERLAY
  vec4 layer = groundLayer(p);
  #else
  vec4 layer = vec4(0.0);
  #endif

  // Ombre neutre, halo du coloris (plus fort sous le bouton), bande saturee sous le bord bas
  vec2 unused;
  float shadowD = stadium(p - vec2(0.0, uShadowOffset), uHalf, unused);
  lay(layer, vec3(0.0), uShadow * (1.0 - smoothstep(-uShadowBlur, uShadowBlur, shadowD)));
  // Pointeur (survol) : il eclaire le verre et ravive le halo de son cote
  vec2 q = px - uPointer;
  float nearPointer = uHover * exp(-dot(q, q) / (2.0 * 90.0 * 90.0));
  float below = smoothstep(-uHalf.y, uHalf.y * 1.4, p.y);
  float halo = uHalo * exp(-max(d, 0.0) / uHaloSpread) * mix(0.7, 1.0, below) * (1.0 + 0.8 * nearPointer);
  #ifdef OVERLAY
  // Calque seul : le halo s'eteint avant les bords du quad (pas d'arete sur ce qui est dessous)
  vec2 toEdge = min(px - uQuad.xy, uQuad.xy + uQuad.zw - px);
  halo *= smoothstep(0.0, 24.0, min(toEdge.x, toEdge.y));
  #endif
  lay(layer, uAccent, clamp(halo, 0.0, 1.0));
  #ifdef OVERLAY
  // Pastille ronde : filet fin, seulement sous le bas (sinon un croissant)
  float bandMask = smoothstep(0.25, 0.95, outward.y);
  #else
  float bandMask = smoothstep(-0.15, 0.7, outward.y);
  #endif
  float band = smoothstep(-aa, aa, d) * exp(-max(d - uBandWidth, 0.0) / (uBandWidth * 0.8));
  lay(layer, uBandColor, clamp(uBand * bandMask * band, 0.0, 1.0));

  float inside = clamp(0.5 - d / aa, 0.0, 1.0);
  if (d < aa) {
    // Fond vu au travers : loupe vers le centre, une lecture par canal (dispersion), flou leger
    vec3 seen = vec3(
      backgroundColor(px - shift * (1.0 - uDispersion), aaRefract, uFrostBlur).r,
      backgroundColor(px - shift, aaRefract, uFrostBlur).g,
      backgroundColor(px - shift * (1.0 + uDispersion), aaRefract, uFrostBlur).b
    );
    #ifdef OVERLAY
    vec4 groundSeen = groundLayer(p - shift);
    seen = groundSeen.rgb + seen * (1.0 - groundSeen.a);
    #endif
    vec3 glass = mix(seen, uGlass, uFrost);
    // Teinte du coloris : plus soutenue en haut du plat et vers les deux bouts arrondis (la lumiere
    // du halo y traverse le plus de verre), eclaircie vers le bas
    float segment = max(uHalf.x - uHalf.y, 0.0);
    float rel = p.y / uHalf.y;
    float ends = clamp((abs(p.x) - segment + uHalf.y) / (2.0 * uHalf.y), 0.0, 1.0);
    float tint = uTint * (1.0 - 0.45 * rel) + uEdgeTint * ends * (1.0 - smoothstep(0.45, 0.95, abs(rel)));
    glass = mix(glass, uAccent, clamp(tint, 0.0, 1.0)) * (1.0 - uShade);
    // Lumiere du dessous : le bas du verre blanchit
    glass = mix(glass, vec3(1.0), uBottomLight * smoothstep(-0.1, 1.0, rel));

    // Reflets des biseaux : cote de la lumiere, plus faible a l'oppose
    // (haut : surtout sur les bouts arrondis, le plat ne renvoie que le filet)
    float bevelBand = exp(-pow((k - 0.5) / 0.32, 2.0));
    float facing = dot(outward, uLight);
    float spec = uSpecular * pow(max(facing, 0.0), 1.5) * (0.35 + 0.65 * abs(outward.x));
    spec += uSpecularLow * pow(max(-facing, 0.0), 1.5);
    spec *= bevelBand * (1.0 + uHoverRim * uHover);
    // Filet du bord, plus large du cote du pointeur
    float rimWidth = uRimWidth * (1.0 + 0.9 * nearPointer);
    float rim = smoothstep(0.0, aa, depth) * (1.0 - smoothstep(rimWidth, rimWidth + 1.5 * aa, depth));
    rim *= uRim * (1.0 + uHoverRim * uHover);
    // Eclats aux coins : sur le biseau, du cote de la lumiere et a l'oppose
    float inset = uHalf.y - 5.0;
    vec2 g1 = vec2(-segment, 0.0) + uLight * inset;
    vec2 g2 = vec2(segment, 0.0) - uLight * inset;
    float glint = exp(-dot(p - g1, p - g1) / 6.0) + 0.35 * exp(-dot(p - g1, p - g1) / 60.0);
    glint += 0.8 * (exp(-dot(p - g2, p - g2) / 5.0) + 0.3 * exp(-dot(p - g2, p - g2) / 50.0));
    // Lumiere teintee qui suit le pointeur dans le verre
    float glow = uHoverGlow * uHover * exp(-dot(q, q) / (2.0 * 48.0 * 48.0));
    glass = mix(glass, mix(uAccent, vec3(1.0), uGlowWhite), glow);

    glass = mix(glass, vec3(1.0), clamp(spec + rim + uGlint * glint, 0.0, 1.0));
    lay(layer, glass, inside);
  }

  // Anneau de focus clavier
  float ring = smoothstep(uFocusGap - aa, uFocusGap, d) * (1.0 - smoothstep(uFocusGap + uFocusWidth, uFocusGap + uFocusWidth + aa, d));
  lay(layer, uFocusColor, ring * uFocus);
  // Fondu (bouton : avec l'accroche quand la page quitte l'accueil ; pastille : apparition, versement)
  layer *= uFade;

  #ifdef OVERLAY
  gl_FragColor = vec4(toLinear(layer.rgb), layer.a);
  #else
  vec3 base = backgroundColor(px, aa, 0.0);
  gl_FragColor = vec4(toLinear(layer.rgb + base * (1.0 - layer.a)), 1.0);
  #endif
  #include <colorspace_fragment>
}`;
