// Shaders de la variante "cartes" (ASCII uniquement, regle du projet). Cartes instanciees, extension
// CSM d'un MeshPhysicalMaterial : carton epais (deux faces et une tranche teintee), flexion papier,
// ondulation en vol, coin corne, coins arrondis decoupes, faces lues dans un atlas (recto par instance,
// verso commun, images du jeu "52-Card Deck"), relief du dos (carte de normales du modele), grain
// toile en relief, vernis leger, encre des lettres mate et un peu marbree.

export const CARD_VERTEX = /* glsl */ `
attribute float aCell;
attribute float aBend;
attribute float aPeel;
attribute float aFlutter;
attribute float aAlpha;
attribute float aPhase;
attribute float aSide;
attribute float aEdge;
uniform float uTime;
uniform vec2 uHalf;
uniform float uThick;
varying vec2 vCardUv;
varying float vCell;
varying float vAlpha;
varying float vSide;
varying float vEdge;
varying vec3 vTanX;
varying vec3 vTanY;

void main() {
  vec3 p = vec3(position.xy, 0.0);
  // Flexion : le carton se cintre autour de l'axe vertical
  p.z += aBend * (p.x * p.x - uHalf.x * uHalf.x * 0.33);
  float dzdx = 2.0 * aBend * p.x;
  // Ondulation en vol, plus forte vers le haut de la carte
  float along = (p.y + uHalf.y) / (2.0 * uHalf.y);
  float ph = p.y * 4.2 + uTime * 9.0 + aPhase * 6.2831;
  p.z += sin(ph) * aFlutter * 0.1 * along;
  float dzdy = cos(ph) * 4.2 * aFlutter * 0.1 * along;
  vec3 n = normalize(vec3(-dzdx, -dzdy, 1.0));
  vec3 tx = normalize(vec3(1.0, 0.0, dzdx));
  vec3 ty = normalize(vec3(0.0, 1.0, dzdy));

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

  // Epaisseur : recto et verso de part et d'autre du feuillet, la tranche entre les deux
  p += n * aSide * uThick * 0.5;
  csm_Position = p;
  csm_Normal = aEdge > 0.5 ? normalize(vec3(normal.xy, 0.0)) : n * aSide;

  vCardUv = uv;
  vCell = aCell;
  vAlpha = aAlpha;
  vSide = aSide;
  vEdge = aEdge;
  // Axes de la carte dans le repere vue (grain du papier, relief de l'encre)
  mat3 toView = normalMatrix;
  #ifdef USE_INSTANCING
    toView = normalMatrix * mat3(instanceMatrix);
  #endif
  vTanX = normalize(toView * tx);
  vTanY = normalize(toView * ty);
}`;

export const CARD_FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform sampler2D uInk;
uniform sampler2D uBackNormal;
uniform float uBackRelief;
uniform vec2 uGrid;
uniform vec2 uTexel;
uniform float uBackCell;
uniform float uRadius;
uniform float uAspect;
uniform float uTheme;
uniform float uBlur;
uniform float uLinen;
uniform float uLinenScale;
uniform float uPaperRough;
uniform float uInkRough;
uniform float uVarnish;
uniform float uSelfLight;
uniform vec3 uEdgeColor;
varying vec2 vCardUv;
varying float vCell;
varying float vAlpha;
varying float vSide;
varying float vEdge;
varying vec3 vTanX;
varying vec3 vTanY;

float cardHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float cardNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(cardHash(i), cardHash(i + vec2(1.0, 0.0)), u.x), mix(cardHash(i + vec2(0.0, 1.0)), cardHash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  float alpha = vAlpha;
  vec3 base = uEdgeColor;
  float ink = 0.0;
  vec2 bump = vec2(0.0);
  if (vEdge < 0.5) {
    // Coins arrondis (meme rayon que la tranche)
    vec2 q = vec2(vCardUv.x, vCardUv.y / uAspect);
    vec2 halfSize = vec2(0.5, 0.5 / uAspect);
    vec2 d = abs(q - halfSize) - (halfSize - uRadius);
    float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - uRadius;
    float edge = fwidth(dist) * 1.2;
    alpha *= 1.0 - smoothstep(-edge, edge, dist);

    bool front = vSide > 0.0;
    float cell = front ? vCell : uBackCell;
    vec2 uv = vCardUv;
    if (!front) uv.x = 1.0 - uv.x;
    // Entiers en flottants : arrondis avant division (mod(4.0, 4.0) peut rendre 4.0 sur GPU)
    cell = floor(cell + 0.5);
    float row = floor((cell + 0.5) / uGrid.x);
    float col = cell - row * uGrid.x;
    vec2 atlasUv = vec2((col + uv.x) / uGrid.x, 1.0 - (row + 1.0 - uv.y) / uGrid.y);
    base = texture2D(uAtlas, atlasUv, uBlur).rgb;

    // Encre des lettres : masque, relief de ses bords, marbrure (encre epaisse, mate)
    ink = texture2D(uInk, atlasUv, uBlur).r;
    if (front) {
      float ix = texture2D(uInk, atlasUv + vec2(uTexel.x, 0.0), uBlur).r - texture2D(uInk, atlasUv - vec2(uTexel.x, 0.0), uBlur).r;
      float iy = texture2D(uInk, atlasUv + vec2(0.0, uTexel.y), uBlur).r - texture2D(uInk, atlasUv - vec2(0.0, uTexel.y), uBlur).r;
      bump -= vec2(ix, iy) * 0.35;
      float mottle = cardNoise(vCardUv * vec2(90.0, 90.0 / uAspect)) * 0.6 + cardNoise(vCardUv * vec2(260.0, 260.0 / uAspect)) * 0.4;
      base += ink * (mottle - 0.5) * 0.05;
    } else {
      ink = 0.0;
      // Relief du dos : normales du modele (x vers +u, y vers +v de l'image source, v vers le bas ;
      // lue sans retournement, v = uv.y comme sur le maillage d'origine). Au verso, +u = -x de la carte.
      vec3 nb = texture2D(uBackNormal, uv, uBlur).xyz * 2.0 - 1.0;
      bump += vec2(nb.x, -nb.y) / max(nb.z, 0.35) * uBackRelief;
    }

    // Grain toile (fini des cartes de jeu) : fines cotes croisees, estompees quand elles passent sous le pixel
    vec2 g = vCardUv * vec2(uLinenScale, uLinenScale / uAspect) * 6.2831;
    float jx = cardNoise(vCardUv * vec2(40.0, 40.0 / uAspect)) * 1.6;
    float jy = cardNoise(vCardUv.yx * vec2(40.0 / uAspect, 40.0)) * 1.6;
    float fade = 1.0 - smoothstep(0.25, 0.55, max(fwidth(g.x), fwidth(g.y)) / 6.2831);
    float rx = sin(g.x + jy);
    float ry = sin(g.y + jx);
    bump += vec2(cos(g.x + jy) * (0.6 + 0.4 * ry * ry), cos(g.y + jx) * (0.6 + 0.4 * rx * rx)) * uLinen * fade * (1.0 - ink * 0.7);
  }
  if (alpha < 0.01) discard;

  csm_DiffuseColor = vec4(base, alpha);
  csm_FragNormal = normalize(csm_FragNormal + (vTanX * bump.x + vTanY * bump.y) * (vSide > 0.0 ? 1.0 : -1.0));
  csm_Roughness = mix(uPaperRough, uInkRough, ink);
  csm_Clearcoat = uVarnish * (1.0 - ink * 0.85) * (1.0 - vEdge);
  csm_ClearcoatRoughness = 0.24;
  // Le papier garde sa blancheur sous l'eclairage du studio ; la nuit, un peu tamise
  csm_Emissive = base * uSelfLight * mix(1.0, 0.6, uTheme);
}`;

/** Ombres douces : rectangle arrondi flou (ombre portee d'une carte, ou tache au sol). */
export const SHADOW_VERTEX = /* glsl */ `
attribute float aOpacity;
attribute float aSoft;
varying vec2 vUv;
varying float vOpacity;
varying float vSoft;
varying vec2 vScale;
void main() {
  vUv = uv;
  vOpacity = aOpacity;
  vSoft = aSoft;
  vScale = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
}`;

export const SHADOW_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vOpacity;
varying float vSoft;
varying vec2 vScale;
void main() {
  // Quad agrandi de la marge de flou : la forme occupe le centre
  vec2 size = vScale;
  vec2 p = (vUv - 0.5) * size;
  vec2 halfSize = size * 0.5 - vSoft;
  float r = min(halfSize.x, halfSize.y) * 0.25;
  vec2 d = abs(p) - (halfSize - r);
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
  float shade = 1.0 - smoothstep(-vSoft, vSoft, dist);
  if (shade * vOpacity < 0.003) discard;
  gl_FragColor = vec4(uColor, shade * shade * vOpacity);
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
