import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, ChromaticAberration, EffectComposer, N8AO, ShockWave } from '@react-three/postprocessing';
import { DepthOfFieldEffect, type BloomEffect, type ShockWaveEffect } from 'postprocessing';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { QUALITY_PRESETS } from '@/config/experience';
import { journeyRuntime } from '@/lib/journey';
import { mix } from '@/lib/math';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { fxRuntime } from './fxRuntime';
import { applyGrade, GradeEffect } from './GradeEffect';
import { viewRuntime } from './viewRuntime';

/**
 * Profondeur de champ des cartes : mise au point sur le plan du mot. Hors des cartes, son mélange est
 * nul et ses passes ne tournent pas (l'image passe telle quelle).
 */
function createDepthOfField(camera: THREE.Camera) {
  const effect = new DepthOfFieldEffect(camera, { focusDistance: 6, focusRange: 0.7, bokehScale: 0, resolutionScale: 0.5 });
  // Mise au point sur un plan (profondeur de vue), pas sur une sphère autour de la caméra : sinon les
  // cartes du bord, plus loin en distance, sortaient du net
  const coc = effect.cocMaterial;
  coc.fragmentShader = coc.fragmentShader.replace(
    '#define getDistance(viewPosition) length(viewPosition)',
    '#define getDistance(viewPosition) (-(viewPosition).z)',
  );
  coc.needsUpdate = true;
  const update = effect.update.bind(effect);
  // Quelques passes dès le chargement : sinon ses programmes se compilaient à l'arrivée des cartes
  let warm = 3;
  effect.update = (renderer, inputBuffer, deltaTime) => {
    if (warm > 0 || effect.blendMode.opacity.value > 0.001) {
      warm = Math.max(0, warm - 1);
      update(renderer, inputBuffer, deltaTime);
    }
  };
  effect.blendMode.opacity.value = 0;
  return effect;
}

/**
 * Chaîne commune à tous les univers, en HDR linéaire jusqu'au dernier effet :
 * occlusion ambiante N8AO (contacts) → onde de choc (bris de la fiole, explosion du ballon) + bloom à seuil élevé
 * (seules les vraies lumières diffusent) → aberration chromatique légère sur les bords →
 * étalonnage (tone mapping, couleurs par univers, grain). Pas de vignette.
 */
export function Effects() {
  const quality = useLab((s) => s.quality);
  const theme = useLab((s) => s.theme);
  // Le tunnel est toujours nocturne : bloom actif même si la qualité ne garde le post-traitement qu'en sombre
  const inSpace = useLab((s) => s.phase === 'tunnel');
  const post = useTuning((s) => s.post);
  const preset = QUALITY_PRESETS[quality];
  const camera = useThree((s) => s.camera);
  const dof = useMemo(() => (preset.dof ? createDepthOfField(camera) : null), [camera, preset.dof]);
  useEffect(() => () => dof?.dispose(), [dof]);
  const bloom = useRef<BloomEffect>(null);
  const shock = useRef<ShockWaveEffect>(null);
  // n8ao n'a pas de types : seule la configuration nous sert
  const ao = useRef<{ configuration: { intensity: number } }>(null);
  const shockId = useRef(fxRuntime.shock.id);
  const grade = useMemo(() => new GradeEffect(), []);
  const aberrationOffset = useMemo(() => new THREE.Vector2(post.aberration, post.aberration), [post.aberration]);

  useEffect(() => () => grade.dispose(), [grade]);

  useFrame(() => {
    const tuning = useTuning.getState();
    const wave = shock.current;
    if (wave && shockId.current !== fxRuntime.shock.id) {
      shockId.current = fxRuntime.shock.id;
      const { x, y, z, amplitude } = fxRuntime.shock;
      wave.position.set(x, y, z);
      wave.amplitude = amplitude;
      wave.explode();
    }
    const effect = bloom.current;
    if (effect) {
      effect.intensity =
        mix(tuning.bloom.intensityLight, tuning.bloom.intensityDark, flaskRuntime.theme) +
        flaskRuntime.flash * tuning.shatter.flash;
      effect.luminanceMaterial.threshold = tuning.bloom.threshold;
      effect.luminanceMaterial.smoothing = tuning.bloom.smoothing;
    }
    // Sous la fumée de T1, l'occlusion de la scène cachée ferait des taches : on l'éteint
    const pass = ao.current;
    if (pass) {
      const intensity = Math.round(tuning.post.aoIntensity * (1 - fxRuntime.smoke) * 100) / 100;
      if (pass.configuration.intensity !== intensity) pass.configuration.intensity = intensity;
    }
    // Cartes : mise au point sur CONTACT (plan z = 0), le reste se floute
    if (dof) {
      const k = Math.min(1, journeyRuntime.cards * tuning.post.dof);
      dof.blendMode.opacity.value = k;
      dof.bokehScale = tuning.post.dofBokeh * k;
      dof.cocMaterial.focusDistance = viewRuntime.distance;
      dof.cocMaterial.focusRange = tuning.post.dofRange;
    }
    applyGrade(grade, tuning);
  });

  if (preset.postprocessing === 'off') return null;
  return (
    <EffectComposer
      enabled={preset.postprocessing === 'always' || theme === 'dark' || inSpace}
      multisampling={preset.multisampling}
    >
      {preset.ao && (
        <N8AO ref={ao} halfRes quality="medium" aoRadius={post.aoRadius} intensity={post.aoIntensity} distanceFalloff={post.aoFalloff} />
      )}
      {dof && <primitive object={dof} />}
      <Bloom ref={bloom} mipmapBlur intensity={0.15} luminanceThreshold={0.95} luminanceSmoothing={0.3} radius={0.72} />
      {preset.shockwave && <ShockWave ref={shock} speed={1.6} maxRadius={1.1} waveSize={0.22} amplitude={0.06} />}
      <ChromaticAberration
        offset={aberrationOffset}
        radialModulation
        modulationOffset={post.aberrationStart}
      />
      <primitive object={grade} />
    </EffectComposer>
  );
}
