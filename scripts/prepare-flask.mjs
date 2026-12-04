// Prépare le modèle de la fiole pour le web :
//  1. remplace le matériau spec/gloss (plus supporté par three) par un matériau neutre,
//  2. applique les transforms Sketchfab dans les sommets,
//  3. normalise : 2 unités de haut, origine au centre du ballon,
//  4. compresse (quantification + meshopt, décodeur inclus dans three),
//  5. mesure les parois et écrit src/components/flask/flask.constants.ts.
//
// Usage : npm run flask:prepare
// Option : FLASK_RAW_OUT=<chemin.glb> écrit aussi une version non compressée (debug / gltfjsx).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { clearNodeTransform, flatten, meshopt, prune, transformMesh, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'assets/models/flask/source/scene.gltf');
const OUTPUT = path.join(ROOT, 'public/models/flask/flask.glb');
const CONSTANTS = path.join(ROOT, 'src/components/flask/flask.constants.ts');
const TARGET_HEIGHT = 2;
const PROFILE_TOLERANCE = 0.0006; // tolérance Douglas–Peucker (unités scène)

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const doc = await io.read(SOURCE);
const root = doc.getRoot();

// 1. Matériau neutre (le verre est remplacé au runtime par MeshTransmissionMaterial)
const glass = doc.createMaterial('Glass').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setRoughnessFactor(0.05);
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) prim.setMaterial(glass);
}
for (const mat of root.listMaterials()) if (mat !== glass) mat.dispose();
for (const ext of root.listExtensionsUsed()) {
  if (ext.extensionName === 'KHR_materials_pbrSpecularGlossiness') ext.dispose();
}

// 2. Graphe aplati, transforms appliqués aux sommets
await doc.transform(flatten());
const meshNodes = root.listNodes().filter((n) => n.getMesh());
if (meshNodes.length !== 1) throw new Error(`Un seul mesh attendu, trouvé : ${meshNodes.length}`);
const node = meshNodes[0];
clearNodeTransform(node);
node.setName('Flask');
const mesh = node.getMesh();
mesh.setName('Flask');
await doc.transform(prune());

const prim = mesh.listPrimitives()[0];

/** Lit positions et normales dans des tableaux plats. */
function readVertices() {
  const pos = prim.getAttribute('POSITION');
  const nor = prim.getAttribute('NORMAL');
  const count = pos.getCount();
  const P = new Float64Array(count * 3);
  const N = new Float64Array(count * 3);
  const a = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    pos.getElement(i, a);
    P.set(a, i * 3);
    nor.getElement(i, a);
    N.set(a, i * 3);
  }
  return { P, N, count };
}

/** Ajuste une sphère centrée sur l'axe Y (x = z = 0) : x²+y²+z² = 2·b·y + k. */
function fitAxisSphere(points) {
  let syy = 0, sy = 0, n = 0, syf = 0, sf = 0;
  for (const [x, y, z] of points) {
    const f = x * x + y * y + z * z;
    syy += 4 * y * y;
    sy += 2 * y;
    syf += 2 * y * f;
    sf += f;
    n += 1;
  }
  const det = syy * n - sy * sy;
  const b = (syf * n - sy * sf) / det;
  const k = (syy * sf - sy * syf) / det;
  const radius = Math.sqrt(k + b * b);
  let min = Infinity, max = -Infinity;
  for (const [x, y, z] of points) {
    const d = Math.hypot(x, y - b, z);
    min = Math.min(min, d);
    max = Math.max(max, d);
  }
  return { cy: b, radius, min, max };
}

// 3. Mesure du ballon (unités source)
let { P, N, count } = readVertices();
let ymin = Infinity, ymax = -Infinity, rmax = 0;
for (let i = 0; i < count; i++) {
  const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
  ymin = Math.min(ymin, y);
  ymax = Math.max(ymax, y);
  rmax = Math.max(rmax, Math.hypot(x, z));
}

/** Sélectionne les sommets du ballon par paroi (normale vers l'extérieur ou vers le centre). */
function ballShells(cy, radius) {
  const outer = [], inner = [];
  for (let i = 0; i < count; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    if (y - cy > 0.75 * radius) continue; // au-dessus : congé ballon/col
    const facing = N[i * 3] * x + N[i * 3 + 1] * (y - cy) + N[i * 3 + 2] * z;
    (facing >= 0 ? outer : inner).push([x, y, z]);
  }
  return { outer, inner };
}

let cy = ymin + rmax;
let radius = rmax;
let fitOuter, fitInner;
for (let pass = 0; pass < 3; pass++) {
  const shells = ballShells(cy, radius);
  fitOuter = fitAxisSphere(shells.outer);
  fitInner = fitAxisSphere(shells.inner);
  cy = fitOuter.cy;
  radius = fitOuter.radius;
}

const scale = TARGET_HEIGHT / (ymax - ymin);
// Matrice colonne-major : mise à l'échelle autour du centre du ballon
const matrix = [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, 0, -scale * cy, 0, 1];
transformMesh(mesh, matrix);
await doc.transform(weld());

// 4. Profils (r, y) normalisés, par anneau de sommets et par paroi
({ P, N, count } = readVertices());
const rOut = fitOuter.radius * scale;
const rings = new Map();
for (let i = 0; i < count; i++) {
  const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
  const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2];
  // Ballon : orientation par rapport au centre ; col : par rapport à l'axe
  const facing = y < 0.75 * rOut ? nx * x + ny * y + nz * z : nx * x + nz * z;
  const side = facing >= 0 ? 'outer' : 'inner';
  const key = `${side}:${Math.round(y * 2e4)}`;
  const ring = rings.get(key) ?? { side, y: 0, r: 0, n: 0 };
  ring.y += y;
  ring.r += Math.hypot(x, z);
  ring.n += 1;
  rings.set(key, ring);
}

function profileOf(side) {
  return [...rings.values()]
    .filter((ring) => ring.side === side)
    .map((ring) => [ring.r / ring.n, ring.y / ring.n])
    .sort((a, b) => a[1] - b[1]);
}

/** Simplification Douglas–Peucker d'une polyligne 2D. */
function simplify(points, eps) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1;
  let maxD = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = Math.abs((by - ay) * px - (bx - ax) * py + bx * ay - by * ax) / len;
    if (d > maxD) {
      maxD = d;
      index = i;
    }
  }
  if (maxD <= eps) return [points[0], points[points.length - 1]];
  return [...simplify(points.slice(0, index + 1), eps).slice(0, -1), ...simplify(points.slice(index), eps)];
}

const outerProfile = simplify(profileOf('outer'), PROFILE_TOLERANCE);
const innerProfile = simplify(profileOf('inner'), PROFILE_TOLERANCE);
const topY = (ymax - cy) * scale;
const bottomY = (ymin - cy) * scale;
const rawOuter = profileOf('outer');
const rawInner = profileOf('inner');

// Col : partie cylindrique entre le haut du ballon et la lèvre
const neckBand = (profile) => profile.filter(([, y]) => y > rOut * 1.05 && y < topY - 0.12);
const neckOuter = Math.min(...neckBand(rawOuter).map(([r]) => r));
const neckInner = Math.min(...neckBand(rawInner).map(([r]) => r));
const lipOuter = Math.max(...rawOuter.filter(([, y]) => y > topY - 0.2).map(([r]) => r));
// Base du col : premier anneau extérieur (en montant) dont le rayon tombe sous 1,1 × rayon du col
const neckBaseY = rawOuter.find(([r, y]) => y > 0 && r < neckOuter * 1.1)?.[1] ?? rOut;
// Jonction : premier anneau extérieur qui quitte la sphère de plus de 1 %
const junctionY =
  rawOuter.find(([r, y]) => y > 0 && Math.abs(r - Math.sqrt(Math.max(rOut * rOut - y * y, 0))) > 0.01 * rOut)?.[1] ??
  rOut;

const round = (v) => Math.round(v * 1e5) / 1e5;
const fmtProfile = (profile) => profile.map(([r, y]) => `  [${round(r)}, ${round(y)}],`).join('\n');

const constants = `// Fichier généré par scripts/prepare-flask.mjs — ne pas modifier à la main.
// Unités scène : fiole de ${TARGET_HEIGHT} unités de haut, origine au centre du ballon.

/** Facteur appliqué aux unités du modèle source. */
export const FLASK_SOURCE_SCALE = ${scale.toPrecision(8)};

export const FLASK = {
  height: ${TARGET_HEIGHT},
  /** Pôle bas extérieur et sommet de la lèvre. */
  bottomY: ${round(bottomY)},
  topY: ${round(topY)},
  ball: {
    center: [0, 0, 0] as const,
    /** Rayons ajustés (moindres carrés) des parois extérieure et intérieure. */
    outerRadius: ${round(fitOuter.radius * scale)},
    innerRadius: ${round(fitInner.radius * scale)},
    /** Distance minimale paroi intérieure ↔ centre (marge de sécurité du liquide). */
    innerRadiusMin: ${round(fitInner.min * scale)},
  },
  /** Épaisseur du verre au niveau du ballon. */
  wallThickness: ${round((fitOuter.radius - fitInner.radius) * scale)},
  neck: {
    /** Hauteur où le congé rejoint le col, et où le profil quitte la sphère. */
    baseY: ${round(neckBaseY)},
    junctionY: ${round(junctionY)},
    outerRadius: ${round(neckOuter)},
    innerRadius: ${round(neckInner)},
  },
  lip: {
    outerRadius: ${round(lipOuter)},
  },
} as const;

export type ProfilePoint = readonly [r: number, y: number];

/** Profil de la paroi extérieure (bas → haut), pour LatheGeometry. */
export const FLASK_OUTER_PROFILE: readonly ProfilePoint[] = [
${fmtProfile(outerProfile)}
];

/** Profil de la paroi intérieure (bas → haut), pour LatheGeometry. */
export const FLASK_INNER_PROFILE: readonly ProfilePoint[] = [
${fmtProfile(innerProfile)}
];
`;

await mkdir(path.dirname(CONSTANTS), { recursive: true });
await writeFile(CONSTANTS, constants, 'utf8');

// 5. Version non compressée optionnelle, puis compression meshopt
if (process.env.FLASK_RAW_OUT) {
  await io.write(path.resolve(process.env.FLASK_RAW_OUT), doc);
}
await doc.transform(
  meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 14 }),
);
await mkdir(path.dirname(OUTPUT), { recursive: true });
await io.write(OUTPUT, doc);

const { size } = await stat(OUTPUT);
console.log('Fiole préparée');
console.log(`  sortie        ${path.relative(ROOT, OUTPUT)} (${(size / 1024).toFixed(1)} Ko)`);
console.log(`  constantes    ${path.relative(ROOT, CONSTANTS)}`);
console.log(`  échelle       ${scale.toPrecision(6)}  (centre source y = ${cy.toFixed(3)})`);
console.log(
  `  ballon        R_ext ${(fitOuter.radius * scale).toFixed(4)} [${(fitOuter.min * scale).toFixed(4)}–${(fitOuter.max * scale).toFixed(4)}]` +
    `  R_int ${(fitInner.radius * scale).toFixed(4)} [${(fitInner.min * scale).toFixed(4)}–${(fitInner.max * scale).toFixed(4)}]`,
);
console.log(`  col           r_ext ${neckOuter.toFixed(4)}  r_int ${neckInner.toFixed(4)}  base y ${neckBaseY.toFixed(4)}  jonction y ${junctionY.toFixed(4)}`);
console.log(`  lèvre         r_ext ${lipOuter.toFixed(4)}  sommet y ${topY.toFixed(4)}  pôle bas y ${bottomY.toFixed(4)}`);
console.log(`  profils       ext ${outerProfile.length} pts (sur ${rawOuter.length})  int ${innerProfile.length} pts (sur ${rawInner.length})`);
