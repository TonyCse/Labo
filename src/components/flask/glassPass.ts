import * as THREE from 'three';

// Le MeshTransmissionMaterial re-rend la scène dans un FBO en remplaçant le matériau
// de la fiole par un DiscardMaterial. Les objets posés devant le verre (graduations,
// liseré néon, vapeur) ne doivent pas apparaître tels quels dans ce FBO, sinon on les
// verrait deux fois : une fois en direct, une fois réfractés à travers le verre.

export const glassPass: { mesh: THREE.Mesh | null; material: THREE.Material | null } = {
  mesh: null,
  material: null,
};

/**
 * Vrai pendant les passes de rendu internes du verre (FBO de transmission) : verre remplacé par
 * le DiscardMaterial, ou dessiné en faces arrière dans le FBO principal (option `backside`).
 */
export function isGlassPass(): boolean {
  const { mesh, material } = glassPass;
  if (mesh === null || material === null) return false;
  return mesh.material !== material || material.side === THREE.BackSide;
}

type UniformMaterial = THREE.Material & {
  uniforms?: Record<string, THREE.IUniform>;
  uniformsNeedUpdate?: boolean;
};

/**
 * À brancher sur `onBeforeRender` : renseigne l'uniform `uGlassPass` (0/1) avant chaque dessin.
 * `uniformsNeedUpdate` force l'envoi des uniforms même si le matériau n'a pas changé.
 */
export function flagGlassPass(
  _renderer: THREE.WebGLRenderer,
  _scene: THREE.Scene,
  _camera: THREE.Camera,
  _geometry: THREE.BufferGeometry,
  material: THREE.Material,
): void {
  const m = material as UniformMaterial;
  if (!m.uniforms?.uGlassPass) return;
  m.uniforms.uGlassPass.value = isGlassPass() ? 1 : 0;
  m.uniformsNeedUpdate = true;
}
