// Quad du verre du bouton (buttonShader) : cale sur le bouton DOM, marges pour l'ombre et le halo, en px
// CSS (vPx). Les pastilles de la formule ont leur propre passe (canvas/glassLayer).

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
