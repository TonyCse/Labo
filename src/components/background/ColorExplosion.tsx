import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { flaskScreen, viewRuntime } from '@/components/canvas/viewRuntime';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { tunnelRuntime } from '@/components/tunnel/tunnelRuntime';
import { paintClear } from '@/components/tunnel/tunnelTimeline';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { QUALITY_PRESETS } from '@/config/experience';
import { hueShift, rgbToThree, shadeOklch } from '@/lib/colors';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { FluidSolver } from './fluid';

// Explosion de couleurs (scène 4) : à la validation de la recette (bouton), la fiole projette ses
// ingrédients dans une simulation de fluide. La peinture est affichée derrière le ballon, sur un
// plan face caméra : le verre la réfracte. Tant qu'on reste sur la recette, elle demeure et dérive.
// Elle est dessinée après le décor du tunnel, qu'elle recouvre : en entrant dans le tunnel, on la
// traverse et il apparaît dans la trouée.

/** Profondeur du plan de peinture derrière le centre de la fiole (unités scène). */
const PAINT_DEPTH = 0.9;
/** Fiole vidée : effacement de la peinture (s). */
const DISMISS_DURATION = 0.6;
const NO_DYE = new THREE.Color(0, 0, 0);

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
uniform float uClear;
uniform float uZoom;
uniform float uReach;
uniform float uAspect;
uniform vec2 uCenter;
uniform vec3 uRimColor;
uniform float uRim;
uniform float uOcclude;
varying vec2 vUv;
void main() {
  // Traversee vers le tunnel : la peinture grossit autour du point de fuite (on entre dedans)
  float zoom = 1.0 + uZoom * uClear * uClear;
  vec2 uv = uCenter + (vUv - uCenter) / zoom;
  vec4 dye = texture2D(uDye, uv);
  float density = max(dye.a, 0.0);
  vec3 col = max(dye.rgb, vec3(0.0)) / max(density, 0.0001);

  // Relief de peinture : normale tiree du gradient de densite, eclairage en haut a gauche
  float l = texture2D(uDye, uv - vec2(uDyeTexel.x, 0.0)).a;
  float r = texture2D(uDye, uv + vec2(uDyeTexel.x, 0.0)).a;
  float t = texture2D(uDye, uv + vec2(0.0, uDyeTexel.y)).a;
  float b = texture2D(uDye, uv - vec2(0.0, uDyeTexel.y)).a;
  vec3 n = normalize(vec3(l - r, b - t, 0.06));
  float diffuse = clamp(dot(n, normalize(vec3(-0.45, 0.55, 0.7))), 0.0, 1.0);
  col *= mix(1.0, 0.72 + 0.42 * diffuse, uShading);
  col += pow(diffuse, 28.0) * 0.45 * uShading;
  col *= 1.0 + uGlow;

  float paint = 1.0 - exp(-density * uCoverage);
  // Pouvoir couvrant : sur la nuit, meme une volute fine masque le decor comme une fumee
  // (les neons HDR transparaitraient sinon a travers la peinture)
  float cover = max(paint, smoothstep(0.004, 0.05, density) * uOcclude);
  float mask = uFade;
  if (uClear > 0.0) {
    // Trouee qui s'ouvre depuis la fiole, bord irregulier (angle et epaisseur de peinture) ;
    // la lisiere dechiree s'allume (bloom) dans la couleur de la formule
    vec2 p = (vUv - uCenter) * vec2(uAspect, 1.0);
    float d = length(p);
    float angle = atan(p.y, p.x);
    float wobble = 0.035 * sin(angle * 5.0 + 1.3) + 0.025 * sin(angle * 9.0 - 0.7);
    float edge = d + wobble * min(uClear * 4.0, 1.0) + paint * 0.05 - uClear * uReach;
    float keep = smoothstep(-0.008, 0.025, edge);
    float rim = exp(-edge * edge / 0.0008) * paint * uRim;
    col += uRimColor * rim;
    mask *= max(keep, min(rim, 1.0));
  }
  // Sur la nuit, une volute fine garde sa couleur (sinon elle virerait a la fumee sombre)
  float alpha = mix(paint, cover, uOcclude) * mask;
  float occlusion = cover * mask;
  if (uVeil > 0.0) {
    col = uVeilColor;
    alpha = uVeil;
    occlusion = uVeil;
  }
  if (occlusion < 0.002) discard;
  // Melange premultiplie : couleur ponderee par alpha, decor attenue par l'occlusion
  gl_FragColor = vec4(col * alpha, occlusion);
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
  /** Âge de la peinture : n'avance pas au repos sur la recette (elle ne s'efface pas). */
  age: number;
  /** Repos sur la recette (0 → 1, lissé). */
  rest: number;
  /** Fiole vidée : 1 → 0 pendant l'effacement. */
  dismiss: number;
  dismissing: boolean;
  /** Prochain remous de la dérive (s, sur `elapsed`). */
  drift: number;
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

/**
 * Programme de l'explosion, tout part du col : éclair blanc à l'embouchure, geyser, gerbe qui s'ouvre,
 * débordement qui coule de part et d'autre, puis tourbillons autour du ballon et derniers éclats.
 */
function planExplosion(aspect: number, force: number, radius: number): Splat[] {
  const { ingredients: palette, formula } = explosionPalette();
  const width = typeof window === 'undefined' ? 1 : window.innerWidth;
  const height = typeof window === 'undefined' ? 1 : window.innerHeight;
  const valid = flaskScreen.valid;
  const origin = new THREE.Vector2(valid ? flaskScreen.x / width : 0.5, valid ? 1 - flaskScreen.y / height : 0.5);
  const mouth = new THREE.Vector2(valid ? flaskScreen.mouthX / width : 0.5, valid ? 1 - flaskScreen.mouthY / height : 0.75);
  // Demi-largeur de l'embouchure (fraction de la largeur), au moins un soupçon
  const lip = Math.max(valid ? flaskScreen.mouthHalfWidth / width : 0, 0.012);
  const splats: Splat[] = [];
  const pick = (i: number) => palette[i % palette.length];
  const around = (center: THREE.Vector2, angle: number, distance: number) =>
    new THREE.Vector2(center.x + (Math.cos(angle) * distance) / aspect, center.y + Math.sin(angle) * distance);
  const direction = (angle: number, strength: number) => new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(strength);
  const rand = Math.random;
  const up = Math.PI / 2;

  // Éclair blanc incandescent à l'embouchure (HDR : le bloom en fait une étoile)
  splats.push({ at: 0, point: mouth.clone(), force: new THREE.Vector2(), color: new THREE.Color(3, 3, 3), amount: 0.55, radius: radius * 0.35 });

  // Geyser : jets serrés, presque verticaux, juste au-dessus du col
  for (let k = 0; k < 7; k++) {
    const angle = up + (rand() - 0.5) * 0.7;
    splats.push({
      at: 0.01 + k * 0.014,
      point: around(mouth, up, 0.01),
      force: direction(angle, force * (1.1 + rand() * 0.4)),
      color: k % 3 === 0 ? formula : pick(k),
      amount: 1,
      radius: radius * (0.5 + rand() * 0.2),
    });
  }

  // Gerbe : la colonne s'ouvre en éventail, vers le haut et les côtés
  for (let k = 0; k < 10; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const angle = up + side * (0.55 + rand() * 0.95);
    splats.push({
      at: 0.09 + rand() * 0.16,
      point: around(mouth, angle, 0.02),
      force: direction(angle, force * (0.8 + rand() * 0.45)),
      color: pick(k + 1),
      amount: 1,
      radius: radius * (0.65 + rand() * 0.4),
    });
  }

  // Débordement : la peinture passe les lèvres du col et coule de part et d'autre, en s'écartant
  for (let k = 0; k < 8; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const angle = -up + side * (0.35 + rand() * 0.45);
    splats.push({
      at: 0.26 + rand() * 0.3,
      point: new THREE.Vector2(mouth.x + side * lip * (1.4 + rand() * 0.8), mouth.y - rand() * 0.04),
      force: direction(angle, force * (0.5 + rand() * 0.3)),
      color: k % 4 === 0 ? formula : pick(k + 2),
      amount: 0.9,
      radius: radius * (0.55 + rand() * 0.3),
    });
  }

  // Tourbillons : impulsions tangentielles autour du ballon, que la peinture a rejoint
  for (let k = 0; k < 8; k++) {
    const angle = rand() * Math.PI * 2;
    const sign = rand() > 0.5 ? 1 : -1;
    splats.push({
      at: 0.55 + rand() * 0.4,
      point: around(origin, angle, 0.14 + rand() * 0.12),
      force: new THREE.Vector2(-Math.sin(angle), Math.cos(angle)).multiplyScalar(force * 0.55 * sign),
      color: pick(k + 1),
      amount: 0.6,
      radius: radius * (0.8 + rand() * 0.5),
    });
  }

  // Derniers éclats, encore par le col
  for (let k = 0; k < 6; k++) {
    const angle = up + (rand() - 0.5) * 1.8;
    splats.push({
      at: 0.95 + rand() * 0.5,
      point: around(mouth, angle, 0.015),
      force: direction(angle, force * 0.6),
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
  const state = useRef<Explosion>({
    active: false,
    veil: false,
    elapsed: 0,
    age: 0,
    rest: 0,
    dismiss: 1,
    dismissing: false,
    drift: 0,
    splats: [],
    next: 0,
  });

  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: DISPLAY_VS,
    fragmentShader: DISPLAY_FS,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    // Couleur prémultipliée (rgb × alpha) et occlusion séparée dans le canal alpha
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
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
      uClear: { value: 0 },
      uZoom: { value: 1.4 },
      uReach: { value: 1 },
      uAspect: { value: 1 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uRimColor: { value: new THREE.Color() },
      uRim: { value: 1.6 },
      uOcclude: { value: 0 },
    },
  }));

  useEffect(() => {
    solver.resize(size.width / Math.max(size.height, 1), preset.fluidSim, preset.fluidDye);
    if (state.current.active) solver.clear(gl);
  }, [solver, gl, size, preset]);

  // Déclenchement : la recette vient d'être validée au bouton (pas quand elle se compose seule)
  useEffect(
    () =>
      useLab.subscribe(
        (s) => s.recipeColor,
        (color, previous) => {
          const explosion = state.current;
          if (!color) {
            // Fiole vidée : la peinture s'efface vite
            if (previous && explosion.active) explosion.dismissing = true;
            return;
          }
          if (color === previous || !useLab.getState().recipeBurst) return;
          const tuning = useTuning.getState().explosion;
          const reduced = useLab.getState().reducedMotion;
          explosion.active = true;
          explosion.veil = reduced;
          explosion.elapsed = 0;
          explosion.age = 0;
          explosion.rest = 0;
          explosion.dismiss = 1;
          explosion.dismissing = false;
          explosion.drift = 0;
          explosion.next = 0;
          (uniforms.uVeilColor.value as THREE.Color).set(color);
          // Lisière HDR : la couleur de la formule, éclaircie pour que le bloom la prenne
          (uniforms.uRimColor.value as THREE.Color).set(color).multiplyScalar(1.8);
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

  useFrame((frame, delta) => {
    if (!precompiled.current) {
      precompiled.current = true;
      solver.precompile(gl);
    }
    const explosion = state.current;
    const tuning = useTuning.getState().explosion;
    const dt = Math.min(delta, 1 / 30);
    flaskRuntime.flash = Math.max(0, flaskRuntime.flash - dt / 0.9);
    if (mesh.current) mesh.current.visible = explosion.active;
    if (!explosion.active || explosion.veil) tunnelRuntime.paintCover = 0;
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

    // Point de fuite et centre des remous : la fiole (centre de l'écran sans projection)
    const width = frame.size.width;
    const height = Math.max(frame.size.height, 1);
    const aspect = width / height;
    const cx = flaskScreen.valid ? flaskScreen.x / width : 0.5;
    const cy = flaskScreen.valid ? 1 - flaskScreen.y / height : 0.5;

    while (explosion.next < explosion.splats.length && explosion.splats[explosion.next].at <= t) {
      const s = explosion.splats[explosion.next++];
      solver.splat(gl, s.point, s.force, s.color, s.amount, s.radius);
    }
    // Repos sur la recette : passé l'éclatement, la peinture reste (âge figé, dissipations très
    // faibles) et dérive, entretenue par de petits remous sans teinture.
    const resting = useLab.getState().phase === 'recipe' && scrollRuntime.tunnel <= 0.02 && !explosion.dismissing;
    explosion.rest = THREE.MathUtils.damp(explosion.rest, resting ? 1 : 0, 2.5, dt);
    const calm = explosion.rest * THREE.MathUtils.smoothstep(t, tuning.restAfter, tuning.restAfter + 1.5);
    explosion.age += dt * (1 - calm);
    if (explosion.dismissing) explosion.dismiss = Math.max(0, explosion.dismiss - dt / DISMISS_DURATION);
    if (calm > 0.5 && t >= explosion.drift) {
      explosion.drift = t + 1.1 + Math.random() * 1.1;
      const angle = Math.random() * Math.PI * 2;
      const distance = 0.12 + Math.random() * 0.22;
      const point = new THREE.Vector2(cx + (Math.cos(angle) * distance) / aspect, cy + Math.sin(angle) * distance);
      const sign = Math.random() > 0.5 ? 1 : -1;
      const force = new THREE.Vector2(-Math.sin(angle), Math.cos(angle)).multiplyScalar(tuning.force * tuning.drift * sign);
      solver.splat(gl, point, force, NO_DYE, 0, tuning.radius * 1.4);
    }

    // Hors repos, la peinture s'efface avec l'âge : la nuit qui tombe derrière elle ne la délave plus.
    // On la traverse en entrant dans le tunnel (zoom, trouée depuis la fiole), au rythme du défilement,
    // et jamais moins d'une seconde après l'éclatement.
    const age = explosion.age;
    const space = flaskRuntime.space;
    const fading = THREE.MathUtils.smoothstep(age, tuning.duration * 0.45, tuning.duration * 0.8);
    const clear = paintClear(Math.max(scrollRuntime.tunnel, 0)) * THREE.MathUtils.smoothstep(t, 0.6, 1.6);
    solver.step(gl, {
      dt,
      // Au repos, moins de tourbillons : de larges volutes plutôt qu'un bord déchiqueté
      curl: THREE.MathUtils.lerp(tuning.curl, tuning.restCurl, calm),
      iterations: preset.fluidIterations,
      velocityDissipation: THREE.MathUtils.lerp(tuning.velocityDissipation, tuning.restVelocityDissipation, calm),
      dyeDissipation: THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(tuning.dyeDissipation, tuning.fadeDissipation, fading),
        tuning.restDyeDissipation,
        calm,
      ),
    });

    uniforms.uDye.value = solver.dye.read.texture;
    (uniforms.uDyeTexel.value as THREE.Vector2).copy(solver.dyeTexel);
    uniforms.uDepth.value = viewRuntime.distance + PAINT_DEPTH;
    uniforms.uCoverage.value = tuning.coverage;
    // Sur la nuit, la peinture masque le décor comme une fumée : les néons (HDR) ne transparaissent pas
    uniforms.uOcclude.value = THREE.MathUtils.smoothstep(space, 0.05, 0.4);
    uniforms.uShading.value = tuning.shading * (1 - space * 0.3);
    // Sur la nuit, la peinture devient lumineuse (bloom) au lieu de se ternir
    uniforms.uGlow.value = tuning.glow * space;
    // En remontant vers le manifeste, la peinture se retire avec la recette (elle revient avec elle)
    const presence = THREE.MathUtils.smoothstep(scrollRuntime.recipe, 0.3, 0.9);
    const fade =
      (1 - THREE.MathUtils.smoothstep(age, tuning.duration * 0.65, tuning.duration)) *
      (1 - universeRuntime.reveal) *
      explosion.dismiss *
      presence;
    uniforms.uFade.value = fade;
    uniforms.uVeil.value = 0;

    (uniforms.uCenter.value as THREE.Vector2).set(cx, cy);
    uniforms.uAspect.value = aspect;
    // Rayon qui atteint le coin le plus lointain, marge du bord irrégulier comprise
    uniforms.uReach.value =
      Math.max(Math.hypot(cx * aspect, cy), Math.hypot((1 - cx) * aspect, cy), Math.hypot(cx * aspect, 1 - cy), Math.hypot((1 - cx) * aspect, 1 - cy)) + 0.2;
    uniforms.uClear.value = clear;
    uniforms.uZoom.value = tuning.clearZoom;
    // La lisière ne s'allume que dans la nuit (bloom)
    uniforms.uRim.value = tuning.clearRim * space;
    // Les pilules des mots attendent que la trouée les ait atteintes (près des bords)
    tunnelRuntime.paintCover = fade * (1 - THREE.MathUtils.smoothstep(clear, 0.55, 0.95));

    if (age >= tuning.duration || explosion.dismiss <= 0) explosion.active = false;
  }, -3);

  return (
    <mesh
      ref={mesh}
      material={material}
      renderOrder={-405}
      frustumCulled={false}
      visible={false}
      userData={{ precompile: true }}
    >
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
