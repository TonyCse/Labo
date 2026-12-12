import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { rgbToThree, towards } from '@/lib/colors';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { balloonColor } from './variants/balloon/balloonColor';

// Voile du passage de la lumière, au bout du tunnel (plein écran, dessiné en dernier), teinté du rose
// du ballon : « au bout du tunnel, c'est rose ». Porte aussi l'éclair de l'explosion du ballon.

const VEIL_VS = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const VEIL_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
void main() {
  gl_FragColor = vec4(uColor, uAlpha);
  #include <colorspace_fragment>
}`;

export function ExitVeil() {
  const veil = useRef<THREE.Mesh>(null);
  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VEIL_VS,
    fragmentShader: VEIL_FS,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color('#ffffff') },
      uAlpha: { value: 0 },
    },
  }));

  useEffect(() => {
    const apply = () => rgbToThree(towards(balloonColor(), '#ffffff', 0.42), uniforms.uColor.value);
    apply();
    const offRecipe = useLab.subscribe((s) => s.recipeColor, apply);
    const offTuning = useTuning.subscribe((s, previous) => {
      if (s.balloon.color !== previous.balloon.color || s.balloon.useRecipeColor !== previous.balloon.useRecipeColor) apply();
    });
    return () => {
      offRecipe();
      offTuning();
    };
  }, [uniforms]);

  useFrame(() => {
    const alpha = Math.max(universeRuntime.whiteout * useTuning.getState().universe.whiteout, universeRuntime.flash);
    uniforms.uAlpha.value = alpha;
    if (veil.current) veil.current.visible = alpha > 0.002;
  }, -1);

  return (
    <mesh ref={veil} material={material} renderOrder={2000} frustumCulled={false} visible={false} userData={{ precompile: true }}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
