import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { SURFACE_GLSL, SURFACE_UNIFORMS_GLSL } from './surface';

// Liquide (variante A) : volume fermé découpé en espace monde par la surface libre.
// Passe 1 (faces arrière) : paroi du fond, ou « couvercle » quand le rayon traverse la
// surface à l'intérieur du ballon (intersection rayon / plan). Passe 2 (faces avant) :
// paroi proche, fresnel et ménisque. Le liquide n'est vu qu'à travers le FBO du verre.

export const LIQUID_UNIFORMS_GLSL = /* glsl */ `
${SURFACE_UNIFORMS_GLSL}
uniform vec3 uColor;
uniform vec3 uDeep;
uniform vec3 uLight;
uniform float uRadius;
uniform float uOpacity;
uniform float uFresnelPower;
uniform float uMeniscusWidth;
uniform float uMeniscusIntensity;
uniform float uNoiseScale;
uniform float uNoiseStrength;
uniform float uTheme;
`;

/** Fonctions communes aux deux variantes (shader maison et CSM physique). */
export const LIQUID_COMMON_GLSL = /* glsl */ `
${NOISE_GLSL}
${SURFACE_GLSL}

const vec3 LIQUID_LIGHT_DIR = vec3(-0.3713907, 0.8253127, 0.4126563);

// Distance le long du rayon jusqu'au plan moyen de la surface (pente comprise), -1 si parallele.
float surfacePlaneT(vec3 origin, vec3 dir, out float denom) {
  denom = dir.y - dot(dir.xz, uTilt);
  if (abs(denom) < 1e-5) return -1.0;
  return (uSurfaceY + dot(origin.xz - uCenter.xz, uTilt) - origin.y) / denom;
}

// Face arriere : la surface libre est visible si le rayon la traverse avant d'atteindre
// le fragment, a l'interieur de la sphere du liquide.
bool liquidCap(vec3 worldPos, out vec3 hit, out bool fromAbove) {
  vec3 dir = normalize(worldPos - cameraPosition);
  float denom;
  float t = surfacePlaneT(cameraPosition, dir, denom);
  hit = cameraPosition + dir * t;
  fromAbove = denom < 0.0;
  return t > 0.0 && t < length(worldPos - cameraPosition) && length(hit - uCenter) < uRadius;
}

// Couleur du volume : clair sous la surface, profond vers le fond, legeres volutes.
vec3 liquidBody(vec3 local, float depth) {
  vec3 c = mix(uLight, uColor, smoothstep(0.0, 0.05, depth));
  c = mix(c, uDeep, smoothstep(0.25, 1.2, depth / uRadius));
  float n = snoise(local * uNoiseScale + vec3(0.0, uTime * 0.11, uTime * 0.07));
  return c * (1.0 + n * uNoiseStrength);
}

// Couvercle vu du dessus (reflet rasant, rides, menisque) ou du dessous (reflexion totale).
vec3 liquidCapColor(vec3 hit, bool fromAbove, vec3 viewDir) {
  vec3 n = surfaceNormal(hit.xz);
  if (!fromAbove) n = -n;
  float ndv = clamp(dot(n, viewDir), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  if (!fromAbove) return mix(uDeep, uLight * 1.1, fres);
  vec3 col = mix(uColor, uLight, 0.35);
  vec3 sky = mix(vec3(1.0), uLight * 0.35 + vec3(0.08, 0.1, 0.16), uTheme);
  col = mix(col, sky, fres * 0.5);
  col += pow(max(dot(reflect(-LIQUID_LIGHT_DIR, n), viewDir), 0.0), 90.0) * 0.9;
  float edge = smoothstep(uRadius - uMeniscusWidth * 1.6, uRadius, length(hit - uCenter));
  return mix(col, uLight * 1.2 + 0.15, edge * uMeniscusIntensity);
}
`;

export const LIQUID_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vLocal = position;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

export const LIQUID_FRAGMENT = /* glsl */ `
${LIQUID_UNIFORMS_GLSL}
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec3 vLocal;
${LIQUID_COMMON_GLSL}

void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float h = surfaceHeight(vWorld.xz);
  // Mode sombre : liquide lumineux (valeurs HDR captees par le bloom)
  float glow = 1.0 + uTheme * 1.7;
  vec4 outColor;

  if (gl_FrontFacing) {
    if (vWorld.y > h) discard;
    float depth = h - vWorld.y;
    float fres = pow(1.0 - clamp(abs(dot(normalize(vNormalW), V)), 0.0, 1.0), uFresnelPower);
    vec3 col = liquidBody(vLocal, depth);
    col = mix(col, uDeep, fres * 0.65);
    col += uLight * pow(fres, 5.0) * 0.4;
    float meniscus = (1.0 - smoothstep(0.0, uMeniscusWidth, depth)) * uMeniscusIntensity;
    col = mix(col, uLight * 1.15 + 0.12, meniscus);
    float alpha = max(uOpacity * mix(0.8, 1.0, fres), meniscus);
    outColor = vec4(col * glow, alpha);
  } else {
    vec3 hit;
    bool fromAbove;
    if (liquidCap(vWorld, hit, fromAbove)) {
      // Couvercle un peu plus couvrant que le volume (eau claire : il reste translucide)
      outColor = vec4(liquidCapColor(hit, fromAbove, V) * glow, min(0.96, uOpacity + 0.06));
    } else {
      if (vWorld.y > h) discard;
      float depth = h - vWorld.y;
      float ndv = clamp(abs(dot(normalize(vNormalW), V)), 0.0, 1.0);
      vec3 col = liquidBody(vLocal, depth);
      // Plus de matiere traversee sur les bords, lumiere transmise au centre
      col = mix(uDeep, col, smoothstep(0.0, 0.9, ndv));
      col = mix(col, uLight, pow(ndv, 6.0) * 0.25);
      outColor = vec4(col * glow, uOpacity);
    }
  }
  gl_FragColor = outColor;
  #include <colorspace_fragment>
}`;

// Variante B : CustomShaderMaterial sur MeshPhysicalMaterial (transmission three).
// Même découpe et même couvercle, éclairage physique de three.
export const LIQUID_CSM_VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vLocal = position;
}`;

export const LIQUID_CSM_FRAGMENT = /* glsl */ `
${LIQUID_UNIFORMS_GLSL}
varying vec3 vWorld;
varying vec3 vLocal;
${LIQUID_COMMON_GLSL}

void main() {
  float h = surfaceHeight(vWorld.xz);
  vec3 V = normalize(cameraPosition - vWorld);
  float glow = 1.0 + uTheme * 1.2;
  if (gl_FrontFacing) {
    if (vWorld.y > h) discard;
    csm_DiffuseColor = vec4(liquidBody(vLocal, h - vWorld.y), uOpacity);
  } else {
    vec3 hit;
    bool fromAbove;
    if (liquidCap(vWorld, hit, fromAbove)) {
      vec3 n = surfaceNormal(hit.xz);
      csm_FragNormal = normalize((viewMatrix * vec4(fromAbove ? n : -n, 0.0)).xyz);
      csm_DiffuseColor = vec4(liquidCapColor(hit, fromAbove, V), min(0.96, uOpacity + 0.06));
    } else {
      if (vWorld.y > h) discard;
      csm_DiffuseColor = vec4(liquidBody(vLocal, h - vWorld.y) * 0.85, uOpacity);
    }
  }
  csm_Emissive = csm_DiffuseColor.rgb * uTheme * 0.9 * glow;
}`;
