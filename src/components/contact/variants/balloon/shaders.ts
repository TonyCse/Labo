// Shaders de la variante "ballon" (ASCII uniquement, regle du projet).
// Latex : extension CSM d'un MeshPhysicalMaterial (deformations, reflets dessines, latex qui
// s'affine) ; fond rose : quad plein ecran qui se repand depuis le point d'explosion.

/** Uniforms du latex, partages par le vertex et le fragment. */
export const LATEX_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uWobble;
uniform float uDent;
uniform float uDeflate;
uniform float uTear;
varying vec3 vViewN;
varying vec3 vLocal;
varying float vTop;

void main() {
  vec3 p = position;
  float around = atan(p.z, p.x);
  // Jiggle : bosses lentes qui parcourent la surface
  float w = sin(p.y * 5.0 + uTime * 13.0) * 0.55 + sin(around * 3.0 - uTime * 9.0) * 0.45;
  p += normal * w * uWobble * 0.04;
  // Ballon degonfle : plis du latex dans le bas (pas aux poles : atan y est singulier)
  float wrinkle = sin(around * 9.0 + p.y * 5.0) * 0.5 + 0.5;
  float lower = smoothstep(-1.36, -1.1, p.y) * (1.0 - smoothstep(-0.7, 0.35, p.y));
  p -= normal * wrinkle * uDeflate * 0.07 * lower;
  // Creux sous la pointe de la punaise (pole haut)
  float d2 = dot(p.xz, p.xz);
  p.y -= uDent * exp(-d2 / 0.022) * smoothstep(0.55, 1.0, p.y);
  // Dechirure (T3) : partie du pole haut (la punaise), la levre restante s'enroule vers l'exterieur
  float top = acos(clamp(normalize(position).y, -1.0, 1.0)) / 3.14159265;
  if (uTear > 0.0) {
    float front = uTear * 1.15;
    float lip = 1.0 - smoothstep(front, front + 0.14, top);
    p += normal * lip * 0.24 - vec3(0.0, lip * 0.06, 0.0);
  }
  vTop = top;
  csm_Position = p;
  vLocal = position;
  vViewN = normalize(normalMatrix * normal);
}`;

export const LATEX_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uThin;
uniform float uInflate;
uniform float uThinning;
uniform float uPale;
uniform float uTransmission;
uniform float uThickness;
uniform float uRoughness;
uniform float uRoughNoise;
uniform float uWindow;
uniform vec3 uWindowDir;
uniform float uRim;
uniform float uSelfLight;
uniform float uGlow;
uniform float uAlpha;
uniform float uTheme;
uniform float uTear;
uniform float uSilhouette;
uniform vec4 uCards[7];
uniform vec2 uCardHalf;
varying vec3 vViewN;
varying vec3 vLocal;
varying float vTop;

float latexHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float latexNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(latexHash(i), latexHash(i + vec2(1.0, 0.0)), u.x), mix(latexHash(i + vec2(0.0, 1.0)), latexHash(i + vec2(1.0, 1.0)), u.x), u.y);
}

// Reflet net d'une fenetre a quatre carreaux (montants sombres) : direction du reflet r (repere vue)
// projetee sur le plan de la fenetre, centree sur uWindowDir.
float windowGlint(vec3 r) {
  vec3 w = normalize(uWindowDir);
  float toward = dot(r, w);
  vec3 ax = normalize(cross(vec3(0.0, 1.0, 0.0), w));
  vec3 ay = cross(w, ax);
  vec2 q = vec2(dot(r, ax), dot(r, ay)) / max(toward, 0.05);
  vec2 hs = vec2(0.3, 0.38);
  vec2 d = abs(q) - hs;
  float box = max(d.x, d.y);
  float aa = fwidth(box) * 1.2 + 0.002;
  float pane = 1.0 - smoothstep(-aa, aa, box);
  float bar = min(abs(q.x), abs(q.y));
  float ab = fwidth(bar) * 1.2 + 0.002;
  pane *= smoothstep(0.024 - ab, 0.024 + ab, bar);
  // Ciel plus clair en haut des carreaux
  return pane * step(0.0, toward) * (0.7 + 0.3 * clamp(q.y / hs.y, -1.0, 1.0));
}

void main() {
  bool outer = gl_FrontFacing;
  vec3 latexN = normalize(vViewN) * (outer ? 1.0 : -1.0);
  // vViewPosition (three) va de la surface vers la camera
  vec3 latexV = normalize(vViewPosition);
  float facing = clamp(dot(latexN, latexV), 0.0, 1.0);
  float fres = pow(1.0 - facing, 5.0);
  // Le latex s'affine en gonflant : couleur plus claire
  vec3 base = mix(uColor, uThin, uInflate * uThinning);
  // De face, la paroi mince teinte peu (three multiplie la lumiere transmise par cette couleur) ;
  // en incidence rasante, le trajet dans le latex la sature
  base = mix(base, vec3(1.0), uPale * smoothstep(0.2, 0.85, facing) * mix(0.6, 1.0, clamp(uInflate, 0.0, 1.0)));
  // Lisere clair en bas a droite (lumiere qui traverse le bord), juste a l'interieur du contour
  float edge = 1.0 - facing;
  float rim = smoothstep(0.5, 0.78, edge) * (1.0 - smoothstep(0.9, 0.99, edge));
  rim *= smoothstep(0.15, 0.75, dot(normalize(latexN.xy + 1e-4), normalize(vec2(0.72, -0.7))));
  rim *= outer ? 1.0 : 0.0;
  // Col (pres du noeud) : latex plus epais, plus sombre, moins transparent
  float neck = 1.0 - smoothstep(-1.2, -0.92, vLocal.y);
  base = mix(base, uColor * 0.72, neck);
  // T3 : le ballon etait rempli de cartes ; le latex aminci laisse deviner leurs silhouettes
  float cards = 0.0;
  if (uSilhouette > 0.0 && outer) {
    for (int i = 0; i < 7; i++) {
      vec4 c = uCards[i];
      vec2 d = vLocal.xy - c.xy;
      float cs = cos(c.z);
      float sn = sin(c.z);
      d = vec2(cs * d.x + sn * d.y, cs * d.y - sn * d.x);
      d.x /= max(c.w, 0.05);
      vec2 q = abs(d) - uCardHalf;
      float box = max(q.x, q.y);
      float fill = 1.0 - smoothstep(-0.012, 0.012, box);
      float outline = 1.0 - smoothstep(0.0, 0.016, abs(box + 0.012));
      cards = max(cards, fill * 0.55 + outline * 0.45);
    }
    cards *= uSilhouette * smoothstep(0.15, 0.6, facing) * (1.0 - neck);
    base = mix(base, base * 0.5 + vec3(0.03, 0.0, 0.04), cards * 0.45);
  }
  // Dechirure : dissolution bruitee depuis la punaise, lisere clair de latex etire
  if (uTear > 0.0) {
    float jag = latexNoise(vLocal.xz * 7.0 + vLocal.y * 3.0) - 0.5;
    float edgeT = vTop - uTear * 1.15 - jag * 0.12;
    if (edgeT < 0.0) discard;
    base = mix(base, uThin * 1.2, (1.0 - smoothstep(0.0, 0.035, edgeT)) * 0.75);
  }
  csm_DiffuseColor = vec4(base, uAlpha);
  // Transmission (rose de l'attenuation) : paroi mince au centre, trajet oblique plus long au bord,
  // latex epais au col et tant que le ballon est peu gonfle ; les cartes dedans arretent la lumiere
  float wall = mix(2.4, 1.0, clamp(uInflate, 0.0, 1.0)) * (1.0 + neck * 3.0);
  csm_Thickness = uThickness * wall / max(facing, 0.4);
  csm_Transmission = uTransmission * mix(0.7, 1.0, clamp(uInflate, 0.0, 1.0)) * (1.0 - neck * 0.85) * (1.0 - cards * 0.45);
  // Rugosite bruitee (latex jamais parfaitement lisse) sous un vernis net
  float grain = latexNoise(vLocal.xy * 7.0 + vLocal.z * 3.0) * 0.6 + latexNoise(vLocal.yz * 23.0) * 0.4;
  csm_Roughness = clamp(uRoughness + (grain - 0.5) * uRoughNoise, 0.02, 1.0);
  // Fenetre reflechie (vernis) : nette, plus vive en incidence rasante
  vec3 latexR = reflect(-latexV, latexN);
  float glint = windowGlint(latexR) * uWindow * mix(0.35, 1.0, fres) * (1.0 - neck * 0.7) * (outer ? 1.0 : 0.45);
  vec3 light = mix(base, vec3(1.0), 0.6);
  csm_Emissive = vec3(glint) + light * rim * uRim + base * (uSelfLight * (1.0 - cards * 0.5) + uGlow * 1.6);
}`;

/** Ombre portee discrete de la punaise sur le mur : capsule floue (aiguille fine, tete large). */
export const PIN_SHADOW_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const PIN_SHADOW_FS = /* glsl */ `
uniform float uOpacity;
uniform float uSoft;
varying vec2 vUv;
// Distance a un segment vertical (y de a a b, en x = 0), rayon qui grandit de ra a rb
float capsule(vec2 p, float a, float b, float ra, float rb) {
  float k = clamp((p.y - a) / (b - a), 0.0, 1.0);
  return length(vec2(p.x, p.y - mix(a, b, k))) - mix(ra, rb, k);
}
void main() {
  // Quad de 1 x 1.25 (unites de la punaise) : pointe en y = 0, tete vers y = 0.93
  vec2 p = vec2(vUv.x - 0.5, mix(-0.1, 1.15, vUv.y));
  float needle = capsule(p, 0.0, 0.46, 0.003, 0.011);
  float body = capsule(p, 0.46, 0.74, 0.07, 0.065);
  float head = capsule(p, 0.8, 0.86, 0.19, 0.19);
  float d = min(needle, min(body, head));
  float shade = 1.0 - smoothstep(-uSoft * 0.3, uSoft, d);
  gl_FragColor = vec4(vec3(0.12, 0.06, 0.1), shade * uOpacity);
  #include <colorspace_fragment>
}`;

export const BACKDROP_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  // Au fond (presque au plan lointain) : la punaise et la ficelle restent devant
  gl_Position = vec4(position.xy, 0.9999, 1.0);
}`;

/** Fond rose : disque qui s'etend depuis l'explosion (bord net, legerement ondule). */
export const BACKDROP_FS = /* glsl */ `
uniform vec3 uColor;
uniform vec2 uCenter;
uniform float uAspect;
uniform float uRadius;
uniform float uAlpha;
uniform float uTime;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - uCenter) * vec2(uAspect, 1.0);
  float a = atan(p.y, p.x);
  float wobble = 0.012 * sin(a * 7.0 + uTime * 1.3) + 0.008 * sin(a * 13.0 - uTime * 0.9);
  float r = length(p) * (1.0 + wobble);
  float fill = 1.0 - smoothstep(uRadius - 0.004, uRadius + 0.004, r);
  gl_FragColor = vec4(uColor, fill * uAlpha);
  #include <colorspace_fragment>
}`;
