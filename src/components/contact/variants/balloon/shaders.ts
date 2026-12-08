// Shaders de la variante "ballon" (ASCII uniquement, regle du projet).
// Latex : extension CSM d'un MeshPhysicalMaterial (deformations, reflets dessines, latex qui
// s'affine) ; fond rose : quad plein ecran qui se repand depuis le point d'explosion.

/** Uniforms du latex, partages par le vertex et le fragment. */
export const LATEX_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uWobble;
uniform float uDent;
uniform float uDeflate;
varying vec3 vViewN;
varying vec3 vLocal;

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
  csm_Position = p;
  vLocal = position;
  vViewN = normalize(normalMatrix * normal);
}`;

export const LATEX_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uThin;
uniform float uInflate;
uniform float uThinning;
uniform float uTranslucency;
uniform float uHighlight;
uniform float uRim;
uniform float uSelfLight;
uniform float uGlow;
uniform float uAlpha;
uniform float uTheme;
varying vec3 vViewN;
varying vec3 vLocal;

void main() {
  vec3 n = normalize(vViewN);
  // Le latex s'affine en gonflant : couleur plus claire
  vec3 base = mix(uColor, uThin, uInflate * uThinning);
  float facing = clamp(n.z, 0.0, 1.0);
  float fres = pow(1.0 - facing, 2.0);
  // Reflets du dessin : grande tache blanche en haut a gauche, petit point voisin
  float spot = smoothstep(0.9, 0.975, dot(n, normalize(vec3(-0.52, 0.6, 0.62))));
  float dot2 = smoothstep(0.985, 0.995, dot(n, normalize(vec3(-0.18, 0.36, 0.92))));
  // Lisere clair en bas a droite, juste a l'interieur du contour
  float edge = 1.0 - facing;
  float rim = smoothstep(0.5, 0.78, edge) * (1.0 - smoothstep(0.9, 0.99, edge));
  rim *= smoothstep(0.15, 0.75, dot(normalize(n.xy + 1e-4), normalize(vec2(0.72, -0.7))));
  // Noeud et col : latex plus epais, plus sombre
  float neck = smoothstep(-0.95, -1.2, vLocal.y);
  base = mix(base, uColor * 0.82, neck);
  csm_DiffuseColor = vec4(base, 1.0);
  vec3 light = mix(base, vec3(1.0), 0.6);
  csm_Emissive = vec3(1.0) * (spot * 0.95 + dot2 * 0.8) * uHighlight * (1.0 - neck)
    + light * rim * uRim
    + base * (uSelfLight + uGlow * 1.6);
  // Latex mince : un peu translucide au centre, opaque sur les bords (fresnel)
  float alpha = mix(1.0, 0.8 + fres * 0.2, uInflate * uTranslucency * (1.0 - neck));
  csm_DiffuseColor.a = alpha * uAlpha;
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
