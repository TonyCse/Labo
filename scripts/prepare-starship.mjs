// Prépare le vaisseau du demi-tour de /bizarre (tunnel, à gauche du trou noir) pour le web :
//  1. matériaux spec/gloss (plus supportés par three) ramenés à metal/rough : diffuse en couleur de base,
//     spéculaire (gris) en KHR_materials_specular, émission gardée, occlusion retirée (copie du rouge de la
//     diffuse) ;
//  2. graphe aplati, transforms appliqués aux sommets, normales retirées (facettes calculées par le shader :
//     coque à arêtes vives, et sans elles les sommets se partagent, la simplification devient possible),
//     primitives jointes par matériau ;
//  3. normalisé : 1 unité de long, nez vers +x, haut vers +y, centré ;
//  4. simplifié (meshoptimizer), coordonnées de texture ramenées dans [0, 1] (quantifiables : décalage et
//     échelle par matériau dans les constantes), textures en WebP réduites, quantifié et compressé (meshopt,
//     décodeur de three).
//
// Source : assets/models/starship/source/ (« Invictus Class Star Cruiser » de Conner Bentley, CC BY-NC-SA 4.0,
// hors du dépôt) → public/models/starship/starship.glb + src/features/bizarre/tunnel/starship.constants.ts.
// Usage : npm run bizarre:starship
import { getBounds, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsSpecular } from '@gltf-transform/extensions';
import { clearNodeTransform, flatten, join, meshopt, prune, simplify, textureCompress, transformMesh, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { createRequire } from 'node:module';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// sharp vient de gltf-transform (ndarray-pixels) : pas de dépendance de plus
const require = createRequire(import.meta.url);
const sharp = require('sharp');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE = path.join(ROOT, 'assets/models/starship/source/scene.gltf');
const OUTPUT = path.join(ROOT, 'public/models/starship/starship.glb');
const CONSTANTS = path.join(ROOT, 'src/features/bizarre/tunnel/starship.constants.ts');
/** Part des triangles visée et erreur tolérée (part de la taille du vaisseau) : il est vu de loin. */
const SIMPLIFY = { ratio: Number(process.env.RATIO ?? 0.1), error: Number(process.env.ERR ?? 0.001) };
/** Côté des textures : couleur et émission, spéculaire (détail fin, moins utile de loin). */
const SIZE = { base: 1024, specular: 512 };

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;

const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const doc = await io.read(SOURCE);
const root = doc.getRoot();
const primitives = () => root.listMeshes().flatMap((mesh) => mesh.listPrimitives());
const triangles = () => primitives().reduce((n, p) => n + (p.getIndices()?.getCount() ?? 0) / 3, 0);
const before = triangles();

// 1. Matériaux
const specularExtension = doc.createExtension(KHRMaterialsSpecular);
for (const material of root.listMaterials()) {
  const sg = material.getExtension('KHR_materials_pbrSpecularGlossiness');
  if (!sg) continue;
  const diffuse = sg.getDiffuseTexture();
  const specular = sg.getSpecularGlossinessTexture();
  material.setBaseColorFactor(sg.getDiffuseFactor());
  material.setMetallicFactor(0);
  material.setRoughnessFactor(1 - sg.getGlossinessFactor());
  // Sans carte (`Main_hull` : tourelles du château) : spéculaire nul dans la source, gardé en facteur
  if (diffuse) material.setBaseColorTexture(diffuse);
  const spec = specularExtension.createSpecular().setSpecularColorFactor(sg.getSpecularFactor());
  if (specular) spec.setSpecularColorTexture(specular);
  material.setExtension('KHR_materials_specular', spec);
  material.setOcclusionTexture(null);
  material.setDoubleSided(true);
  material.setExtension('KHR_materials_pbrSpecularGlossiness', null);
}
for (const extension of root.listExtensionsUsed()) {
  if (extension.extensionName === 'KHR_materials_pbrSpecularGlossiness') extension.dispose();
}

// 2. Graphe aplati, transforms dans les sommets, sans normales
await doc.transform(flatten());
for (const node of root.listNodes()) if (node.getMesh()) clearNodeTransform(node);
for (const prim of primitives()) prim.setAttribute('NORMAL', null);

// 3. Normalisation : nez (+z de la source) vers +x, centré, 1 unité de long
let box = getBounds(root.listScenes()[0]);
const length = box.max[2] - box.min[2];
const center = box.min.map((v, i) => (v + box.max[i]) / 2);
const k = 1 / length;
// Rotation de +90° autour de y (z → x, x → -z) et échelle, après recentrage (matrice par colonnes)
const matrix = [0, 0, -k, 0, 0, k, 0, 0, k, 0, 0, 0, -center[2] * k, -center[1] * k, center[0] * k, 1];
for (const mesh of root.listMeshes()) transformMesh(mesh, matrix);

await doc.transform(prune(), weld(), join({ keepNamed: false }), simplify({ simplifier: MeshoptSimplifier, ratio: SIMPLIFY.ratio, error: SIMPLIFY.error }), prune());

// 4. Coordonnées de texture dans [0, 1] (répétées dans la source : le shader rejoue décalage et échelle)
const uv = {};
for (const prim of primitives()) {
  const name = prim.getMaterial()?.getName() ?? '';
  const accessor = prim.getAttribute('TEXCOORD_0');
  if (!accessor) continue;
  const min = accessor.getMin([]);
  const max = accessor.getMax([]);
  const offset = min.map((v) => Math.floor(v * 64) / 64);
  const scale = max.map((v, i) => Math.ceil((v - offset[i]) * 64) / 64 || 1);
  const array = accessor.getArray();
  for (let i = 0; i < array.length; i += 2) {
    array[i] = (array[i] - offset[0]) / scale[0];
    array[i + 1] = (array[i + 1] - offset[1]) / scale[1];
  }
  accessor.setArray(array);
  uv[name] = [...offset, ...scale];
}

// 5. Textures (WebP) et compression
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /specular/, resize: [SIZE.specular, SIZE.specular], quality: 80 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', slots: /baseColor|emissive/, resize: [SIZE.base, SIZE.base], quality: 86 }),
  meshopt({ encoder: MeshoptEncoder, level: 'high' }),
);

box = getBounds(root.listScenes()[0]);
const after = triangles();
const vertices = primitives().reduce((n, p) => n + p.getAttribute('POSITION').getCount(), 0);
await mkdir(path.dirname(OUTPUT), { recursive: true });
await io.write(OUTPUT, doc);
const bytes = (await stat(OUTPUT)).size;

const round = (v) => Math.round(v * 1e4) / 1e4;
await writeFile(
  CONSTANTS,
  `// Généré par scripts/prepare-starship.mjs (npm run bizarre:starship) : ne pas éditer.
/**
 * Vaisseau du demi-tour : « Invictus Class Star Cruiser » de Conner Bentley (Sketchfab), CC BY-NC-SA 4.0 :
 * crédit obligatoire, aucun usage commercial sans son accord, version modifiée sous la même licence.
 * Modèle normalisé : 1 unité de long, nez vers +x, haut vers +y, centré ; sans normales (facettes) ;
 * coordonnées de texture ramenées dans [0, 1] : uv source = uv × (z, w) + (x, y), par matériau (\`uv\`).
 */
export const STARSHIP_MODEL = {
  url: '/models/starship/starship.glb',
  min: [${box.min.map(round).join(', ')}] as const,
  max: [${box.max.map(round).join(', ')}] as const,
  triangles: ${after},
  uv: {
${Object.entries(uv)
  .map(([name, v]) => `    ${JSON.stringify(name)}: [${v.map(round).join(', ')}] as const,`)
  .join('\n')}
  } as Record<string, readonly [number, number, number, number]>,
  credit: {
    title: 'Invictus Class Star Cruiser',
    source: 'https://sketchfab.com/3d-models/invictus-class-star-cruiser-8ba24769c02b401d88f50655505c92be',
    author: 'Conner Bentley',
    authorUrl: 'https://sketchfab.com/connerbentley',
    license: 'CC BY-NC-SA 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
  },
};
`,
  'utf8',
);

console.log(`triangles ${before} → ${after}, sommets ${vertices}`);
console.log(`bornes ${box.min.map(round)} / ${box.max.map(round)}`);
console.log(`${path.relative(ROOT, OUTPUT)} : ${(bytes / 1024).toFixed(0)} Ko`);
for (const texture of root.listTextures()) console.log(`  ${texture.getURI() || texture.getName()} ${(texture.getImage().byteLength / 1024).toFixed(0)} Ko`);
