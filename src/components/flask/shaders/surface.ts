// Surface libre du liquide en espace monde, partagée par le liquide, les bulles et la mousse :
// plan horizontal (pente = ballottement) + houle lente (grandes vagues) + rides. Reste horizontale
// quand la fiole s'incline.

export const SURFACE_UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform float uSurfaceY;
uniform vec3 uCenter;
uniform vec2 uTilt;
uniform float uRipple;
uniform float uSwell;
`;

export const SURFACE_GLSL = /* glsl */ `
// Vague a cretes pointues (profil exp-sinus), moyenne nulle, amplitude ~1
float sharpWave(float x) {
  return (exp(sin(x) - 1.0) - 0.466) * 1.5;
}

float surfaceHeight(vec2 xz) {
  vec2 d = xz - uCenter.xz;
  float h = uSurfaceY + dot(d, uTilt);
  // Houle : trois trains de grandes vagues lents, cretes surtout paralleles a l'ecran
  // (vues en rasant, elles se lisent comme des lignes ondulees)
  h += uSwell * (
    sharpWave(d.x * 3.0 + d.y * 14.0 + uTime * 1.2)
    + 0.6 * sharpWave(-d.x * 6.0 + d.y * 10.0 + uTime * 0.9 + 1.7)
    + 0.35 * sharpWave(d.x * 12.0 + d.y * 5.0 - uTime * 1.5 + 0.6)
  ) * 0.5128;
  h += uRipple * (
    sin(d.x * 23.0 + uTime * 3.3) * sin(d.y * 19.0 - uTime * 2.9)
    + 0.6 * sin((d.x + d.y) * 31.0 + uTime * 5.1)
    + 0.35 * sin(length(d) * 47.0 - uTime * 7.3)
  );
  return h;
}

// Ecart maximal de la surface a son plan moyen
float surfaceAmplitude() {
  return uSwell * 1.3 + uRipple * 1.95;
}

vec3 surfaceNormal(vec2 xz) {
  const float e = 0.004;
  float hx = surfaceHeight(xz + vec2(e, 0.0)) - surfaceHeight(xz - vec2(e, 0.0));
  float hz = surfaceHeight(xz + vec2(0.0, e)) - surfaceHeight(xz - vec2(0.0, e));
  return normalize(vec3(-hx, 2.0 * e, -hz));
}
`;
