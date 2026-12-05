import { useEffect, useState } from 'react';
import * as THREE from 'three';

type Uniforms = Record<string, THREE.IUniform>;

/**
 * Crée un ShaderMaterial une seule fois, avec un objet `uniforms` dont la référence est garantie.
 * Passé en JSX (`<shaderMaterial uniforms={…} />`), R3F recopie les valeurs à la création :
 * les mises à jour faites ensuite dans useFrame n'atteindraient plus le programme.
 */
export function useShaderMaterial<U extends Uniforms>(
  factory: () => THREE.ShaderMaterialParameters & { uniforms: U },
): { material: THREE.ShaderMaterial; uniforms: U } {
  const [state] = useState(() => {
    const params = factory();
    return { material: new THREE.ShaderMaterial(params), uniforms: params.uniforms };
  });
  useEffect(() => () => state.material.dispose(), [state]);
  return state;
}
