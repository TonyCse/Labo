import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer, ShockWave } from '@react-three/postprocessing';
import type { BloomEffect, ShockWaveEffect } from 'postprocessing';
import { useRef } from 'react';
import { useContactVariant } from '@/components/contact/contactVariant';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { QUALITY_PRESETS } from '@/config/experience';
import { mix } from '@/lib/math';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { fxRuntime } from './fxRuntime';

/**
 * Bloom à seuil élevé : seules les valeurs HDR (néon, liquide lumineux, reflets) diffusent.
 * Pas de tone mapping global (fond #F8F8F6 exact), pas de vignette. Onde de choc (explosion du
 * ballon) montée seulement avec cette variante, hors qualité basse.
 */
export function Effects() {
  const quality = useLab((s) => s.quality);
  const theme = useLab((s) => s.theme);
  // Le tunnel est toujours nocturne : bloom actif même en qualité basse et en mode clair
  const inSpace = useLab((s) => s.phase === 'tunnel');
  const mode = QUALITY_PRESETS[quality].postprocessing;
  const multisampling = QUALITY_PRESETS[quality].multisampling;
  const bloom = useRef<BloomEffect>(null);
  const shock = useRef<ShockWaveEffect>(null);
  const shockId = useRef(fxRuntime.shock.id);
  const withShock = useContactVariant((s) => s.variant === 'balloon') && QUALITY_PRESETS[quality].shockwave;

  useFrame(() => {
    const wave = shock.current;
    if (wave && shockId.current !== fxRuntime.shock.id) {
      shockId.current = fxRuntime.shock.id;
      const { x, y, z } = fxRuntime.shock;
      wave.position.set(x, y, z);
      wave.amplitude = useTuning.getState().balloon.shockAmplitude;
      wave.explode();
    }
    const effect = bloom.current;
    if (!effect) return;
    const tuning = useTuning.getState().bloom;
    effect.intensity =
      mix(tuning.intensityLight, tuning.intensityDark, flaskRuntime.theme) +
      flaskRuntime.flash * useTuning.getState().explosion.flash;
    effect.luminanceMaterial.threshold = tuning.threshold;
    effect.luminanceMaterial.smoothing = tuning.smoothing;
  });

  if (mode === 'off') return null;
  return (
    <EffectComposer enabled={mode === 'always' || theme === 'dark' || inSpace} multisampling={multisampling}>
      <Bloom ref={bloom} mipmapBlur intensity={0.15} luminanceThreshold={0.95} luminanceSmoothing={0.3} radius={0.72} />
      {withShock && <ShockWave ref={shock} speed={1.6} maxRadius={1.1} waveSize={0.22} amplitude={0.06} />}
    </EffectComposer>
  );
}
