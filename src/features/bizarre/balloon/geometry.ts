import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Ballon de la fin (sans React) : profil de révolution d'un ballon de baudruche (rayon 1 à l'équateur,
// pôle en haut), col ouvert (on en sort) fermé par une lèvre roulée (tore). Gonflement dans le vertex
// shader : le corps grandit autour du haut du col (`BALLOON_NECK`), col et lèvre ne bougent pas. Le col se
// referme ensuite en vrai nœud, d'après une photo de nœud de ballon (2026-12-25, demandé) : collé sous le
// ballon qui s'effile jusqu'à lui (plis en étoile qui y convergent), un tonneau court de latex enroulé
// (deux tours en biais), d'où sort le bout du col en entonnoir translucide jusqu'à la lèvre roulée, devenue un
// grand anneau tourné vers l'objectif (vertex shader) ; le tonneau sort de son centre (`aPart` 2). Attribut
// `aPart` : 0 le corps et le col, 1 la lèvre, 2 le tonneau du nœud (latex épais). Aussi : la ficelle et
// l'aiguille qui le crève.

/** Haut du col (y) : centre du gonflement. */
export const BALLOON_NECK = -1.42;
/** Lèvre roulée : rayon et hauteur du tore, rayon du tube. */
// Lèvre fine (2026-12-25, demandé : « le cercle du cul du ballon est trop épais ») : un bourrelet de latex
// roulé, son épaisseur (2 × tube) à un sixième du rayon du col.
export const BALLOON_LIP = { radius: 0.077, y: -1.568, tube: 0.0065 } as const;
/** Pôle haut (y, gonflé). */
export const BALLOON_TOP = 1;
/** Col : du bas (lèvre) au bas du ballon (y), où il rejoint le corps effilé ; effilement (de, à : y). */
export const BALLOON_TUCK = { neckFrom: -1.565, neckTo: -1.44, taperFrom: -1.47, taperTo: -1.3 } as const;
/** Centre du profil (y) : origine des angles de la déchirure (pôle = 0). */
export const BALLOON_MID = -0.12;

type V3 = [number, number, number];
const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const along = (o: readonly number[], d: readonly number[], t: number): V3 => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
const KNOT_AXIS = norm([0.15, -0.66, 0.74]);
const KNOT_K1 = norm(cross(KNOT_AXIS, [1, 0, 0]));
const KNOT_K2 = cross(KNOT_AXIS, KNOT_K1);

/**
 * Nœud du col fermé (repère du ballon) : base au bas du ballon effilé, axe vers le bas et vers l'objectif
 * (`axis`, repère `k1`, `k2` : k1 × k2 = axe), tonneau enroulé (`barrel` de long, rayon `radius`), entonnoir
 * jusqu'à l'anneau de la lèvre (centre à `ring` le long de l'axe, rayon `ringR`, tube `ringTube`), gorge de
 * l'entonnoir au bout du tonneau (`throat`).
 */
export const BALLOON_KNOT = {
  base: [0, BALLOON_TUCK.neckTo, 0] as V3,
  axis: KNOT_AXIS,
  k1: KNOT_K1,
  k2: KNOT_K2,
  barrel: 0.064,
  radius: 0.026,
  ring: 0.112,
  ringR: 0.078,
  ringTube: 0.011,
  throat: 0.012,
} as const;
/** Centre du tonneau du nœud : la ficelle y est nouée, le reste du ballon s'y froisse en tombant. */
export const BALLOON_KNOT_CENTER = along(BALLOON_KNOT.base, KNOT_AXIS, BALLOON_KNOT.barrel / 2);
/** Bas du ballon noué (dessous de l'anneau de la lèvre) : cadrage. */
export const BALLOON_BOTTOM = BALLOON_KNOT.base[1] + KNOT_AXIS[1] * BALLOON_KNOT.ring - (BALLOON_KNOT.ringR + BALLOON_KNOT.ringTube) * Math.hypot(KNOT_AXIS[0], KNOT_AXIS[2]);

/** Profil (rayon, hauteur) du bas du col au pôle : sens montant, normales vers l'extérieur (LatheGeometry). */
const PROFILE: [number, number][] = [
  [0.068, -1.565],
  [0.068, -1.52],
  [0.072, -1.47],
  [0.09, -1.43],
  [0.15, -1.38],
  [0.28, -1.27],
  [0.47, -1.1],
  [0.66, -0.9],
  [0.82, -0.68],
  [0.93, -0.45],
  [0.985, -0.22],
  [0.995, 0.04],
  [0.93, 0.34],
  [0.78, 0.62],
  [0.56, 0.83],
  [0.3, 0.955],
  [0, 1],
];

function part(geometry: THREE.BufferGeometry, value: number) {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(count).fill(value), 1));
  return geometry;
}

/**
 * Tonneau du nœud (d'après la photo) : latex enroulé sur lui-même, court, deux tours en biais (bourrelets
 * séparés par un creux), un peu aplati et bosselé ; il part du bas du ballon (élargi pour le couvrir) et se
 * ferme au bout en dôme percé de la gorge de l'entonnoir. Le long de l'axe du nœud, normales par différences
 * finies (pas de couture).
 */
function knotBarrel(rows = 44, cols = 56) {
  const { base, axis, k1, k2, barrel: L, radius: R, throat } = BALLOON_KNOT;
  const a0 = -0.024;
  const a1 = L + 0.012;
  const at = (a: number, phi: number, out: V3) => {
    let r: number = R;
    if (a < 0) r = R + 0.009 * (a / a0) ** 2;
    if (a > L) {
      const u = (a - L) / (a1 - L);
      r = Math.max(throat, R * Math.sqrt(Math.max(0, 1 - u * u)));
    }
    const b1 = 0.014 + 0.005 * Math.sin(phi + 0.4);
    const b2 = 0.038 - 0.006 * Math.sin(phi + 1.9);
    const ridge = Math.exp(-(((a - b1) / 0.0064) ** 2)) + 0.85 * Math.exp(-(((a - b2) / 0.007) ** 2));
    const groove = Math.exp(-(((a - (b1 + b2) / 2) / 0.0042) ** 2));
    const lump = 0.0014 * Math.sin(3 * phi + a * 140) + 0.0009 * Math.sin(7 * phi - a * 90 + 1.3);
    r += (0.0062 * ridge - 0.0022 * groove + lump) * (a > L ? 0.4 : 1);
    const cx = Math.cos(phi) * 1.06 * r;
    const cz = Math.sin(phi) * 0.94 * r;
    for (let i = 0; i < 3; i++) out[i] = base[i] + axis[i] * a + k1[i] * cx + k2[i] * cz;
    return out;
  };
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array((rows + 1) * (cols + 1) * 3);
  const nor = new Float32Array(pos.length);
  const p: V3 = [0, 0, 0];
  const pa: V3 = [0, 0, 0];
  const pp: V3 = [0, 0, 0];
  const e = 1e-4;
  for (let i = 0; i <= rows; i++) {
    const a = a0 + ((a1 - a0) * i) / rows;
    for (let j = 0; j <= cols; j++) {
      const phi = (Math.PI * 2 * j) / cols;
      const k = (i * (cols + 1) + j) * 3;
      at(a, phi, p);
      at(a + e, phi, pa);
      at(a, phi + e, pp);
      const da: V3 = [pa[0] - p[0], pa[1] - p[1], pa[2] - p[2]];
      const dp: V3 = [pp[0] - p[0], pp[1] - p[1], pp[2] - p[2]];
      let n = norm(cross(dp, da));
      const off: V3 = [p[0] - base[0] - axis[0] * a, p[1] - base[1] - axis[1] * a, p[2] - base[2] - axis[2] * a];
      if (n[0] * off[0] + n[1] * off[1] + n[2] * off[2] < 0) n = [-n[0], -n[1], -n[2]];
      pos.set(p, k);
      nor.set(n, k);
    }
  }
  const index: number[] = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const v0 = i * (cols + 1) + j;
      const v1 = v0 + 1;
      const v2 = v0 + cols + 1;
      const v3 = v2 + 1;
      index.push(v0, v1, v2, v1, v3, v2);
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((rows + 1) * (cols + 1) * 2), 2));
  g.setIndex(index);
  return g;
}

export function createBalloonGeometry(segments = 128, rows = 150) {
  const curve = new THREE.SplineCurve(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const points = curve.getSpacedPoints(rows);
  points[points.length - 1].set(0, BALLOON_TOP);
  const body = part(new THREE.LatheGeometry(points, segments), 0);
  const lip = new THREE.TorusGeometry(BALLOON_LIP.radius, BALLOON_LIP.tube, 18, segments);
  lip.rotateX(Math.PI / 2);
  lip.translate(0, BALLOON_LIP.y, 0);
  part(lip, 1);
  const knot = part(knotBarrel(), 2);
  const merged = mergeGeometries([body, lip, knot]);
  body.dispose();
  lip.dispose();
  knot.dispose();
  if (!merged) throw new Error('balloon geometry');
  return merged;
}

/** Ficelle : tube de rayon 1 du nœud (y = 0) vers le bas, longueur `length` ; `aS` 0 → 1 le long. */
export function createStringGeometry(length = 3.6, rows = 120) {
  const g = new THREE.CylinderGeometry(1, 1, length, 6, rows, true);
  g.translate(0, -length / 2, 0);
  const pos = g.getAttribute('position');
  const s = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) s[i] = -pos.getY(i) / length;
  g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
  return g;
}

/**
 * Aiguille à coudre fine (2026-12-25, « l'aiguille qui tombe est lourde ») : pointe à l'origine, chas en haut
 * (découpé par le shader), longueur `NEEDLE.length`.
 */
export const NEEDLE = { length: 0.5, radius: 0.0072, eyeFrom: 0.434, eyeTo: 0.484, eyeHalf: 0.0032 } as const;

export function createNeedleGeometry() {
  const L = NEEDLE.length;
  const r = NEEDLE.radius;
  const profile: [number, number][] = [
    [0, 0],
    [0.0008, 0.003],
    [0.0028, 0.018],
    [0.0055, 0.055],
    [r, 0.12],
    [r, L - 0.07],
    [r * 1.15, L - 0.045],
    [r * 1.2, L - 0.022],
    [r * 1.05, L - 0.008],
    [r * 0.7, L - 0.002],
    [0, L],
  ];
  return new THREE.LatheGeometry(
    profile.map(([x, y]) => new THREE.Vector2(x, y)),
    24,
  );
}

/**
 * Corps gonflé de `inflate` (échelle autour du haut du col) : centre et rayon approchés (sphère), hauteur
 * du pôle. Partagé par la caméra (cadrage) et le shader (galaxie dedans).
 */
export function balloonBody(inflate: number) {
  const k = inflate;
  const top = BALLOON_NECK + (BALLOON_TOP - BALLOON_NECK) * k;
  const center = BALLOON_NECK + (BALLOON_MID - BALLOON_NECK) * k;
  return { top, center, radius: 1.08 * k };
}
