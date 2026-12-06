import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { flaskScreen, viewRuntime } from '@/components/canvas/viewRuntime';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { QUALITY_PRESETS } from '@/config/experience';
import { hueShift, rgbToThree, shadeOklch } from '@/lib/colors';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { FluidSolver } from './fluid';

// Explosion de couleurs (scène 4) : à la validation de la recette, la fiole projette ses
// ingrédients dans une simulation de fluide. La peinture est affichée derrière le ballon, sur un
// plan face caméra : le verre la réfracte, puis elle s'efface pendant le passage dans l'espace.

/** Profondeur du plan de peinture derrière le centre de la fiole (unités scène). */
const PAINT_DEPTH = 0.9;

const DISPLAY_VS = /* glsl */ `
uniform float uDepth;
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  // Quad plein ecran pose a la profondeur uDepth (vue) : teste contre la profondeur du verre
  vec4 clip = projectionMatrix * vec4(0.0, 0.0, -uDepth, 1.0);
  gl_Position = vec4(position.xy * clip.w, clip.z, clip.w);
}`;

const DISPLAY_FS = /* glsl */ `
uniform sampler2D uDye;
uniform vec2 uDyeTexel;
uniform float uCoverage;
uniform float uShading;
uniform float uGlow;
uniform float uFade;
uniform float uVeil;
uniform vec3 uVeilColor;
varying vec2 vUv;
void main() {
  vec4 dye = texture2D(uDye, vUv);
  float density = max(dye.a, 0.0);
  vec3 col = max(dye.rgb, vec3(0.0)) / max(density, 0.0001);

  // Relief de peinture : normale tiree du gradient de densite, eclairage en haut a gauche
  float l = texture2D(uDye, vUv - vec2(uDyeTexel.x, 0.0)).a;
  float r = texture2D(uDye, vUv + vec2(uDyeTexel.x, 0.0)).a;
  float t = texture2D(uDye, vUv + vec2(0.0, uDyeTexel.y)).a;
  float b = texture2D(uDye, vUv - vec2(0.0, uDyeTexel.y)).a;
  vec3 n = normalize(vec3(l - r, b - t, 0.06));
  float diffuse = clamp(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0, 1.0);
  col *= mix(1.0, 0.72 + 0.42 * diffuse, uShading);
  col += pow(diffuse, 28.0) * 0.45 * uShading;
  col *= 1.0 + uGlow;

  float alpha = (1.0 - exp(-density * uCoverage)) * uFade;
  if (uVeil > 0.0) {
    col = uVeilColor;
    alpha = uVeil;
  }
  if (alpha < 0.002) discard;
  gl_FragColor = vec4(col, alpha);
  #include <colorspace_fragment>
}`;

interface Splat {
  at: number;
  point: THREE.Vector2;
  force: THREE.Vector2;
  color: THREE.Color;
  amount: number;
  radius: number;
}

type Explosion = {
  active: boolean;
  /** Mouvement réduit : simple voile coloré, sans simulation. */
  veil: boolean;
  elapsed: number;
  splats: Splat[];
  next: number;
};

/**
 * Couleurs projetées : les ingrédients pour la couronne et les tourbillons (complétés de variantes
 * de la formule si la recette est courte), la formule elle-même pour le jet du col.
 */
function explosionPalette(): { ingredients: THREE.Color[]; formula: THREE.Color } {
  const { recipe, recipeColor } = useLab.getState();
  const formula = new THREE.Color(recipeColor ?? '#ffffff');
  const ingredients = recipe.map((item) => new THREE.Color(item.color));
  if (recipeColor && ingredients.length < 3) {
    ingredients.push(rgbToThree(hueShift(recipeColor, 40), new THREE.Color()));
    ingredients.push(rgbToThree(shadeOklch(hueShift(recipeColor, -40), 0.06, 0.02), new THREE.Color()));
  }
  if (ingredients.length === 0) ingredients.push(formula);
  return { ingredients, formula };
}

/** Programme de l'explosion : cœur blanc, couronne, jet par le col, tourbillons, éclats. */
function planExplosion(aspect: number, force: number, radius: number): Splat[] {
  const { ingredients: palette, formula } = explosionPalette();
  const width = typeof window === 'undefined' ? 1 : window.innerWidth;
  const height = typeof window === 'undefined' ? 1 : window.innerHeight;
  const valid = flaskScreen.valid;
  const origin = new THREE.Vector2(valid ? flaskScreen.x / width : 0.5, valid ? 1 - flaskScreen.y / height : 0.5);
  const mouth = new THREE.Vector2(valid ? flaskScreen.mouthX / width : 0.5, valid ? 1 - flaskScreen.mouthY / height : 0.75);
  const splats: Splat[] = [];
  const pick = (i: number) => palette[i % palette.length];
  const around = (center: THREE.Vector2, angle: number, distance: number) =>
    new THREE.Vector2(center.x + (Math.cos(angle) * distance) / aspect, center.y + Math.sin(angle) * distance);
  const rand = Math.random;

  // Cœur blanc incandescent (HDR : le bloom en fait une étoile)
  splats.push({ at: 0, point: origin.clone(), force: new THREE.Vector2(), color: new THREE.Color(3, 3, 3), amount: 0.6, radius: radius * 0.5 });

  // Couronne : jets radiaux
  const crown = 12;
  for (let k = 0; k < crown; k++) {
    const angle = (k / crown) * Math.PI * 2 + (rand() - 0.5) * 0.4;
    const strength = force * (0.7 + rand() * 0.6);
    splats.push({
      at: 0.02 + rand() * 0.06,
      point: around(origin, angle, 0.03),
      force: new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(strength),
      color: pick(k),
      amount: 1,
      radius: radius * (0.7 + rand() * 0.6),
    });
  }

  // Jet par le col (carboglace qui déborde)
  for (let k = 0; k < 6; k++) {
    const angle = Math.PI / 2 + (rand() - 0.5) * 1.5;
    splats.push({
      at: 0.24 + k * 0.05,
      point: mouth.clone(),
      force: new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(force * (0.8 + rand() * 0.5)),
      color: k % 2 === 0 ? formula : pick(k + 3),
      amount: 0.9,
      radius: radius * 0.6,
    });
  }

  // Tourbillons : impulsions tangentielles autour du ballon
  for (let k = 0; k < 8; k++) {
    const angle = rand() * Math.PI * 2;
    const sign = rand() > 0.5 ? 1 : -1;
    splats.push({
      at: 0.5 + rand() * 0.35,
      point: around(origin, angle, 0.12 + rand() * 0.12),
      force: new THREE.Vector2(-Math.sin(angle), Math.cos(angle)).multiplyScalar(force * 0.55 * sign),
      color: pick(k + 1),
      amount: 0.75,
      radius: radius * (0.8 + rand() * 0.5),
    });
  }

  // Éclats tardifs
  for (let k = 0; k < 6; k++) {
    const angle = rand() * Math.PI * 2;
    splats.push({
      at: 0.9 + rand() * 0.5,
      point: around(origin, angle, 0.05),
      force: new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(force * 0.6),
      color: pick(k + 2),
      amount: 0.6,
      radius: radius * 0.5,
    });
  }

  return splats.sort((a, b) => a.at - b.at);
}

export function ColorExplosion() {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const quality = useLab((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const solver = useMemo(() => new FluidSolver(), []);
  useEffect(() => () => solver.dispose(), [solver]);
  // Programmes des passes compilés à la première frame (hors du double montage de StrictMode)
  const precompiled = useRef(false);
  const mesh = useRef<THREE.Mesh>(null);
  const state = useRef<Explosion>({ active: false, veil: false, elapsed: 0, splats: [], next: 0 });

  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: DISPLAY_VS,
    fragmentShader: DISPLAY_FS,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uDye: { value: null as THREE.Texture | null },
      uDyeTexel: { value: new THREE.Vector2() },
      uDepth: { value: 7 },
      uCoverage: { value: 2.4 },
      uShading: { value: 0.85 },
      uGlow: { value: 0 },
      uFade: { value: 1 },
      uVeil: { value: 0 },
      uVeilColor: { value: new THREE.Color() },
    },
  }));

  useEffect(() => {
    solver.resize(size.width / Math.max(size.height, 1), preset.fluidSim, preset.fluidDye);
    if (state.current.active) solver.clear(gl);
  }, [solver, gl, size, preset]);

  // Déclenchement : la recette vient d'être validée (bouton ou entrée dans le tunnel)
  useEffect(
    () =>
      useLab.subscribe(
        (s) => s.recipeColor,
        (color, previous) => {
          if (!color || color === previous) return;
          const tuning = useTuning.getState().explosion;
          const reduced = useLab.getState().reducedMotion;
          const explosion = state.current;
          explosion.active = true;
          explosion.veil = reduced;
          explosion.elapsed = 0;
          explosion.next = 0;
          (uniforms.uVeilColor.value as THREE.Color).set(color);
          if (reduced) {
            explosion.splats = [];
            return;
          }
          solver.clear(gl);
          explosion.splats = planExplosion(solver.aspect, tuning.force, tuning.radius);
          flaskRuntime.flash = 1;
        },
      ),
    [solver, gl, uniforms],
  );

  useFrame((_, delta) => {
    if (!precompiled.current) {
      precompiled.current = true;
      solver.precompile(gl);
    }
    const explosion = state.current;
    const tuning = useTuning.getState().explosion;
    const dt = Math.min(delta, 1 / 30);
    flaskRuntime.flash = Math.max(0, flaskRuntime.flash - dt / 0.9);
    if (mesh.current) mesh.current.visible = explosion.active;
    if (!explosion.active) return;
    explosion.elapsed += dt;
    const t = explosion.elapsed;

    if (explosion.veil) {
      const span = 1.8;
      uniforms.uVeil.value = t < span ? Math.sin((Math.PI * t) / span) * 0.38 : 0;
      uniforms.uDepth.value = viewRuntime.distance + PAINT_DEPTH;
      if (t >= span) explosion.active = false;
      return;
    }

    while (explosion.next < explosion.splats.length && explosion.splats[explosion.next].at <= t) {
      const s = explosion.splats[explosion.next++];
      solver.splat(gl, s.point, s.force, s.color, s.amount, s.radius);
    }
    // La peinture s'efface sur la fin, et plus vite dès que l'on entre dans l'espace
    // (le nouvel univers, qui rend le thème choisi, n'en garde rien)
    const space = flaskRuntime.space;
    const inSpace = Math.max(THREE.MathUtils.smoothstep(space, 0.1, 0.85), universeRuntime.reveal);
    const fading = Math.max(THREE.MathUtils.smoothstep(t, tuning.duration * 0.35, tuning.duration * 0.75), inSpace);
    solver.step(gl, {
      dt,
      curl: tuning.curl,
      iterations: preset.fluidIterations,
      velocityDissipation: tuning.velocityDissipation,
      dyeDissipation: THREE.MathUtils.lerp(tuning.dyeDissipation, tuning.fadeDissipation, fading),
    });

    uniforms.uDye.value = solver.dye.read.texture;
    (uniforms.uDyeTexel.value as THREE.Vector2).copy(solver.dyeTexel);
    uniforms.uDepth.value = viewRuntime.distance + PAINT_DEPTH;
    uniforms.uCoverage.value = tuning.coverage;
    uniforms.uShading.value = tuning.shading * (1 - space * 0.6);
    // Dans l'espace, il n'en reste que des volutes lumineuses (bloom), diaphanes
    uniforms.uGlow.value = tuning.glow * space;
    uniforms.uFade.value =
      (1 - THREE.MathUtils.smoothstep(t, tuning.duration * 0.55, tuning.duration)) *
      (1 - inSpace * 0.9) *
      (1 - universeRuntime.reveal);
    uniforms.uVeil.value = 0;
    if (t >= tuning.duration) explosion.active = false;
  }, -3);

  return (
    <mesh
      ref={mesh}
      material={material}
      renderOrder={-440}
      frustumCulled={false}
      visible={false}
      userData={{ precompile: true }}
    >
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
