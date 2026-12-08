import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { rgbToThree, towards } from '@/lib/colors';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { useContactVariant } from './contactVariant';
import { variantDef } from './variants/registry';

// Voile du passage de la lumière, au bout du tunnel : commun à toutes les variantes du contact
// (plein écran, dessiné en dernier), teinté d'un soupçon de la formule, ou de la teinte de la
// variante (ballon : « au bout du tunnel, c'est rose »). Porte aussi l'éclair de l'explosion.

const FALLBACK_COLOR = '#9B5CFF';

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
    const apply = () => {
      const tint = variantDef(useContactVariant.getState().variant).tint?.();
      const color = tint
        ? towards(tint, '#ffffff', 0.42)
        : towards(useLab.getState().recipeColor ?? FALLBACK_COLOR, '#ffffff', 0.9);
      rgbToThree(color, uniforms.uColor.value);
    };
    apply();
    const offRecipe = useLab.subscribe((s) => s.recipeColor, apply);
    const offVariant = useContactVariant.subscribe((s) => s.variant, apply);
    return () => {
      offRecipe();
      offVariant();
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
