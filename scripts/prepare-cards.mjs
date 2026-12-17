// Prépare le jeu de cartes (« 52-Card Deck », Anthony Yanez, CC BY 4.0) pour la scène des cartes :
//  1. lit le glTF source (assets/models/cards/source/scene.gltf) : une carte = recto, verso, tranche,
//  2. copie chaque recto sous un nom court (public/models/cards/faces/7h.jpg, qs.jpg, 10d.jpg…),
//     le dos et sa carte de normales (back.jpg, back-normal.png),
//  3. mesure les proportions de la carte (largeur / hauteur, épaisseur) et écrit
//     src/components/contact/variants/cards/cards.constants.ts.
// La géométrie du modèle (plaque à 16 sommets) n'est pas reprise : la scène garde sa carte subdivisée
// (flexion, coin corné), aux proportions du modèle.
//
// Usage : npm run cards:prepare
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_DIR = path.join(ROOT, 'assets/models/cards/source');
const OUTPUT_DIR = path.join(ROOT, 'public/models/cards');
const CONSTANTS = path.join(ROOT, 'src/components/contact/variants/cards/cards.constants.ts');

/** Teinte unie de la tranche (07_-_Default_baseColor.jpeg, moyenne des pixels). */
const EDGE_COLOR = '#1F0D7B';
/** Rayon des coins dessinés sur les faces (px de l'image source, mesuré sur les recto). */
const FACE_CORNER_PX = 20;

const RANKS = {
  Ace: 'a', Two: '2', Three: '3', Four: '4', Five: '5', Six: '6', Seven: '7',
  Eight: '8', Eigh: '8', Nine: '9', Ten: '10', Jack: 'j', Queen: 'q', King: 'k',
};
const SUITS = { Spades: 's', Hearts: 'h', Diamonds: 'd', Clubs: 'c' };

const gltf = JSON.parse(await readFile(path.join(SOURCE_DIR, 'scene.gltf'), 'utf8'));

const textureUri = (material) => gltf.images[gltf.textures[material.pbrMetallicRoughness.baseColorTexture.index].source].uri;
const materialOf = (nodeIndex) => gltf.materials[gltf.meshes[gltf.nodes[nodeIndex].mesh].primitives[0].material];

/** Taille d'une image JPEG ou PNG (en-têtes). */
function imageSize(bytes) {
  if (bytes.readUInt32BE(0) === 0x89504e47) return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  let i = 2;
  while (i < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker >= 0xc0 && marker <= 0xc2) return [bytes.readUInt16BE(i + 7), bytes.readUInt16BE(i + 5)];
    i += 2 + bytes.readUInt16BE(i + 2);
  }
  throw new Error('Taille d’image introuvable');
}

// Une carte : nœud à trois enfants (verso « 01 - Default », recto, tranche « 07 - Default »)
const cards = gltf.nodes.filter((node) => node.children?.length === 3 && / of /.test(node.name));
if (cards.length !== 52) throw new Error(`52 cartes attendues, trouvé : ${cards.length}`);

await rm(OUTPUT_DIR, { recursive: true, force: true });
await mkdir(path.join(OUTPUT_DIR, 'faces'), { recursive: true });

const codes = new Set();
let faceSize = null;
let backMaterial = null;
let edgeMaterial = null;
for (const node of cards) {
  const [rankWord, suitWord] = node.name.split(' of ');
  const code = `${RANKS[rankWord]}${SUITS[suitWord]}`;
  if (!RANKS[rankWord] || !SUITS[suitWord] || codes.has(code)) throw new Error(`Carte inattendue : ${node.name}`);
  codes.add(code);
  const [backNode, faceNode, edgeNode] = node.children;
  backMaterial ??= materialOf(backNode);
  edgeMaterial ??= materialOf(edgeNode);
  if (materialOf(backNode) !== backMaterial || materialOf(edgeNode) !== edgeMaterial) {
    throw new Error(`Dos ou tranche propre à ${node.name}`);
  }
  const source = path.join(SOURCE_DIR, textureUri(materialOf(faceNode)));
  const size = imageSize(await readFile(source));
  if (faceSize && (size[0] !== faceSize[0] || size[1] !== faceSize[1])) throw new Error(`Taille différente : ${node.name}`);
  faceSize = size;
  await copyFile(source, path.join(OUTPUT_DIR, 'faces', `${code}.jpg`));
}

// Dos (couleur et normales)
await copyFile(path.join(SOURCE_DIR, textureUri(backMaterial)), path.join(OUTPUT_DIR, 'back.jpg'));
const normalUri = gltf.images[gltf.textures[backMaterial.normalTexture.index].source].uri;
await copyFile(path.join(SOURCE_DIR, normalUri), path.join(OUTPUT_DIR, 'back-normal.png'));

// Proportions : plaque du recto (x, y) à l'échelle du nœud, épaisseur = étendue z de la tranche
const card = cards[0];
const faceAccessor = gltf.accessors[gltf.meshes[gltf.nodes[card.children[1]].mesh].primitives[0].attributes.POSITION];
const edgeAccessor = gltf.accessors[gltf.meshes[gltf.nodes[card.children[2]].mesh].primitives[0].attributes.POSITION];
const [sx, sy, sz] = card.scale ?? [1, 1, 1];
const width = (faceAccessor.max[0] - faceAccessor.min[0]) * sx;
const height = (faceAccessor.max[1] - faceAccessor.min[1]) * sy;
const depth = (edgeAccessor.max[2] - edgeAccessor.min[2]) * sz;
const aspect = width / height;
// Coin dessiné : rayon horizontal et vertical (l'image est étirée sur la carte), en largeurs, moyennés
const corner = ((FACE_CORNER_PX / faceSize[0]) + (FACE_CORNER_PX / faceSize[1]) / aspect) / 2;

const round = (value, digits = 4) => Number(value.toFixed(digits));
const credit = gltf.asset.extras;
const constants = `// Généré par scripts/prepare-cards.mjs (npm run cards:prepare) : ne pas modifier à la main.
// Source : assets/models/cards/source/ (« ${credit.title} », ${credit.author.replace(/ \(.*\)/, '')}, CC BY 4.0).

/** Jeu de cartes du modèle : proportions, coins dessinés, tranche, faces servies. */
export const CARD_MODEL = {
  /** Largeur / hauteur d'une carte. */
  aspect: ${round(aspect)},
  /** Épaisseur, en part de la largeur. */
  thickness: ${round(depth / width, 5)},
  /** Rayon des coins dessinés sur les faces, en part de la largeur. */
  cornerRadius: ${round(corner)},
  /** Couleur de la tranche. */
  edgeColor: '${EDGE_COLOR}',
  /** Taille des images des faces (px). */
  faceSize: [${faceSize[0]}, ${faceSize[1]}],
  /** Faces servies : /models/cards/faces/<code>.jpg (valeur a, 2…10, j, q, k + enseigne s, h, d, c). */
  faces: '/models/cards/faces/',
  back: '/models/cards/back.jpg',
  backNormal: '/models/cards/back-normal.png',
  credit: {
    title: '${credit.title}',
    author: '${credit.author.replace(/ \(.*\)/, '')}',
    source: '${credit.source}',
    license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  },
} as const;
`;
await writeFile(CONSTANTS, constants);

console.log(`52 faces (${faceSize.join(' × ')} px) → ${path.relative(ROOT, OUTPUT_DIR)}`);
console.log(`Carte : rapport ${round(aspect)}, épaisseur ${round(depth / width, 5)} largeur, coins ${round(corner)} largeur`);
console.log(`Constantes → ${path.relative(ROOT, CONSTANTS)}`);
