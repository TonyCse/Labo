import { BACKGROUND_GLSL } from './backgroundGlsl';

// Fond de /bizarre : quad plein ecran qui evalue la fonction partagee du fond (backgroundGlsl.ts).

export { FULLSCREEN_VS as DOT_VS } from './backgroundGlsl';

export const DOT_FS = /* glsl */ `
${BACKGROUND_GLSL}
varying vec2 vUv;

void main() {
  // Zoom de la fin (identite sinon) : point de la scene vu par ce pixel
  vec2 px = uZoom.xy + vec2(vUv.x, 1.0 - vUv.y) * uView * uZoom.z;
  float aa = max(max(fwidth(px.x), fwidth(px.y)), 1e-4);
  gl_FragColor = vec4(toLinear(backgroundColor(px, aa, 0.0)), 1.0);
  #include <colorspace_fragment>
}`;
