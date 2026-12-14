import { Effect } from 'postprocessing';
import * as THREE from 'three';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { journeyRuntime, UNIVERSES, type UniverseKey } from '@/lib/journey';
import type { Tuning } from '@/config/experience';

// Dernier effet de la chaîne : tone mapping (Neutral de Khronos mêlé à AgX ou ACES), étalonnage
// (exposition, balance des blancs, contraste, saturation, noirs, split toning) et grain fin.
// Réglages par univers (gradeLabo, gradeGalaxy…) mêlés selon les poids du parcours.

// Opérateurs de three (Neutral, AgX, ACES) ; l'exposition est appliquée avant, ici.
const TONE_MAPPING_GLSL = THREE.ShaderChunk.tonemapping_pars_fragment
  .replace('uniform float toneMappingExposure;', '')
  .replace(/toneMappingExposure/g, '1.0');

const FRAGMENT = /* glsl */ `
${TONE_MAPPING_GLSL}

uniform float exposure;
uniform vec3 balance;
uniform float filmic;
uniform float aces;
uniform float contrast;
uniform float saturation;
uniform float lift;
uniform vec3 shadowTint;
uniform float shadowAmount;
uniform vec3 highlightTint;
uniform float highlightAmount;
uniform float grain;
uniform float grainRate;

float gradeHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = max(inputColor.rgb, vec3(0.0)) * exposure * balance;

  // Neutral : couleurs fideles jusqu'aux hautes lumieres ; filmique : roulement doux des neons
  vec3 film = mix(AgXToneMapping(c), ACESFilmicToneMapping(c), aces);
  c = mix(NeutralToneMapping(c), film, filmic);

  // Etalonnage en espace perceptif (gamma 2.2)
  vec3 g = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  float luma = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(luma), g, saturation);
  g = (g - 0.5) * contrast + 0.5;
  float l = clamp(luma, 0.0, 1.0);
  vec3 shadowShift = shadowTint - dot(shadowTint, vec3(0.2126, 0.7152, 0.0722));
  vec3 highlightShift = highlightTint - dot(highlightTint, vec3(0.2126, 0.7152, 0.0722));
  g += shadowShift * shadowAmount * (1.0 - l) * (1.0 - l);
  g += highlightShift * highlightAmount * l * l;
  g = g * (1.0 - lift) + lift;

  // Grain : monochrome, plus present dans les tons moyens, renouvele grainRate fois par seconde
  float frame = floor(time * grainRate);
  float n = gradeHash(vec3(floor(uv * resolution), frame)) - 0.5;
  float mid = 1.0 - pow(abs(l - 0.5) * 2.0, 2.0) * 0.6;
  g += n * grain * mid;

  outputColor = vec4(pow(max(g, vec3(0.0)), vec3(2.2)), inputColor.a);
}
`;

const uniform = <T>(value: T) => new THREE.Uniform(value);

export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', FRAGMENT, {
      uniforms: new Map<string, THREE.Uniform>([
        ['exposure', uniform(1)],
        ['balance', uniform(new THREE.Vector3(1, 1, 1))],
        ['filmic', uniform(0)],
        ['aces', uniform(0)],
        ['contrast', uniform(1)],
        ['saturation', uniform(1)],
        ['lift', uniform(0)],
        ['shadowTint', uniform(new THREE.Color())],
        ['shadowAmount', uniform(0)],
        ['highlightTint', uniform(new THREE.Color())],
        ['highlightAmount', uniform(0)],
        ['grain', uniform(0)],
        ['grainRate', uniform(24)],
      ]),
    });
  }
}

type Grade = Tuning['gradeLabo'];
const GRADE_SECTION: Record<UniverseKey, 'gradeLabo' | 'gradeGalaxy' | 'gradeBalloon' | 'gradeCards'> = {
  labo: 'gradeLabo',
  galaxy: 'gradeGalaxy',
  balloon: 'gradeBalloon',
  cards: 'gradeCards',
};

/** Couleurs des réglages, lues une fois par valeur. */
const colorCache = new Map<string, THREE.Color>();
function gradeColor(hex: string): THREE.Color {
  let color = colorCache.get(hex);
  if (!color) {
    // Le split toning travaille en espace perceptif : valeurs sRGB brutes, sans conversion
    color = new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
    colorCache.set(hex, color);
  }
  return color;
}

const scratch = new THREE.Color();

/** Mêle l'étalonnage des univers selon le parcours et l'écrit dans l'effet. */
export function applyGrade(effect: GradeEffect, tuning: Tuning) {
  const u = effect.uniforms;
  const mixed = { exposure: 0, filmic: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, lift: 0, shadowAmount: 0, highlightAmount: 0 };
  const shadow = (u.get('shadowTint')!.value as THREE.Color).setRGB(0, 0, 0);
  const highlight = (u.get('highlightTint')!.value as THREE.Color).setRGB(0, 0, 0);
  for (const key of UNIVERSES) {
    const w = journeyRuntime[key];
    if (w <= 0) continue;
    const grade: Grade = tuning[GRADE_SECTION[key]];
    for (const name of Object.keys(mixed) as (keyof typeof mixed)[]) mixed[name] += grade[name] * w;
    shadow.add(scratch.copy(gradeColor(grade.shadows)).multiplyScalar(w));
    highlight.add(scratch.copy(gradeColor(grade.highlights)).multiplyScalar(w));
  }
  // T2 : surexposition rose à la sortie du tunnel (l'œil s'adapte ensuite à l'aurora du ballon)
  u.get('exposure')!.value = mixed.exposure * (1 + universeRuntime.exposure * tuning.post.overexpose);
  u.get('filmic')!.value = mixed.filmic;
  u.get('contrast')!.value = mixed.contrast;
  u.get('saturation')!.value = mixed.saturation;
  u.get('lift')!.value = mixed.lift;
  u.get('shadowAmount')!.value = mixed.shadowAmount;
  u.get('highlightAmount')!.value = mixed.highlightAmount;
  // Balance des blancs : température (bleu ↔ ambre) et teinte (vert ↔ magenta), gains linéaires
  const t = mixed.temperature * 0.12;
  const k = mixed.tint * 0.08;
  (u.get('balance')!.value as THREE.Vector3).set(1 + t + k * 0.5, 1 - k, 1 - t + k * 0.5);
  u.get('aces')!.value = tuning.post.aces;
  u.get('grain')!.value = tuning.post.grain;
  u.get('grainRate')!.value = tuning.post.grainRate;
}
