// Shaders de la variante "cartes" (ASCII uniquement, regle du projet). Cartes instanciees : flexion
// papier, ondulation en vol, coin corne (le dos s'entrevoit), coins arrondis decoupes, faces lues
// dans un atlas (recto par instance, verso commun), eclairage de carton laque et grain fin.

export const CARD_VERTEX = /* glsl */ `
attribute float aCell;
attribute float aBend;
attribute float aPeel;
attribute float aFlutter;
attribute float aAlpha;
attribute float aPhase;
uniform float uTime;
uniform vec2 uHalf;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vCell;
varying float vAlpha;

void main() {
  vec3 p = position;
  // Flexion : le carton se cintre autour de l'axe vertical
  p.z += aBend * (p.x * p.x - uHalf.x * uHalf.x * 0.33);
  float dzdx = 2.0 * aBend * p.x;
  // Ondulation en vol, plus forte vers le haut de la carte
  float along = (p.y + uHalf.y) / (2.0 * uHalf.y);
  float wave = sin(p.y * 4.2 + uTime * 9.0 + aPhase * 6.2831);
  p.z += wave * aFlutter * 0.1 * along;
  float dzdy = cos(p.y * 4.2 + uTime * 9.0 + aPhase * 6.2831) * 4.2 * aFlutter * 0.1 * along;
  vec3 n = normalize(vec3(-dzdx, -dzdy, 1.0));

  // Coin corne (en bas a droite) : le rabat tourne autour d'un pli perpendiculaire a la diagonale
  if (aPeel > 0.001) {
    vec2 corner = vec2(uHalf.x, -uHalf.y);
    vec2 dir = normalize(corner);
    float u = dot(p.xy, dir);
    float u0 = dot(corner, dir) - aPeel * 0.62;
    if (u > u0) {
      float d = u - u0;
      float ang = aPeel * 2.5;
      p.xy += dir * (u0 + d * cos(ang) - u);
      p.z += d * sin(ang);
      n = normalize(vec3(-dir * sin(ang), cos(ang)));
    }
  }

  vUv = uv;
  vCell = aCell;
  vAlpha = aAlpha;
  mat4 m = modelMatrix * instanceMatrix;
  vec4 mv = viewMatrix * m * vec4(p, 1.0);
  vViewPos = mv.xyz;
  vNormal = normalize(mat3(viewMatrix) * mat3(m) * n);
  gl_Position = projectionMatrix * mv;
}`;

export const CARD_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec2 uGrid;
uniform float uBackCell;
uniform float uRadius;
uniform float uAspect;
uniform float uTheme;
uniform vec3 uLight;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPos;
varying float vCell;
varying float vAlpha;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  // Coins arrondis (meme rayon que le filet dessine dans l atlas)
  vec2 q = vec2(vUv.x, vUv.y / uAspect);
  vec2 halfSize = vec2(0.5, 0.5 / uAspect);
  vec2 d = abs(q - halfSize) - (halfSize - uRadius);
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uRadius;
  float edge = fwidth(dist) * 1.2;
  float mask = 1.0 - smoothstep(-edge, edge, dist);
  float alpha = mask * vAlpha;
  if (alpha < 0.01) discard;

  bool front = gl_FrontFacing;
  float cell = front ? vCell : uBackCell;
  vec2 uv = vUv;
  if (!front) uv.x = 1.0 - uv.x;
  // Entiers en flottants : arrondis avant division (mod(4.0, 4.0) peut rendre 4.0 sur GPU)
  cell = floor(cell + 0.5);
  float row = floor((cell + 0.5) / uGrid.x);
  float col = cell - row * uGrid.x;
  vec2 atlasUv = vec2((col + uv.x) / uGrid.x, 1.0 - (row + 1.0 - uv.y) / uGrid.y);
  vec3 base = texture2D(uAtlas, atlasUv).rgb;

  // Grain du papier, tres fin
  float grain = hash(floor(vUv * vec2(420.0, 420.0 / uAspect))) - 0.5;
  base *= 1.0 + grain * 0.035;

  // Carton laque : diffus doux, reflet net qui file quand la carte tourne, bord en fresnel
  vec3 n = normalize(vNormal) * (front ? 1.0 : -1.0);
  vec3 v = normalize(-vViewPos);
  vec3 l = normalize(uLight);
  float diffuse = 0.74 + 0.26 * max(dot(n, l), 0.0);
  vec3 h = normalize(l + v);
  float spec = pow(max(dot(n, h), 0.0), 60.0) * 0.32;
  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  vec3 color = base * diffuse + vec3(spec) + fresnel * 0.06;
  // Nuit : le papier garde sa lumiere, un peu tamise
  color *= mix(1.0, 0.93, uTheme);
  gl_FragColor = vec4(color, alpha);
  #include <colorspace_fragment>
}`;

/** Confettis : losanges de papier qui papillonnent (lumiere selon l'orientation). */
export const CONFETTI_VERTEX = /* glsl */ `
varying vec3 vColor;
varying float vShade;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  vec3 n = normalize(mat3(viewMatrix) * mat3(m) * vec3(0.0, 0.0, 1.0));
  vShade = 0.55 + 0.45 * abs(n.z);
  #ifdef USE_INSTANCING_COLOR
    vColor = instanceColor;
  #else
    vColor = vec3(1.0);
  #endif
  gl_Position = projectionMatrix * viewMatrix * m * vec4(position, 1.0);
}`;

export const CONFETTI_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying vec3 vColor;
varying float vShade;
void main() {
  gl_FragColor = vec4(vColor * vShade, uAlpha);
  #include <colorspace_fragment>
}`;
