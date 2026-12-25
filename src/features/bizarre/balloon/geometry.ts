import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Ballon de la fin (sans React) : profil de révolution d'un ballon de baudruche (rayon 1 à l'équateur,
// pôle en haut), col ouvert (on en sort) fermé par une lèvre roulée (tore). Gonflement dans le vertex
// shader : le corps grandit autour du haut du col (`BALLOON_NECK`), col et lèvre ne bougent pas. Le col se
// referme ensuite en vrai nœud (2026-12-25, demandé : « le nœud est horrible », puis « il doit être en haut
// du cul, pas au milieu ») : le col pincé rentre dans le nœud, collé au bas du ballon qui s'effile jusqu'à
// lui (vertex shader) ; la lèvre roulée se resserre en petit anneau au bout d'une queue courte
// (`BALLOON_TAIL`) ; le nœud renflé et sa bande enroulée en biais sortent autour (`aPart` 2). Attribut `aPart` : 0 le corps et le
// col, 1 la lèvre, 2 le nœud (latex épais). Aussi : la ficelle, l'aiguille qui le crève et les lambeaux.

/** Haut du col (y) : centre du gonflement. */
export const BALLOON_NECK = -1.42;
/** Lèvre roulée : rayon et hauteur du tore, rayon du tube. */
export const BALLOON_LIP = { radius: 0.1, y: -1.587, tube: 0.032 } as const;
/** Pôle haut (y, gonflé). */
export const BALLOON_TOP = 1;
/** Nœud du col fermé (centre du renflement, y) : juste sous le bas du ballon (le col y est rentré). */
export const BALLOON_KNOT = -1.462;
/** Bas du ballon noué (dessous de l'anneau de la queue) : cadrage. */
export const BALLOON_BOTTOM = BALLOON_KNOT - 0.1;
/** Col fermé : bas du col (y) une fois rentré dans le nœud, effilement du bas du ballon (de, à : y). */
export const BALLOON_TUCK = { neckFrom: -1.565, neckTo: -1.44, neckBottom: BALLOON_KNOT - 0.004, taperFrom: -1.47, taperTo: -1.3 } as const;
/** Centre du profil (y) : origine des angles de la déchirure (pôle = 0). */
export const BALLOON_MID = -0.12;
/**
 * Queue du nœud : bout du col qui en sort, de biais vers le bas, terminé par la lèvre roulée resserrée en
 * petit anneau (centre, axe : sens de la queue, rayon et tube de l'anneau). Repère du ballon.
 */
export const BALLOON_TAIL = {
  from: [0.004, BALLOON_KNOT - 0.032, 0.007],
  bend: [0.009, BALLOON_KNOT - 0.05, 0.017],
  end: [0.013, BALLOON_KNOT - 0.064, 0.026],
  radius: 0.019,
  tube: 0.0088,
} as const;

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

function lumpy(g: THREE.BufferGeometry, seed: number, amount: number) {
  const pos = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = v.clone().normalize();
    const k =
      1 +
      amount *
        (0.55 * Math.sin(3 * n.x + 2.1 * n.y + seed) * Math.cos(2.6 * n.z - 1.3 * n.y + seed * 0.7) +
          0.3 * Math.sin(5 * n.y + 4 * n.x + seed * 1.9) +
          0.15 * Math.sin(7 * n.z + 6 * n.x - seed));
    pos.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Tube effilé le long d'une courbe (rayon `r0` au départ, `r1` au bout). */
function taperedTube(curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, segments: number, radial: number) {
  const g = new THREE.TubeGeometry(curve, segments, 1, radial, false);
  const pos = g.getAttribute('position');
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, c);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const index = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, index).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(index, v.x, v.y, v.z);
    }
  }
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
  // Nœud : renflement aux bosses douces (le col enroulé sur lui-même), un peu aplati, collé sous le ballon ;
  // bande du tour passée en biais ; queue courte jusqu'à l'anneau de la lèvre (posé par le shader) ; le
  // shader les fait sortir du centre du nœud
  const bulb = lumpy(new THREE.SphereGeometry(1, 48, 32), 1.7, 0.12);
  bulb.scale(0.058, 0.04, 0.054);
  bulb.translate(0, BALLOON_KNOT, 0);
  // Tour du col : bourrelet à moitié noyé dans le renflement (un pli, pas un anneau posé dessus)
  const wrap = new THREE.TorusGeometry(0.05, 0.017, 20, 72);
  wrap.scale(1, 1, 0.92);
  wrap.rotateX(Math.PI / 2 + 0.95);
  wrap.rotateZ(0.35);
  wrap.rotateY(0.6);
  wrap.translate(0.002, BALLOON_KNOT + 0.002, 0);
  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, BALLOON_KNOT - 0.006, 0),
    new THREE.Vector3(...BALLOON_TAIL.from),
    new THREE.Vector3(...BALLOON_TAIL.bend),
    new THREE.Vector3(...BALLOON_TAIL.end),
  ]);
  const tail = taperedTube(tailCurve, 0.02, 0.0125, 24, 16);
  const knot = [bulb, wrap, tail].map((g) => part(g, 2));
  const merged = mergeGeometries([body, lip, ...knot]);
  body.dispose();
  lip.dispose();
  knot.forEach((g) => g.dispose());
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

/** Aiguille à coudre : pointe à l'origine, chas en haut (découpé par le shader), longueur `NEEDLE.length`. */
export const NEEDLE = { length: 1.15, radius: 0.019, eyeFrom: 1.02, eyeTo: 1.12, eyeHalf: 0.0085 } as const;

export function createNeedleGeometry() {
  const L = NEEDLE.length;
  const r = NEEDLE.radius;
  const profile: [number, number][] = [
    [0, 0],
    [0.002, 0.006],
    [0.0065, 0.035],
    [0.013, 0.11],
    [r, 0.25],
    [r, L - 0.15],
    [r * 1.12, L - 0.1],
    [r * 1.18, L - 0.05],
    [r * 1.05, L - 0.018],
    [r * 0.7, L - 0.004],
    [0, L],
  ];
  return new THREE.LatheGeometry(
    profile.map(([x, y]) => new THREE.Vector2(x, y)),
    28,
  );
}

function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Lambeaux de l'éclatement (2026-12-25, refaits : « trop confettis ») : peu de morceaux, grands et
 * irréguliers, arrachés autour du point percé et le long des fentes ; feuille subdivisée (u, v dans
 * [-0.5, 0.5]) instanciée, contour déchiré dans le shader. Par lambeau : `aSpot` (azimut, angle depuis le
 * pôle, deux tirages), `aSize` (largeur, hauteur, froissé, enroulement), `aSpin` (axe de culbute, vitesse).
 * Tirage déterministe, surtout près du pôle.
 */
export function createShredGeometry(count: number, maxAngle: number) {
  const plane = new THREE.PlaneGeometry(1, 1, 14, 14);
  const g = new THREE.InstancedBufferGeometry();
  g.index = plane.index;
  g.setAttribute('position', plane.getAttribute('position'));
  const random = rand(20261226);
  const spot = new Float32Array(count * 4);
  const size = new Float32Array(count * 4);
  const spin = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const theta = 0.06 + Math.min(maxAngle - 0.06, 1.35) * Math.pow(random(), 1.25);
    spot.set([((i + random() * 0.8) / count) * Math.PI * 2, theta, random(), random()], i * 4);
    const big = Math.pow(random(), 0.8);
    size.set([0.2 + 0.3 * big, 0.14 + 0.2 * big * (0.6 + 0.4 * random()), 0.5 + 0.5 * random(), 0.4 + 2.2 * random()], i * 4);
    const ax = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
    spin.set([ax.x, ax.y, ax.z, (random() < 0.5 ? -1 : 1) * (1 + 3 * random())], i * 4);
  }
  g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spot, 4));
  g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 4));
  g.setAttribute('aSpin', new THREE.InstancedBufferAttribute(spin, 4));
  g.instanceCount = count;
  return g;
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
