import { BACKGROUND_GLSL } from './backgroundGlsl';

// Bouton « Explorer le lab » : le verre de la maquette rejoue tel quel. La carte relevee sur la maquette
// bleue (scripts/prepare-glass.mjs) donne pour chaque pixel du bouton et de son halo trois parts : g
// (lumiere gardee), alpha (part de l'accent), lambda (part du ton clair) ; ici
//   couleur = g x dessous - alpha x (dessous - accent) - lambda x (dessous - clair)
// avec l'accent et le ton clair du coloris courant (sur papier blanc : la maquette). Dessous : le fond
// autour, et dans la pilule le fond vu au travers (refracte par le biseau, une lecture par canal, adouci)
// : le verre reste transparent sur la trame et la trainee. Bouts arrondis a l'echelle (rayon), plat
// etire a la longueur du bouton. Survol : reflet du biseau qui suit le pointeur, lueur teintee sous lui,
// halo ravive de son cote. Anneau de focus clavier, fondu avec l'accroche. Mode sombre (uThemeDark) : les
// reflets de fenetre des bouts, blancs sur le papier blanc (la carte les confond avec la transparence), sont
// rajoutes (places comme ceux du repli CSS) ; 0 : rien ne change.

export const BUTTON_FS = /* glsl */ `
${BACKGROUND_GLSL}
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform sampler2D uGlassMap;
uniform vec4 uMapBox;
uniform vec4 uMapPill;
uniform vec3 uRangeLo;
uniform vec3 uRangeHi;
uniform float uMapReady;
uniform vec3 uAccent;
uniform vec3 uClear;
uniform float uInner;
uniform float uOuter;
uniform float uAbove;
uniform float uBelow;
uniform float uSee;
uniform float uBevel;
uniform float uRefract;
uniform float uDispersion;
uniform float uFrostBlur;
uniform float uHover;
uniform vec2 uLight;
uniform vec2 uPointer;
uniform float uSpecular;
uniform float uHoverGlow;
uniform float uGlowWhite;
uniform float uHoverRim;
uniform float uFocus;
uniform float uFocusGap;
uniform float uFocusWidth;
uniform vec3 uFocusColor;
uniform float uFade;
varying vec2 vPx;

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

  // Place dans la carte (px de la maquette) : bouts a l'echelle du rayon, plat etire
  float segment = max(uHalf.x - uHalf.y, 1e-3);
  float scale = uMapPill.z / max(uHalf.y, 1e-3);
  float ax = abs(p.x);
  float mx = ax <= segment ? ax * uMapPill.w / segment : uMapPill.w + (ax - segment) * scale;
  vec2 mapPx = vec2(uMapPill.x + (p.x < 0.0 ? -mx : mx), uMapPill.y + p.y * scale);
  vec2 uv = (mapPx - uMapBox.xy) / uMapBox.zw;
  vec3 parts = mix(uRangeLo, uRangeHi, texture2D(uGlassMap, uv).rgb);
  float onMap = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0) * uMapReady;
  parts = mix(vec3(1.0, 0.0, 0.0), parts, onMap);

  // Biseau en quart de cercle : refraction du fond vu au travers (derivees hors de tout branchement)
  float k = 1.0 - clamp(depth / uBevel, 0.0, 1.0);
  vec2 shift = outward * k * uRefract;
  vec2 fw = fwidth(px - shift);
  float aaRefract = max(max(fw.x, fw.y), aa);

  vec3 base = backgroundColor(px, aa, 0.0);
  float inside = clamp(0.5 - d / aa, 0.0, 1.0);
  vec3 under = base;
  if (d < aa) {
    vec3 seen = vec3(
      backgroundColor(px - shift * (1.0 - uDispersion), aaRefract, uFrostBlur).r,
      backgroundColor(px - shift, aaRefract, uFrostBlur).g,
      backgroundColor(px - shift * (1.0 + uDispersion), aaRefract, uFrostBlur).b
    );
    under = mix(base, mix(uPaper, seen, uSee), inside);
  }

  // Pointeur (survol) : halo ravive et lueur teintee de son cote
  vec2 q = px - uPointer;
  float nearPointer = uHover * exp(-dot(q, q) / (2.0 * 90.0 * 90.0));
  // Part du coloris : dans la pilule, autour (bande, halo proche), halo lointain au-dessus / au-dessous
  float far = smoothstep(3.0, 14.0, d);
  float halo = mix(uAbove, uBelow, smoothstep(-0.6, 0.6, p.y / uHalf.y));
  float share = mix(uOuter * mix(1.0, halo, far) * (1.0 + 0.6 * nearPointer), uInner, inside);
  vec3 glass = parts.x * under - parts.y * share * (under - uAccent) - parts.z * share * (under - uClear);

  // Survol : reflet du biseau du cote de la lumiere (tournee vers le pointeur), filet ravive
  float bevelBand = exp(-pow((k - 0.5) / 0.32, 2.0));
  float spec = uSpecular * uHover * pow(max(dot(outward, uLight), 0.0), 1.5) * bevelBand;
  float rim = smoothstep(0.0, aa, depth) * (1.0 - smoothstep(2.0, 2.0 + 1.5 * aa, depth));
  spec += uHoverRim * uHover * (0.35 + 0.65 * nearPointer) * rim;
  float glow = uHoverGlow * uHover * exp(-dot(q, q) / (2.0 * 48.0 * 48.0));
  glass = mix(glass, mix(uAccent, vec3(1.0), uGlowWhite), glow * inside);
  glass = mix(glass, vec3(1.0), clamp(spec * inside, 0.0, 1.0));

  // Mode sombre : reflets de fenetre dans les bouts (haut a gauche, bas a droite), eclats au bas
  if (uThemeDark > 0.0) {
    float hy = uHalf.y;
    vec2 wl = (p - vec2(-uHalf.x + 0.57 * hy, -0.4 * hy)) / (vec2(0.57, 0.34) * hy);
    vec2 wr = (p - vec2(uHalf.x - 0.51 * hy, 0.44 * hy)) / (vec2(0.46, 0.29) * hy);
    float win = 0.75 * (1.0 - smoothstep(0.0, 0.75, length(wl))) + 0.6 * (1.0 - smoothstep(0.0, 0.75, length(wr)));
    vec2 sl = p - vec2(-0.76 * uHalf.x, 0.76 * hy);
    vec2 sr = p - vec2(0.72 * uHalf.x, 0.8 * hy);
    float spark = 1.0 - smoothstep(0.6, 1.6, min(length(sl), length(sr)) / max(aa, 0.5));
    glass = mix(glass, vec3(1.0), clamp((win + 0.8 * spark) * inside * uThemeDark, 0.0, 1.0));
  }

  // Anneau de focus clavier
  float ring = smoothstep(uFocusGap - aa, uFocusGap, d) * (1.0 - smoothstep(uFocusGap + uFocusWidth, uFocusGap + uFocusWidth + aa, d));
  glass = mix(glass, uFocusColor, ring * uFocus);

  // Fondu avec l'accroche quand la page quitte l'accueil
  gl_FragColor = vec4(toLinear(clamp(mix(base, glass, uFade), 0.0, 1.0)), 1.0);
  #include <colorspace_fragment>
}`;
