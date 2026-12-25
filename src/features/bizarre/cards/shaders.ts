import { CLIP_GLSL, STUDIO_GLSL } from '../balloon/shaders';
import { CARD_CORNER, HI_GRID, LO_GRID } from './deck';

// Cartes du contact (`canvas/Cards.tsx`), dessinees avec la camera du ballon (meme profondeur que les
// lambeaux). Carte de bristol pellicule : faces lues dans les atlas (`deck.ts`, faces en couleur, dos en
// masque encre de la teinte du ballon), papier eclaire par le studio (fenetre en haut a gauche, haut clair,
// bas plus sombre), vernis brillant qui reflete les fenetres du studio (Fresnel : miroir en incidence
// rasante), grain toile en relief dans le reflet, tranche blanche a ame grise. Ombres des cartes du mot les
// unes sur les autres (projection vers la lumiere des ombres, penombre selon l'ecart). Profondeur de champ :
// rayon de flou par carte (px CSS) : la carte s'etend d'autant, son bord et ses faces se floutent (mip
// + prises en disque). Sortie premultipliee (cartes triees du plus loin au plus pres). ASCII uniquement.

const f = (x: number) => x.toFixed(5);

/** Ombre des cartes du mot : nombre de cartes (uniforms en tableaux). */
export const LETTERS = 7;

const COMMON = /* glsl */ `
uniform vec3 uSize;
const float CORNER = ${f(CARD_CORNER)};
float cardSdf(vec2 p) {
  float r = CORNER * uSize.x;
  vec2 d = abs(p) - (uSize.xy * 0.5 - r);
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}
vec3 qrot(vec4 q, vec3 v) {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}`;

export const CARD_VS = /* glsl */ `
${CLIP_GLSL}
${COMMON}
attribute vec2 aUV;
attribute float aSide;
attribute vec3 aEdge;
attribute vec3 iPos;
attribute vec4 iQuat;
attribute vec2 iBend;
attribute vec4 iData;
uniform vec3 uCamPos;
uniform float uPxScale;
varying vec2 vLocal;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vData;
varying float vSide;
varying float vEdgeZ;
void main() {
  vData = iData;
  vSide = aSide;
  vEdgeZ = aEdge.z;
  if (iData.z <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec2 local = (aUV - 0.5) * uSize.xy;
  float dist = max(length(iPos - uCamPos), 0.01);
  // Flou : rayon (px) ramene en unites a la distance de la carte ; la carte s'etend d'autant
  float blurW = max(iData.y, 1.0) * dist / uPxScale;
  float z;
  vec3 n;
  if (aSide != 0.0) {
    local += sign(local) * blurW * 1.5;
    z = aSide * uSize.z * 0.5;
  } else {
    // Tranche : cachee des que la carte est floue (le bord flou la remplace)
    if (iData.y > 2.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    z = aEdge.z * uSize.z * 0.5;
  }
  // Pliure : deux courbures (le long de la largeur, de la hauteur)
  float zb = 0.5 * iBend.x * local.x * local.x + 0.5 * iBend.y * local.y * local.y;
  vec3 p = vec3(local, z + zb);
  if (aSide != 0.0) n = aSide * normalize(vec3(-iBend.x * local.x, -iBend.y * local.y, 1.0));
  else n = normalize(vec3(aEdge.xy, 0.0));
  vec3 world = iPos + qrot(iQuat, p);
  vLocal = local;
  vWorld = world;
  vNormal = qrot(iQuat, n);
  gl_Position = balloonClip(world);
}`;

export const CARD_FS = /* glsl */ `
${STUDIO_GLSL}
${COMMON}
uniform mat4 uViewM;
uniform vec3 uCamPos;
uniform sampler2D uHi;
uniform sampler2D uLo;
uniform vec2 uHiSize;
uniform vec2 uLoSize;
uniform vec3 uPaper;
uniform vec3 uInk;
uniform vec3 uShadowL;
uniform float uGloss;
uniform float uLinen;
uniform float uOcclude;
uniform vec4 uKeyPos;
uniform mat4 uLetterInv[${LETTERS}];
uniform float uLetterOn[${LETTERS}];
varying vec2 vLocal;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec4 vData;
varying float vSide;
varying float vEdgeZ;

const vec2 HI_GRID = vec2(${f(HI_GRID.cols)}, ${f(HI_GRID.rows)});
const vec2 LO_GRID = vec2(${f(LO_GRID.cols)}, ${f(LO_GRID.rows)});
const float BACK_CELL = ${f(HI_GRID.back)};

vec2 cellUv(float cell, vec2 grid, vec2 uv) {
  float c = floor(cell + 0.5);
  float col = c - grid.x * floor((c + 0.5) / grid.x);
  float row = floor((c + 0.5) / grid.x);
  return (vec2(col, row) + vec2(uv.x, 1.0 - uv.y)) / grid;
}

// Lecture floue : disque de 7 prises au niveau de mip du rayon
vec4 readBlur(sampler2D tex, vec2 uvA, vec2 cellMin, vec2 cellMax, float radiusUv, float lod) {
  vec4 acc = textureLod(tex, clamp(uvA, cellMin, cellMax), lod);
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0472 + 0.5;
    vec2 o = vec2(cos(a), sin(a)) * radiusUv * 0.75;
    acc += textureLod(tex, clamp(uvA + o, cellMin, cellMax), lod);
  }
  return acc / 7.0;
}

// Ombre d'une carte du mot j sur le point p (monde) : projection vers la lumiere, penombre selon l'ecart
float letterShadow(vec3 p, int self) {
  float lit = 1.0;
  for (int j = 0; j < ${LETTERS}; j++) {
    if (j == self || uLetterOn[j] < 0.5) continue;
    vec3 q = (uLetterInv[j] * vec4(p, 1.0)).xyz;
    vec3 l = mat3(uLetterInv[j]) * uShadowL;
    if (q.z > -0.0005 || l.z < 0.05) continue;
    float t = -q.z / l.z;
    vec2 hit = q.xy + l.xy * t;
    float pen = 0.002 + 0.22 * t * l.z;
    float d = cardSdf(hit);
    float occ = 1.0 - smoothstep(-pen, pen, d);
    // Creux tout contre le bord de la carte du dessus
    float crease = (1.0 - smoothstep(0.0, 0.006 + 0.5 * (-q.z), abs(cardSdf(q.xy)))) * (1.0 - smoothstep(0.0, 0.08, -q.z));
    lit *= 1.0 - uOcclude * (0.5 * occ + 0.22 * crease * (1.0 - occ));
  }
  return lit;
}

void main() {
  // Derivees avant tout branchement : taille du pixel sur la carte, relief du grain toile (efface quand ses
  // mailles passent sous 3 px)
  vec2 dl = fwidth(vLocal);
  float pxLocal = max(max(dl.x, dl.y), 1e-5);
  vec3 dpx = dFdx(vWorld);
  vec3 dpy = dFdy(vWorld);
  vec2 weave = (vLocal / uSize.x) * 140.0;
  float linenFade = smoothstep(2.0, 4.0, (uSize.x / 140.0) / pxLocal) * uLinen;
  float bump = 2.4e-5 * linenFade * (sin(weave.x * 6.2832) * (0.7 + 0.3 * sin(weave.y * 3.1416)) + sin(weave.y * 6.2832) * (0.7 + 0.3 * sin(weave.x * 3.1416)));
  vec2 dh = vec2(dFdx(bump), dFdy(bump));
  float blurPx = vData.y;
  float alpha = vData.z;
  bool isBack = vSide < -0.5;
  bool isEdge = abs(vSide) < 0.5;
  bool letter = vData.w > -0.5;

  // Bord arrondi (flou : penombre du rayon de flou)
  float sd = cardSdf(vLocal);
  float soft = max(pxLocal * 0.75, blurPx * pxLocal);
  float shape = isEdge ? 1.0 : 1.0 - smoothstep(-soft, soft, sd);
  alpha *= shape;
  if (alpha < 0.003) discard;

  vec2 uv = clamp(vLocal / uSize.xy + 0.5, 0.0, 1.0);
  vec3 albedo;
  if (isEdge) {
    // Tranche : papier blanc, ame grise au milieu
    float core = exp(-pow(vEdgeZ / 0.3, 2.0));
    albedo = uPaper * 0.9 * (1.0 - 0.45 * core);
  } else {
    vec2 uvCard = isBack ? vec2(1.0 - uv.x, uv.y) : uv;
    float cell = isBack ? BACK_CELL : vData.x;
    bool hi = isBack || letter;
    vec2 grid = hi ? HI_GRID : LO_GRID;
    vec2 texSize = hi ? uHiSize : uLoSize;
    vec2 uvA = cellUv(cell, grid, uvCard);
    vec2 cellMin = cellUv(cell, grid, vec2(0.0, 1.0)) + 1.5 / texSize;
    vec2 cellMax = cellUv(cell, grid, vec2(1.0, 0.0)) - 1.5 / texSize;
    // Texels par px a l'ecran, puis niveau de mip (net : derivees, flou : rayon)
    float texPerLocal = texSize.x / (grid.x * uSize.x);
    float texPx = pxLocal * texPerLocal;
    vec4 t;
    if (blurPx < 0.75) {
      float lod = log2(max(texPx, 1e-3)) - 0.35;
      t = hi ? textureLod(uHi, uvA, lod) : textureLod(uLo, uvA, lod);
    } else {
      float radiusTex = blurPx * texPx;
      float lod = log2(max(radiusTex * 0.55, texPx));
      float radiusUv = radiusTex / texSize.x;
      t = hi ? readBlur(uHi, uvA, cellMin, cellMax, radiusUv, lod) : readBlur(uLo, uvA, cellMin, cellMax, radiusUv, lod);
    }
    albedo = isBack ? mix(uPaper, uInk, t.r) : t.rgb;
  }

  // Normale (pliure, cote vu)
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  if (dot(N, V) < 0.0 && !isEdge) N = -N;
  vec3 nv = normalize(mat3(uViewM) * N);
  vec3 vv = normalize(mat3(uViewM) * V);

  // Eclairage du papier : ciel du studio (haut clair, bas plus sombre) et fenetre, source proche (vue) :
  // les cartes pres de la fenetre sont un peu plus claires
  vec3 pv = (uViewM * vec4(vWorld, 1.0)).xyz;
  vec3 toKey = uKeyPos.xyz - pv;
  float keyDist = length(toKey);
  float key = max(dot(nv, toKey / keyDist), 0.0) * clamp(uKeyPos.w / keyDist, 0.7, 1.35);
  float irr = 0.6 + 0.22 * nv.y + 0.78 * key;
  float lit = letter && !isEdge ? letterShadow(vWorld, int(vData.w + 0.5)) : 1.0;
  vec3 col = albedo * irr * lit;

  // Vernis : grain toile en relief (bosselage par derivees), reflet du studio, Fresnel
  vec3 ns = nv;
  if (!isEdge) {
    vec3 r1 = cross(dpy, N);
    vec3 r2 = cross(N, dpx);
    float det = dot(dpx, r1);
    vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
    ns = normalize(mat3(uViewM) * normalize(abs(det) * N - grad));
  }
  vec3 r = reflect(-vv, ns);
  float c = clamp(dot(ns, vv), 0.0, 1.0);
  float F = 0.04 + 0.96 * pow(1.0 - c, 5.0);
  vec3 env = mix(studio(r, 0.03), studio(r, 0.16), 0.55);
  // Cote de l'objectif sombre (drapeaux noirs) : de face, l'encre reste noire ; penchee, la carte prend les
  // fenetres
  env *= mix(1.0, 0.18, smoothstep(0.25, 0.85, r.z));
  vec3 h = normalize(KEY + vv);
  // Eclat de la fenetre, et lustre large du vernis (degrade doux vers la fenetre)
  vec3 hk = normalize(toKey / keyDist + vv);
  float spot = pow(max(dot(ns, h), 0.0), 90.0) * 0.35 * key + pow(max(dot(ns, hk), 0.0), 9.0) * 0.07;
  col += (F * env + spot) * uGloss * mix(0.7, 1.0, lit);

  gl_FragColor = vec4(shoulder(col), alpha);
  #include <colorspace_fragment>
  gl_FragColor.rgb *= gl_FragColor.a;
}`;

/**
 * Ombre portee sur le papier : coins de la carte projetes vers la lumiere des ombres sur le plan du papier
 * (perpendiculaire au regard, `uPaperPlane` : normale (vers le fond), distance a la camera) ; penombre
 * selon l'ecart, plus pale de loin. Facteur multiplie (DstColor, Zero), ecrit tel quel.
 */
export const CARD_SHADOW_VS = /* glsl */ `
${CLIP_GLSL}
${COMMON}
attribute vec2 aCorner;
attribute vec3 iPos;
attribute vec4 iQuat;
attribute vec2 iBend;
attribute vec4 iData;
uniform vec3 uCamPos;
uniform vec3 uShadowL;
uniform vec4 uPaperPlane;
uniform float uShadow;
varying vec2 vLocal;
varying float vPen;
varying float vStrength;
void main() {
  vec3 F = uPaperPlane.xyz;
  float gap = uPaperPlane.w - dot(iPos - uCamPos, F);
  float lf = dot(uShadowL, F);
  if (iData.z <= 0.0 || gap <= 0.0 || lf > -0.05) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float travel = gap / -lf;
  float pen = 0.012 + 0.22 * travel;
  vStrength = uShadow * iData.z * exp(-gap / 0.9) * (1.0 - smoothstep(4.0, 12.0, iData.y));
  vec2 local = aCorner * (uSize.xy * 0.5 + pen * 1.6);
  vec3 p = iPos + qrot(iQuat, vec3(local, 0.0));
  // Vers le papier le long de la lumiere
  float t = (uPaperPlane.w - dot(p - uCamPos, F)) / -lf;
  vec3 onPaper = p - uShadowL * t;
  vLocal = local;
  vPen = pen;
  gl_Position = balloonClip(onPaper);
}`;

export const CARD_SHADOW_FS = /* glsl */ `
${COMMON}
uniform vec3 uShadowTint;
varying vec2 vLocal;
varying float vPen;
varying float vStrength;
void main() {
  float d = cardSdf(vLocal);
  float occ = 1.0 - smoothstep(-vPen, vPen, d);
  float a = vStrength * occ;
  if (a < 0.002) discard;
  gl_FragColor = vec4(mix(vec3(1.0), uShadowTint, a), 1.0);
}`;
