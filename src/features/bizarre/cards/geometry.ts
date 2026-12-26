import * as THREE from 'three';
import { CARD_ASPECT, CARD_CORNER } from './deck';

// Géométrie des cartes du contact (instanciée) : recto et verso en grilles (pliées dans le vertex shader,
// coins arrondis découpés dans le fragment shader), tranche le long du contour arrondi. Attributs : `aUV`
// (0 → 1 sur la carte), `aSide` (1 recto, -1 verso, 0 tranche), `aEdge` (tranche : normale du contour, côté).
// Attributs par instance (triés chaque image, du plus loin au plus près) : `iPos`, `iQuat`, `iBend`
// (courbures), `iData` (case, rayon de flou px, opacité, rang de la lettre ou -1), `iMore` (château : part
// 0 → 1, genre 0 penchée / 1 à plat / 2 carte vierge du formulaire, plan de l'ombre propre ou 0). L'ombre
// portée réutilise les mêmes attributs par instance sur un simple quad.

const COLS = 8;
const ROWS = 12;
const CORNER_STEPS = 6;

export interface CardInstances {
  count: number;
  pos: THREE.InstancedBufferAttribute;
  quat: THREE.InstancedBufferAttribute;
  bend: THREE.InstancedBufferAttribute;
  data: THREE.InstancedBufferAttribute;
  more: THREE.InstancedBufferAttribute;
}

export function createCardInstances(count: number): CardInstances {
  const make = (size: number) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    return a;
  };
  return { count, pos: make(3), quat: make(4), bend: make(2), data: make(4), more: make(4) };
}

function attach(geometry: THREE.InstancedBufferGeometry, inst: CardInstances) {
  geometry.setAttribute('iPos', inst.pos);
  geometry.setAttribute('iQuat', inst.quat);
  geometry.setAttribute('iBend', inst.bend);
  geometry.setAttribute('iData', inst.data);
  geometry.setAttribute('iMore', inst.more);
  geometry.instanceCount = inst.count;
}

/** Contour arrondi de la carte (uv), dans le sens trigonométrique, avec la normale sortante. */
function outline() {
  const w = 1;
  const h = 1 / CARD_ASPECT;
  const r = CARD_CORNER;
  const pts: { u: number; v: number; nx: number; ny: number }[] = [];
  const corners = [
    [w / 2 - r, -h / 2 + r, -Math.PI / 2],
    [w / 2 - r, h / 2 - r, 0],
    [-w / 2 + r, h / 2 - r, Math.PI / 2],
    [-w / 2 + r, -h / 2 + r, Math.PI],
  ];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= CORNER_STEPS; i++) {
      const a = a0 + (i / CORNER_STEPS) * (Math.PI / 2);
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      pts.push({ u: (cx + nx * r) / w + 0.5, v: (cy + ny * r) / h + 0.5, nx, ny });
    }
  }
  return pts;
}

export function createCardGeometry(inst: CardInstances) {
  const uv: number[] = [];
  const side: number[] = [];
  const edge: number[] = [];
  const index: number[] = [];
  // Recto (+z, sens trigonométrique vu de devant) puis verso (inversé)
  for (const s of [1, -1]) {
    const base = uv.length / 2;
    for (let j = 0; j <= ROWS; j++) {
      for (let i = 0; i <= COLS; i++) {
        uv.push(i / COLS, j / ROWS);
        side.push(s);
        edge.push(0, 0, 0);
      }
    }
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const a = base + j * (COLS + 1) + i;
        const b = a + 1;
        const c = a + COLS + 1;
        const d = c + 1;
        if (s > 0) index.push(a, b, d, a, d, c);
        else index.push(a, d, b, a, c, d);
      }
    }
  }
  // Tranche : deux rangées (z +, z -) le long du contour, normales sortantes
  const ring = outline();
  const base = uv.length / 2;
  for (const p of ring) {
    for (const z of [1, -1]) {
      uv.push(p.u, p.v);
      side.push(0);
      edge.push(p.nx, p.ny, z);
    }
  }
  const n = ring.length;
  for (let i = 0; i < n; i++) {
    const a = base + 2 * i;
    const b = base + 2 * ((i + 1) % n);
    // a : z+, a+1 : z- ; vue de dehors, le contour va dans le sens trigonométrique
    index.push(a + 1, b + 1, b, a + 1, b, a);
  }
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('aUV', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  geometry.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 3));
  // `position` : exigée par three (nombre de sommets), inutilisée par le shader
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array((uv.length / 2) * 3), 3));
  geometry.setIndex(index);
  attach(geometry, inst);
  return geometry;
}

/** Quad de l'ombre portée (coins -1 → 1). */
export function createShadowGeometry(inst: CardInstances) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  attach(geometry, inst);
  return geometry;
}
