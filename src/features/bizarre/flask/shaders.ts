import { BACKGROUND_GLSL } from '../canvas/backgroundGlsl';

// Fiole de /bizarre, en trois couches sur la même géométrie (le modèle 3D) :
// - corps (opaque, écrit la profondeur) : ce qu'on voit au travers du verre. Le fond (points, mot)
//   est recalculé là où le regard le rencontre : réduit et décalé dans la partie vide du ballon (comme
//   la maquette, où les lettres paraissent plus petites), voilé de buée ; le liquide (surface
//   horizontale du monde) est teint par les trois tons du coloris ; bords du verre (ballon, col,
//   lèvre) dessinés en profils relevés sur la maquette (filets, liserés, reflets des fenêtres) ;
// - bulles (FlaskBubbles) ;
// - surface (mélange prémultiplié, profondeur égale) : reflets du studio (Fresnel).
// Couleurs en sRGB (mélanges « comme sur la maquette »), écrites telles quelles (canvas `flat`, sans
// composer). ASCII uniquement dans les shaders.

export const FLASK_VS = /* glsl */ `
varying vec3 vLocal;
varying vec3 vNormalView;
varying vec3 vView;
void main() {
  vLocal = position;
  vNormalView = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

/** Projection écran, mot, fond vu au travers : partagés par le corps et les bulles. */
export const BACKDROP_GLSL = /* glsl */ `
${BACKGROUND_GLSL}
#ifndef WORD_TAPS
#define WORD_TAPS 12
#endif
uniform mat4 uProj;
// Atlas des mots ; deux mots a l'ecran au plus (l'un part, l'autre arrive) : rectangle a l'ecran (px)
// et case dans l'atlas (UV) de chacun
uniform sampler2D uWord;
uniform vec4 uWordRect;
uniform vec4 uWordUv;
uniform float uWordOn;
uniform vec4 uWordRect2;
uniform vec4 uWordUv2;
uniform float uWordOn2;

vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

// Point de l'espace de vue -> px CSS (origine en haut a gauche)
vec2 projectPx(vec3 p) {
  vec4 c = uProj * vec4(p, 1.0);
  vec2 ndc = c.xy / c.w;
  return vec2((ndc.x * 0.5 + 0.5) * uView.x, (0.5 - ndc.y * 0.5) * uView.y);
}

// Case d'un mot de l'atlas (lineaire, alpha droit) -> premultipliee ; lecture sans gradient (pas de
// mipmaps) : aucune instruction de derivee dans les boucles de flou
vec4 slotTap(vec2 px, vec4 rect, vec4 cell) {
  vec2 uv = vec2((px.x - rect.x) / rect.z, 1.0 - (px.y - rect.y) / rect.w);
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  vec4 t = texture2DLodEXT(uWord, cell.xy + uv * cell.zw, 0.0);
  return vec4(t.rgb * t.a, t.a);
}

// Mots au point px (premultiplies ; les deux ne se recouvrent jamais)
vec4 wordTap(vec2 px) {
  vec4 w = slotTap(px, uWordRect, uWordUv);
  if (uWordOn2 > 0.5) w += slotTap(px, uWordRect2, uWordUv2) * (1.0 - w.a);
  return w;
}

// Fond (points) + mots au point px, sRGB ; soft : flou (px)
vec3 backdrop(vec2 px, float aa, float soft) {
  vec3 bg = backgroundColor(px, aa, soft);
  if (uWordOn < 0.5) return bg;
  vec4 w = vec4(0.0);
  if (soft < 0.75) {
    w = wordTap(px);
  } else {
    for (int i = 0; i < WORD_TAPS; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / float(WORD_TAPS)) * soft;
      float a = fi * 2.39996;
      w += wordTap(px + r * vec2(cos(a), sin(a)));
    }
    w /= float(WORD_TAPS);
  }
  if (w.a <= 0.0) return bg;
  return mix(bg, toSrgb(w.rgb / w.a), w.a);
}
`;

export const FLASK_BODY_FS = /* glsl */ `
${BACKDROP_GLSL}
uniform vec3 uCamLocal;
uniform vec3 uUpLocal;
uniform float uLevel;
uniform float uInnerR;
uniform float uOuterR;
uniform float uNeckR;
uniform vec2 uNeckY;
uniform float uNeckBase;
uniform float uLipY;
uniform vec2 uNeckPerp;
uniform vec2 uBallPx;
uniform float uBallRpx;
uniform vec2 uAirScale;
uniform vec2 uAirShift;
uniform float uAirCurve;
uniform float uEdgeWarp;
uniform float uDispersion;
uniform vec3 uFogColor;
uniform float uFog;
uniform float uFogLow;
uniform float uFogSide;
uniform float uFogBlur;
uniform vec3 uRingColor;
uniform float uRing;
uniform float uArcs;
uniform vec3 uNeckGray;
uniform float uNeckFog;
uniform float uNeckRefract;
uniform float uStreaks;
uniform float uEdgeLine;
uniform float uBandTint;
uniform float uBandLine;
uniform vec3 uAccent;
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uLight;
uniform float uDeep;
uniform vec4 uRamp;
uniform float uWhiten;
uniform float uSide;
uniform float uSideWhite;
uniform float uEdgeDark;
uniform float uSee;
uniform float uLens;
uniform float uLensBlur;

varying vec3 vLocal;
varying vec3 vNormalView;
varying vec3 vView;

const vec2 NONE = vec2(1e9, -1e9);

vec2 sphereHit(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return NONE;
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

// Interieur du col : cylindre d'axe y, borne a la tranche uNeckY
vec2 neckHit(vec3 ro, vec3 rd) {
  float a = dot(rd.xz, rd.xz);
  if (a < 1e-8) return NONE;
  float b = dot(ro.xz, rd.xz);
  float c = dot(ro.xz, ro.xz) - uNeckR * uNeckR;
  float h = b * b - a * c;
  if (h < 0.0) return NONE;
  h = sqrt(h);
  vec2 t = vec2(-b - h, -b + h) / a;
  if (abs(rd.y) > 1e-6) {
    float ta = (uNeckY.x - ro.y) / rd.y;
    float tb = (uNeckY.y - ro.y) / rd.y;
    t = vec2(max(t.x, min(ta, tb)), min(t.y, max(ta, tb)));
  } else if (ro.y < uNeckY.x || ro.y > uNeckY.y) {
    return NONE;
  }
  return t;
}

float span(vec2 i) {
  return max(i.y - i.x, 0.0);
}

float overlapLen(vec2 a, vec2 b) {
  return max(min(a.y, b.y) - max(a.x, b.x), 0.0);
}

// Partie d'un intervalle sous la surface du liquide (s0 + t sd < 0)
vec2 belowLevel(vec2 i, float s0, float sd) {
  if (abs(sd) < 1e-6) return s0 < 0.0 ? i : NONE;
  float tc = -s0 / sd;
  return sd > 0.0 ? vec2(i.x, min(i.y, tc)) : vec2(max(i.x, tc), i.y);
}

// Bande [a, b] aux bords adoucis de s
float pulse(float x, float a, float b, float s) {
  return smoothstep(a - s, a + s, x) * (1.0 - smoothstep(b - s, b + s, x));
}

// Arc (reflet d'une fenetre contre la paroi) : angles a.xy (degres), rayons a.zw, effile aux bouts
float arc(float rho, float phi, vec4 a, float s) {
  float k = clamp((phi - a.x) / (a.y - a.x), 0.0, 1.0);
  float taper = sqrt(max(sin(3.14159265 * k), 0.0));
  float mid = 0.5 * (a.z + a.w);
  float half_ = 0.5 * (a.w - a.z) * taper;
  return pulse(rho, mid - half_, mid + half_, s) * step(0.001, taper);
}

// Vue a travers la partie vide du ballon (comme la maquette) : fond reduit (scale > 1 : plus de fond
// dans le meme espace), decale, plus serre vers les bords (courbure) ; contre la paroi, le verre
// epais vu en biais resserre encore le fond (lentille du bord : les lettres s'y courbent)
vec2 airMap(vec2 q, vec2 scale) {
  float e = smoothstep(0.62, 0.95, length(q));
  vec2 m = q * scale * (1.0 + uAirCurve * dot(q, q) + uEdgeWarp * e * e);
  return uBallPx + (m + uAirShift) * uBallRpx;
}

vec3 airView(vec2 q, float aa, float blur) {
  vec2 s = uAirScale;
  float sa = max(s.x, s.y);
  // Dispersion moindre contre la paroi (le fond y est resserre : points de la trame irises sinon)
  float disp = uDispersion * (1.0 - 0.7 * smoothstep(0.62, 0.95, length(q)));
  // (test sur l'uniform : un branchement variable autour des boucles de lecture du mot fait douter le
  // compilateur des derivees)
  if (uDispersion <= 0.0) return backdrop(airMap(q, s), aa * sa, blur);
  return vec3(
    backdrop(airMap(q, s * (1.0 - disp)), aa * sa, blur).r,
    backdrop(airMap(q, s), aa * sa, blur).g,
    backdrop(airMap(q, s * (1.0 + disp)), aa * sa, blur).b
  );
}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

// Teinte du liquide le long de la rampe : profond -> sombre -> moyen -> clair -> presque blanc
vec3 liquidRamp(float t) {
  vec3 deep = uDark * uDeep;
  vec3 whiteish = mix(uLight, vec3(1.0), uWhiten);
  if (t < uRamp.x) return mix(deep, uDark, t / uRamp.x);
  if (t < uRamp.y) return mix(uDark, uMid, (t - uRamp.x) / (uRamp.y - uRamp.x));
  if (t < uRamp.z) return mix(uMid, uLight, (t - uRamp.y) / (uRamp.z - uRamp.y));
  return mix(uLight, whiteish, clamp((t - uRamp.z) / (uRamp.w - uRamp.z), 0.0, 1.0));
}

void main() {
  vec2 px = projectPx(vView);
  float aa = max(max(fwidth(px.x), fwidth(px.y)), 1e-4);
  vec3 nv = normalize(vNormalView);
  vec2 q = (px - uBallPx) / uBallRpx;
  // Un px en rayons du ballon ; angle autour du centre (degres, 0 a droite, 90 en haut)
  float ps = aa / uBallRpx;
  float phi = degrees(atan(-q.y, q.x));
  if (phi < 0.0) phi += 360.0;

  // Cavite traversee en ligne droite (paroi fine) : ballon + col, partie sous la surface
  vec3 ro = uCamLocal;
  vec3 rd = normalize(vLocal - uCamLocal);
  vec2 S = sphereHit(ro, rd, uInnerR);
  vec2 C = neckHit(ro, rd);
  float cav = span(S) + span(C) - overlapLen(S, C);
  float s0 = dot(ro, uUpLocal) - uLevel;
  float sd = dot(rd, uUpLocal);
  vec2 SL = belowLevel(S, s0, sd);
  vec2 CL = belowLevel(C, s0, sd);
  float liq = span(SL) + span(CL) - overlapLen(SL, CL);
  float air = max(cav - liq, 0.0);
  bool inBall = span(S) > 0.0;
  // Distance du regard au centre du ballon (part du rayon exterieur : 1 sur la silhouette)
  float rho = length(cross(ro, rd)) / uOuterR;
  float wall = uInnerR / uOuterR;
  bool onLip = vLocal.y > uLipY;
  bool onNeck = !onLip && vLocal.y > uNeckBase;
  // Point de la paroi avant sous la surface
  float wet = smoothstep(0.004, -0.004, dot(vLocal, uUpLocal) - uLevel);
  // Tons de la paroi : filet sature (cote lumiere), filet assourdi (cote ombre), lisere clair
  vec3 edgeBlue = mix(uMid, uDark, 0.35);
  vec3 edgeMuted = mix(uDark, vec3(0.45, 0.47, 0.52), 0.45);
  vec3 rimCol = mix(uAccent, vec3(1.0), 0.6);

  // Partie vide : fond vu au travers, buee ; contre la paroi, anneau gris et arcs blancs (fenetres)
  // (inutile la ou le liquide couvre tout : on saute les lectures du fond)
  float liqCover = liq > 0.0 ? smoothstep(0.0, 0.004, liq) : 0.0;
  vec3 col = vec3(1.0);
  if (liqCover >= 1.0) {
    // tout est liquide
  } else if (inBall) {
    float airShare = smoothstep(0.0, 0.35, air / (2.0 * uInnerR));
    // Buee plus dense en haut du ballon, plus legere pres de la surface
    float fog = mix(uFogLow, uFog, clamp((-q.y - 0.1) / 0.4, 0.0, 1.0));
    fog = max(fog, uFogSide * smoothstep(0.42, 0.8, abs(q.x)));
    col = mix(airView(q, aa, uFogBlur * airShare), uFogColor, fog * airShare);
    if (!onNeck && !onLip) {
      float ringW = smoothstep(0.84, 0.9, rho) * (1.0 - smoothstep(wall - 0.006, wall, rho));
      ringW *= mix(0.6, 1.0, max(sin(radians(phi)), 0.0));
      col = mix(col, uRingColor, uRing * ringW * airShare);
      float arcs = max(
        arc(rho, phi, vec4(108.0, 144.0, 0.895, 0.95), ps),
        0.85 * arc(rho, phi, vec4(14.0, 58.0, 0.898, 0.936), ps)
      );
      col = mix(col, vec3(1.0), uArcs * arcs * airShare);
    }
  } else {
    // Col : fond assombri (verre epais vu au travers)
    col = mix(backdrop(px, aa, 1.5), uNeckGray, cav > 0.0 ? uNeckFog : 0.5 * uNeckFog);
  }

  // Liquide : rampe selon la profondeur sous la surface (le regard est presque horizontal), flancs
  // lumineux, anneau sombre contre la paroi sur les cotes, bleu moyen jusqu'au verre
  if (liq > 0.0) {
    vec3 pIn = ro + rd * (span(SL) > 0.0 ? SL.x : CL.x);
    float depth = -(dot(pIn, uUpLocal) - uLevel) / max(uLevel + uInnerR, 1e-3);
    float t = clamp(depth, 0.0, 1.0);
    vec3 liqCol = liquidRamp(t);
    float sideW = smoothstep(0.3, 0.8, abs(cos(radians(phi))));
    float glow = smoothstep(0.8, 0.87, rho) * (1.0 - smoothstep(0.886, 0.9, rho));
    glow *= smoothstep(0.03, 0.2, t) * sideW * sideW;
    float core = pulse(rho, 0.865, 0.89, ps) * sideW;
    liqCol = mix(liqCol, mix(uLight, vec3(1.0), uSideWhite * (1.0 + 3.0 * core)), uSide * glow);
    liqCol = mix(liqCol, uDark * 0.6, uEdgeDark * sideW * pulse(rho, 0.9, 0.927, ps) * smoothstep(0.1, 0.3, t));
    liqCol = mix(liqCol, mix(uMid, uLight, 0.15 + 0.5 * (1.0 - sideW)), smoothstep(0.925, 0.935, rho));
    if (uSee > 0.0) {
      // Ballon plein : lentille convergente, le fond y parait renverse (champ de uLens rayons autour du
      // centre) ; il assombrit le liquide la ou il est sombre (lettres des mots)
      bool lens = uLens > 0.0;
      vec2 lensPx = lens ? uBallPx - q * (uLens * uBallRpx) : px;
      vec3 behind = backdrop(lensPx, lens ? aa * uLens : aa, lens ? uLensBlur : 4.0);
      liqCol *= mix(1.0, clamp(luma(behind) / max(luma(uPaper), 1e-3), 0.0, 1.0), uSee);
    }
    col = mix(col, liqCol, liqCover);
  }

  // Col : ses profils prennent le relais du ballon sur le conge
  float neckW = onLip ? 0.0 : smoothstep(uNeckBase, uNeckBase + 0.12, vLocal.y);
  if (onLip) {
    // Levre roulee : corps clair, filet sature sur les aretes (la ou elle fuit), lisere clair
    float f = abs(nv.z);
    vec3 lip = mix(col, vec3(1.0), 0.25);
    lip = mix(lip, mix(uAccent, vec3(1.0), 0.45), uBandTint * (1.0 - smoothstep(0.45, 0.85, f)));
    lip = mix(lip, edgeBlue, uEdgeLine * pulse(f, 0.04, 0.3, 0.05));
    col = lip;
  } else {
    // Ballon : bande de verre de la silhouette. Sec : filet bleu, filet blanc, lisere clair qui se
    // sature vers le bord. Mouille : clair presque blanc puis filet moyen au bord.
    float rb = min(rho, 1.0);
    float edgeK = smoothstep(0.975, 1.0, rb);
    vec3 dry = mix(rimCol, mix(uAccent, vec3(1.0), 0.3), edgeK);
    dry = mix(dry, mix(uAccent, vec3(1.0), 0.35), uEdgeLine * pulse(rb, wall + 0.002, wall + 0.015, ps));
    dry = mix(dry, vec3(1.0), uBandLine * pulse(rb, wall + 0.016, wall + 0.026, ps));
    // Mouille : sur les flancs, bleu moyen et filet clair ; vers le bas, clair presque blanc
    float sideB = smoothstep(0.3, 0.8, abs(cos(radians(phi))));
    vec3 wetSide = mix(mix(uDark, uMid, 0.6), mix(uMid, vec3(1.0), 0.45), pulse(rb, 0.964, 0.98, ps));
    wetSide = mix(wetSide, mix(uLight, vec3(1.0), 0.5), smoothstep(0.0, 0.6, cos(radians(phi))) * pulse(rb, 0.95, 0.985, ps));
    vec3 wetBand = mix(mix(uLight, vec3(1.0), 0.8), wetSide, sideB * sideB);
    vec3 ballCol = mix(col, mix(dry, wetBand, wet), uBandTint * smoothstep(wall - 2.0 * ps, wall, rb));
    col = ballCol;
    if (neckW > 0.0) {
      // Col : reflets verticaux du studio, filets des bords (sature a gauche, assourdi a droite)
      float sN = clamp(dot(nv.xy, uNeckPerp), -1.0, 1.0);
      float aN = abs(sN);
      float sp = 0.02;
      float streak = pulse(sN, -0.62, -0.44, 0.05) + 0.8 * pulse(sN, 0.14, 0.22, sp) + 0.7 * pulse(sN, 0.53, 0.58, sp);
      // Interieur du col : le fond au travers du tube (refracte, resserre vers les bords), voile
      // leger (meme la ou le regard plonge dans le ballon) ; liquide qui y monte en ballottant : ton
      // moyen eclairci au milieu, sombre contre les bords
      vec2 perpPx = vec2(uNeckPerp.x, -uNeckPerp.y);
      vec2 npx = px + perpPx * (uNeckRefract * uBallRpx * sN * aN);
      vec3 neckCol = mix(backdrop(npx, aa, 1.0), uNeckGray, uNeckFog);
      // (couche mince au fond du col, vue par la tranche : couverte des la moindre epaisseur)
      float neckLiq = smoothstep(0.0, 0.003, span(CL));
      if (neckLiq > 0.0) {
        vec3 inNeck = mix(mix(uMid, uLight, 0.3), mix(uDark, uMid, 0.5), smoothstep(0.1, 0.85, aN));
        neckCol = mix(neckCol, inNeck, neckLiq);
      }
      neckCol = mix(neckCol, vec3(1.0), uStreaks * clamp(streak, 0.0, 1.0) * (1.0 - 0.5 * neckLiq));
      neckCol = mix(neckCol, mix(uAccent, vec3(1.0), 0.45), 0.6 * uEdgeLine * pulse(aN, 0.68, 0.72, sp));
      vec3 neckEdge = mix(sN < 0.0 ? edgeBlue : mix(edgeBlue, edgeMuted, 0.35), uDark, neckLiq);
      neckCol = mix(neckCol, neckEdge, uEdgeLine * pulse(aN, 0.81, 0.875, sp));
      neckCol = mix(neckCol, rimCol, uBandTint * smoothstep(0.885, 0.915, aN));
      col = mix(ballCol, neckCol, neckW);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}`;

export const FLASK_SHELL_FS = /* glsl */ `
uniform float uReflect;
uniform float uF0;
uniform float uWindow;
uniform float uWindow2;
uniform float uMullion;
uniform float uStrip;
uniform float uGlint;
uniform float uCrack;

varying vec3 vLocal;
varying vec3 vNormalView;
varying vec3 vView;

// Fenetre a croisillons vue dans la direction r (projection gnomonique autour de son axe) : boite
// lumineuse moins deux barres (bar : demi-largeur)
float windowPanes(vec3 r, vec3 axis, vec2 halfSize, float soft, float bar) {
  vec3 d = normalize(axis);
  vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), d));
  vec3 w = cross(d, u);
  float cd = dot(r, d);
  if (cd <= 0.0) return 0.0;
  vec2 p = vec2(dot(r, u), dot(r, w)) / cd;
  vec2 e = 1.0 - smoothstep(halfSize - soft, halfSize + soft, abs(p));
  vec2 m = bar > 0.0 ? smoothstep(bar - soft, bar + soft, abs(p)) : vec2(1.0);
  return e.x * e.y * m.x * m.y;
}

float hash1(float n) {
  return fract(sin(n * 12.9898 + 1.618) * 43758.5453);
}

// Bruit de valeur 1D, periodique (n cases sur un tour)
float ringNoise(float x, float n) {
  float i = floor(x);
  float f = x - i;
  return mix(hash1(mod(i, n)), hash1(mod(i + 1.0, n)), f * f * (3.0 - 2.0 * f));
}

// Bruit de valeur 1D
float noise1(float x) {
  float i = floor(x);
  float f = x - i;
  return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f));
}

// Meandre d'une fissure : ecart (rad) au grand cercle le long de l'abscisse s
float meander(float s, float seed) {
  return 0.045 * (noise1(s * 4.0 + seed) - 0.5) + 0.016 * (noise1(s * 17.0 + seed * 3.0) - 0.5)
    + 0.005 * (noise1(s * 63.0 + seed * 7.0) - 0.5);
}

// Une fissure de contrainte : grand cercle passant par o (tangente t) qui serpente, de s = from a to ;
// trait de largeur variable (plus fin vers la pointe), brillance hachee (la cassure accroche la lumiere
// par endroits)
float crackPath(vec3 d, vec3 o, vec3 t, float seed, float from, float to, inout float halo) {
  vec3 nrm = normalize(cross(o, t));
  float s = atan(dot(d, t), dot(d, o));
  float e = dot(d, nrm) - meander(s, seed);
  float w = max(fwidth(e), 1e-4);
  float inside = step(from, s) * step(s, to) * step(0.0, to - from);
  float tip = min(s - from, to - s);
  float thin = mix(0.35, 1.0, smoothstep(0.0, 0.25, tip)) * mix(0.6, 1.0, noise1(s * 40.0 + seed));
  float dist = abs(e);
  halo = max(halo, (1.0 - smoothstep(w * 1.0, w * 3.0, dist)) * inside);
  float line = (1.0 - smoothstep(w * 0.45 * thin, w * (0.45 * thin + 0.9), dist)) * inside;
  return line * (0.35 + 0.65 * smoothstep(0.3, 0.7, noise1(s * 26.0 + seed * 5.0)));
}

// Fissures de la montee en pression, parties d'un point de contrainte du ballon (face a l'objectif, en
// haut a droite) : deux fissures maitresses qui se croisent et serpentent, puis des branches qui en
// partent ; elles avancent par a-coups (grow : 0 -> 1). Rend la couverture du trait ; halo : ombre fine.
float crackLines(vec3 pos, float grow, out float halo) {
  vec3 d = normalize(pos);
  vec3 o0 = normalize(vec3(0.32, 0.18, 0.58));
  vec3 e1 = normalize(cross(o0, vec3(0.0, 1.0, 0.0)));
  vec3 e2 = cross(o0, e1);
  halo = 0.0;
  float line = 0.0;
  for (int i = 0; i < 7; i++) {
    float fi = float(i);
    float h1 = hash1(fi * 7.13 + 1.0);
    float h2 = hash1(fi * 3.71 + 2.0);
    float primary = step(fi, 1.5);
    // Maitresses : par le point de contrainte ; branches : depuis un point d'une maitresse
    float m = mod(fi, 2.0);
    float ang = 0.55 + m * 1.2;
    vec3 tm = e1 * cos(ang) + e2 * sin(ang);
    float sb = (h1 < 0.5 ? -1.0 : 1.0) * (0.2 + 0.55 * h2) * (1.0 - primary);
    vec3 om = normalize(cross(o0, tm));
    vec3 o = normalize(o0 * cos(sb) + tm * sin(sb) + om * meander(sb, m * 11.0 + 5.0));
    vec3 t = normalize(cross(cross(o, tm), o));
    float turn = (1.0 - primary) * (h1 < 0.5 ? -1.0 : 1.0) * (0.6 + 0.5 * h2);
    vec3 side = cross(o, t);
    t = normalize(t * cos(turn) + side * sin(turn));
    // A-coups : chaque fissure attend son tour, puis avance par sauts
    float start = primary > 0.5 ? m * 0.12 : 0.2 + 0.5 * h1;
    float k = clamp((grow - start) / (1.0 - start), 0.0, 1.0);
    float q = k * (4.0 + 2.0 * h2);
    float jump = (floor(q) + smoothstep(0.0, 0.15, fract(q))) / (4.0 + 2.0 * h2);
    float len = jump * (primary > 0.5 ? 1.7 : 0.45 + 0.45 * h2);
    float seed = primary > 0.5 ? m * 11.0 + 5.0 : fi * 23.0 + 1.0;
    line = max(line, crackPath(d, o, t, seed, primary > 0.5 ? -len * 0.7 : 0.0, len, halo));
  }
  // Point de contrainte : eclat minuscule
  float spot = (1.0 - smoothstep(0.012, 0.03, acos(clamp(dot(d, o0), -1.0, 1.0)))) * step(0.01, grow);
  return clamp(max(line, spot), 0.0, 1.0);
}

// Reflets blancs des sources du studio (espace de vue) : grande fenetre a croisillons en haut a gauche,
// plus petite en haut a droite, bande a droite ; eclats brises le long de la silhouette (verre epais vu
// en biais) ; le reste du studio est deja dans les profils du corps
void main() {
  vec3 n = normalize(vNormalView);
  vec3 v = normalize(-vView);
  if (dot(n, v) < 0.0) n = -n;
  float c = clamp(dot(n, v), 0.0, 1.0);
  float fresnel = uF0 + (1.0 - uF0) * pow(1.0 - c, 5.0);
  vec3 r = reflect(-v, n);
  float lights = uWindow * windowPanes(r, vec3(-0.67, 0.74, -0.1), vec2(0.45, 0.35), 0.05, uMullion);
  lights += uWindow2 * windowPanes(r, vec3(0.77, 0.63, 0.0), vec2(0.25, 0.22), 0.05, uMullion);
  lights += uStrip * windowPanes(r, vec3(0.85, 0.15, 0.5), vec2(0.07, 0.7), 0.02, 0.0);
  float spec = lights * fresnel;
  // Eclats : traits blancs brises, seulement en biais (bord de la silhouette)
  float ang = atan(n.y, n.x) / 6.2832 + 0.5;
  float streaks = smoothstep(0.55, 0.8, ringNoise(ang * 48.0, 48.0)) * mix(0.5, 1.0, ringNoise(ang * 13.0 + 3.0, 13.0));
  spec += uGlint * smoothstep(0.55, 0.85, 1.0 - c) * streaks * (0.6 + 0.4 * max(n.y, 0.0));
  spec = clamp(spec * uReflect, 0.0, 1.0);
  vec4 o = vec4(vec3(spec), spec);
  // Fissures de la montee en pression : elles gagnent le verre depuis le point de contrainte ; trait
  // clair net, borde d'une ombre fine
  if (uCrack > 0.0) {
    float halo;
    float line = crackLines(vLocal, uCrack, halo);
    o = vec4(0.0, 0.0, 0.0, 0.16) * halo + o * (1.0 - 0.16 * halo);
    o = vec4(1.0) * line * 0.9 + o * (1.0 - line * 0.9);
  }
  gl_FragColor = o;
}`;
