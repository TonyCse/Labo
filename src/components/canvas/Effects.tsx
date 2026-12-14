import { useFrame } from '@react-three/fiber';
import { Bloom, ChromaticAberration, EffectComposer, N8AO, ShockWave } from '@react-three/postprocessing';
import type { BloomEffect, ShockWaveEffect } from 'postprocessing';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { QUALITY_PRESETS } from '@/config/experience';
import { mix } from '@/lib/math';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { fxRuntime } from './fxRuntime';
import { applyGrade, GradeEffect } from './GradeEffect';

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
