// Surface libre du liquide en espace monde, partagée par le liquide, les bulles et la mousse :
// plan horizontal (pente = ballottement) + rides. Reste horizontale quand la fiole s'incline.

export const SURFACE_UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform float uSurfaceY;
uniform vec3 uCenter;
uniform vec2 uTilt;
uniform float uRipple;
`;

export const SURFACE_GLSL = /* glsl */ `
float surfaceHeight(vec2 xz) {
  vec2 d = xz - uCenter.xz;
  float h = uSurfaceY + dot(d, uTilt);
  h += uRipple * (
    sin(d.x * 23.0 + uTime * 3.3) * sin(d.y * 19.0 - uTime * 2.9)
    + 0.6 * sin((d.x + d.y) * 31.0 + uTime * 5.1)
    + 0.35 * sin(length(d) * 47.0 - uTime * 7.3)
  );
  return h;
}

vec3 surfaceNormal(vec2 xz) {
  const float e = 0.004;
  float hx = surfaceHeight(xz + vec2(e, 0.0)) - surfaceHeight(xz - vec2(e, 0.0));
  float hz = surfaceHeight(xz + vec2(0.0, e)) - surfaceHeight(xz - vec2(0.0, e));
  return normalize(vec3(-hx, 2.0 * e, -hz));
}
`;
