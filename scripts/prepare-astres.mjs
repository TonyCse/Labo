// Prépare le soleil et la lune de l'interrupteur clair / sombre de /bizarre pour le web : les deux modèles
// fournis sont des sphères texturées (cartes équirectangulaires) ; la sphère est calculée dans le shader
// (silhouette nette à toute taille, aucun maillage à télécharger), seules leurs textures et l'animation du
// soleil servent.
//  - soleil (« Sun » de SebastianSosnowski) : cœur émissif et coquille un peu plus grande, de la même image,
//    qui tournent à deux vitesses (« Take 001 ») ; RGB = image du cœur, A = opacité de la coquille ;
//    vitesses relevées sur l'animation (tours sur la durée de la boucle) ;
//  - lune (« Moon » d'Akshat) : carte d'albédo 8192 × 4096 réduite.
//
// Sources : assets/models/sun/source/, assets/models/moon/source/ (CC BY 4.0, hors du dépôt) →
// public/bizarre/astres/{sun,moon}.webp + src/features/bizarre/astres.constants.ts.
// Usage : npm run bizarre:astres
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { createRequire } from 'node:module';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// sharp vient de gltf-transform (ndarray-pixels) : pas de dépendance de plus
const require = createRequire(import.meta.url);
const sharp = require('sharp');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SUN = path.join(ROOT, 'assets/models/sun/source');
const MOON = path.join(ROOT, 'assets/models/moon/source');
const OUT = path.join(ROOT, 'public/bizarre/astres');
const CONSTANTS = path.join(ROOT, 'src/features/bizarre/astres.constants.ts');
/**
 * Largeur des cartes servies (texels ; hauteur moitié) : l'astre fait au plus une centaine de px à l'écran
 * (512 : 256 texels sur le diamètre de la face vue, 3 par px à 2x). Plus grand : SUN=1024 MOON=2048.
 */
const WIDTH = { sun: Number(process.env.SUN ?? 512), moon: Number(process.env.MOON ?? 512) };

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function credit(dir) {
  const gltf = JSON.parse(await readFile(path.join(dir, 'scene.gltf'), 'utf8'));
  const { author, license, source, title } = gltf.asset.extras ?? {};
  if (!author || !license) throw new Error(`${dir} : auteur ou licence absents`);
  return { title, author, license, source };
}

/** Tours par seconde de chaque nœud animé (somme des angles entre clés successives / durée). */
async function spins(dir) {
  const doc = await io.read(path.join(dir, 'scene.gltf'));
  const out = {};
  for (const anim of doc.getRoot().listAnimations()) {
    for (const channel of anim.listChannels()) {
      if (channel.getTargetPath() !== 'rotation') continue;
      const sampler = channel.getSampler();
      const times = sampler.getInput().getArray();
      const q = sampler.getOutput().getArray();
      let angle = 0;
      for (let i = 1; i < times.length; i++) {
        const dot = Math.abs(q[i * 4] * q[i * 4 - 4] + q[i * 4 + 1] * q[i * 4 - 3] + q[i * 4 + 2] * q[i * 4 - 2] + q[i * 4 + 3] * q[i * 4 - 1]);
        angle += 2 * Math.acos(Math.min(1, dot));
      }
      out[channel.getTargetNode().getName()] = { radPerSecond: angle / times[times.length - 1], seconds: times[times.length - 1] };
    }
  }
  return out;
}

await mkdir(OUT, { recursive: true });

// Soleil : image du cœur (RGB) + opacité de la coquille (A)
const sunSize = { width: WIDTH.sun, height: WIDTH.sun / 2 };
const shellAlpha = await sharp(path.join(SUN, 'textures/material_1_baseColor.png'))
  .resize(sunSize.width, sunSize.height)
  .extractChannel(3)
  .raw()
  .toBuffer();
const sunRgb = await sharp(path.join(SUN, 'textures/material_baseColor.jpeg'))
  .resize(sunSize.width, sunSize.height)
  .removeAlpha()
  .raw()
  .toBuffer();
const sunRgba = Buffer.alloc(sunSize.width * sunSize.height * 4);
for (let i = 0; i < sunSize.width * sunSize.height; i++) {
  sunRgba[i * 4] = sunRgb[i * 3];
  sunRgba[i * 4 + 1] = sunRgb[i * 3 + 1];
  sunRgba[i * 4 + 2] = sunRgb[i * 3 + 2];
  sunRgba[i * 4 + 3] = shellAlpha[i];
}
const sunFile = path.join(OUT, 'sun.webp');
await sharp(sunRgba, { raw: { width: sunSize.width, height: sunSize.height, channels: 4 } })
  .webp({ quality: 85, alphaQuality: 60, effort: 6 })
  .toFile(sunFile);

// Lune : albédo réduit
const moonSize = { width: WIDTH.moon, height: WIDTH.moon / 2 };
const moonFile = path.join(OUT, 'moon.webp');
await sharp(path.join(MOON, 'textures/Material.002_diffuse.jpeg'), { limitInputPixels: false })
  .resize(moonSize.width, moonSize.height, { kernel: 'lanczos3' })
  .webp({ quality: 85, effort: 6 })
  .toFile(moonFile);

const sunSpins = await spins(SUN);
const core = sunSpins.UnstableStarCore;
const shell = sunSpins.UnstableStarref;
if (!core || !shell) throw new Error('soleil : animation du cœur ou de la coquille absente');
const credits = { sun: await credit(SUN), moon: await credit(MOON) };

const ts = `// Généré par \`npm run bizarre:astres\` (scripts/prepare-astres.mjs) : ne pas modifier à la main.
// Textures du soleil et de la lune de l'interrupteur clair / sombre (cartes équirectangulaires, longitude 0
// au milieu, nord en haut). Crédits obligatoires (CC BY 4.0) : à afficher dans les mentions du site.

export const ASTRES = {
  sun: {
    /** RGB : surface (cœur émissif du modèle) ; A : opacité de la coquille qui tourne par-dessus. */
    url: '/bizarre/astres/sun.webp',
    width: ${sunSize.width},
    height: ${sunSize.height},
    /** Rotation du cœur et de la coquille (rad / s), relevée sur l'animation du modèle (${core.seconds.toFixed(2)} s). */
    coreSpin: ${core.radPerSecond.toFixed(5)},
    shellSpin: ${shell.radPerSecond.toFixed(5)},
  },
  moon: {
    url: '/bizarre/astres/moon.webp',
    width: ${moonSize.width},
    height: ${moonSize.height},
  },
  credits: ${JSON.stringify(credits, null, 2).replace(/\n/g, '\n  ')},
} as const;
`;
await writeFile(CONSTANTS, ts);

const kb = async (file) => `${((await stat(file)).size / 1024).toFixed(0)} Ko`;
console.log(`soleil : ${await kb(sunFile)}, cœur ${core.radPerSecond.toFixed(4)} rad/s, coquille ${shell.radPerSecond.toFixed(4)} rad/s`);
console.log(`lune : ${await kb(moonFile)}`);
console.log(`→ ${path.relative(ROOT, CONSTANTS)}`);
