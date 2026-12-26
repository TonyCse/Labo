import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Géométrie de la fiole de /bizarre : le modèle de l'accueil (GLB, double paroi), ramené au centre du
// ballon, col allongé ou affiné selon la maquette, et lèvre roulée (tore) fusionnée au col.
// Unités du modèle : ballon de rayon extérieur 0,608, axe du col selon +y.

/** Mesures du modèle (cf. `src/components/flask/flask.constants.ts`). */
export const MODEL = {
  outerRadius: 0.60818,
  innerRadius: 0.56612,
  neckInner: 0.1414,
  neckOuter: 0.18127,
  /** Le col quitte le congé : en dessous, rien ne bouge. */
  neckBase: 0.6,
  /** Début de l'affinement du col (haut du congé). */
  neckFlare: 0.56,
  top: 1.38807,
} as const;

export interface NeckShape {
  /** Allongement du col au-dessus de `neckBase` (1 = modèle). */
  length: number;
  /** Échelle radiale du col (1 = modèle). */
  width: number;
}

export interface LipShape {
  /** Rayon du tore (axe du col → âme du tore), épaisseur, hauteur (unités du modèle, col non allongé). */
  radius: number;
  tube: number;
  y: number;
}

/** Hauteur d'un point du col une fois le col allongé. */
export function neckY(y: number, neck: NeckShape) {
  return y <= MODEL.neckBase ? y : MODEL.neckBase + (y - MODEL.neckBase) * neck.length;
}

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Copie flottante des positions et normales (le GLB est quantifié en entiers normalisés). */
function floatCopy(source: THREE.BufferGeometry, offsetY: number) {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) {
    const attribute = source.getAttribute(name);
    const floats = new Float32Array(attribute.count * 3);
    for (let i = 0; i < attribute.count; i++) {
      for (let c = 0; c < 3; c++) floats[i * 3 + c] = attribute.getComponent(i, c);
      if (name === 'position') floats[i * 3 + 1] += offsetY;
    }
    out.setAttribute(name, new THREE.BufferAttribute(floats, 3));
  }
  if (source.index) out.setIndex(source.index.clone());
  return out;
}

/**
 * Fiole complète : modèle recentré (`offsetY` = position du nœud du GLB), col déformé, lèvre roulée.
 * Les normales du col restent celles du modèle (déformation douce, cylindre).
 */
export function buildFlaskGeometry(source: THREE.BufferGeometry, offsetY: number, neck: NeckShape, lip: LipShape) {
  const flask = floatCopy(source, offsetY);
  const position = flask.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const w = 1 + (neck.width - 1) * smoothstep(MODEL.neckFlare, MODEL.neckBase + 0.15, y);
    position.setXYZ(i, position.getX(i) * w, neckY(y, neck), position.getZ(i) * w);
  }
  const torus = new THREE.TorusGeometry(lip.radius * neck.width, lip.tube, 24, 128);
  torus.rotateX(Math.PI / 2);
  torus.translate(0, neckY(lip.y, neck), 0);
  torus.deleteAttribute('uv');
  const merged = mergeGeometries([flask, torus]) ?? flask;
  if (merged !== flask) flask.dispose();
  torus.dispose();
  merged.computeBoundingSphere();
  return merged;
}
