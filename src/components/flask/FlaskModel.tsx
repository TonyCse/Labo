/*
Généré par https://github.com/pmndrs/gltfjsx puis adapté (hook au lieu d'un composant, chemin corrigé).
Commande : npx gltfjsx@6.5.3 public/models/flask/flask.glb --types --output src/components/flask/FlaskModel.tsx --root /models/flask/
Author: Lxnely_Andy (https://sketchfab.com/lxnely_andy)
License: SKETCHFAB Standard (https://sketchfab.com/licenses)
Source: https://sketchfab.com/3d-models/simple-lab-round-bottom-flask-f3485f7acc44458997e77463f73b422b
Title: Simple Lab Round Bottom Flask
*/
import * as THREE from 'three';
import { useGLTF } from '@react-three/drei';

export const FLASK_MODEL_URL = '/models/flask/flask.glb';

/**
 * Mesh de la fiole (GLB préparé par scripts/prepare-flask.mjs).
 * Sa position compense la quantification : l'origine reste le centre du ballon.
 * Draco désactivé (le GLB est compressé en meshopt, décodeur local).
 */
export function useFlaskMesh(): THREE.Mesh {
  const { nodes } = useGLTF(FLASK_MODEL_URL, false, true);
  const flask = nodes.Flask;
  if (!(flask instanceof THREE.Mesh)) throw new Error('flask.glb : nœud « Flask » introuvable');
  return flask;
}

export function preloadFlaskModel() {
  useGLTF.preload(FLASK_MODEL_URL, false, true);
}
