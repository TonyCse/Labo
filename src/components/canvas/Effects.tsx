import { useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import type { BloomEffect } from 'postprocessing';
import { useRef } from 'react';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { QUALITY_PRESETS } from '@/config/experience';
import { mix } from '@/lib/math';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';

/**
 * Bloom à seuil élevé : seules les valeurs HDR (néon, liquide lumineux, reflets) diffusent.
 * Pas de tone mapping global (fond #F8F8F6 exact), pas de vignette.
 */
export function Effects() {
  const quality = useLab((s) => s.quality);
  const theme = useLab((s) => s.theme);
  const mode = QUALITY_PRESETS[quality].postprocessing;
  const multisampling = QUALITY_PRESETS[quality].multisampling;
  const bloom = useRef<BloomEffect>(null);

  useFrame(() => {
    const effect = bloom.current;
    if (!effect) return;
    const tuning = useTuning.getState().bloom;
    effect.intensity = mix(tuning.intensityLight, tuning.intensityDark, flaskRuntime.theme);
    effect.luminanceMaterial.threshold = tuning.threshold;
    effect.luminanceMaterial.smoothing = tuning.smoothing;
  });

  if (mode === 'off') return null;
  return (
    <EffectComposer enabled={mode === 'always' || theme === 'dark'} multisampling={multisampling}>
      <Bloom ref={bloom} mipmapBlur intensity={0.15} luminanceThreshold={0.95} luminanceSmoothing={0.3} radius={0.72} />
    </EffectComposer>
  );
}
