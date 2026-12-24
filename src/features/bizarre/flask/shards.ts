import * as THREE from 'three';
import { FLASK_OUTER_PROFILE } from '@/components/flask/flask.constants';
import { drain, type Steps } from '../jobs';
import { neckY, MODEL, type NeckShape } from './geometry';

// Éclats de la fiole de /bizarre (fin de la page), sans dépendance :
// 1. Pré-fracture : la paroi (surface de révolution du profil de l'accueil, col affiné et allongé comme
//    `geometry.ts`) est « déroulée » (tour × longueur du profil) et découpée en cellules de Voronoi
//    convexes, de tailles inégales. Chaque cellule devient un éclat épais : faces extérieure et
//    intérieure (courbes, elles suivent la paroi) et tranche (attribut `aEdge`).
// 2. Simulation précalculée en pas fixe, dans le repère de la scène : éclats projetés depuis le centre
//    du ballon, gravité, traînée, rebonds amortis (impulsion au point de contact) sur le sol (plan
//    horizontal à la ligne de base du mot) et sur le plan du mot (les lettres invisibles), glissade,
//    sommeil. Enregistrée image par image, rejouée selon le temps de l'éclatement (réversible).
// Les deux calculs existent aussi découpés en tranches (`fractureSteps`, `shatterSteps`, cf. `jobs.ts`).

/** Rayon de référence du déroulé : un tour vaut 2π × REF_RADIUS. */
const REF_RADIUS = 0.42;
/** Subdivision des faces (unités déroulées) : elles suivent la courbure. */
const STEP = 0.06;
/** Épaisseur du verre (unités du modèle). */
const THICKNESS = 0.012;

type V2 = [number, number];

interface ProfileSample {
  r: number;
  y: number;
  nr: number;
  ny: number;
}

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Générateur pseudo-aléatoire (mulberry32) : même bris à chaque visite. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Profil extérieur de la fiole de /bizarre (col déformé), échantillonné à l'abscisse curviligne. */
function createProfile(neck: NeckShape) {
  const points: V2[] = FLASK_OUTER_PROFILE.map(([r, y]) => {
    const w = 1 + (neck.width - 1) * smoothstep(MODEL.neckFlare, MODEL.neckBase + 0.15, y);
    return [r * w, neckY(y, neck)];
  });
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  const normals: V2[] = points.map((_, i) => {
    const a = points[Math.max(i - 1, 0)];
    const b = points[Math.min(i + 1, points.length - 1)];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[1] - a[1]) / len, -(b[0] - a[0]) / len];
  });
  const length = cumulative[cumulative.length - 1];
  const at = (s: number, out: ProfileSample) => {
    const x = Math.min(Math.max(s, 0), length);
    let lo = 0;
    let hi = cumulative.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cumulative[mid] <= x) lo = mid;
      else hi = mid;
    }
    const t = (x - cumulative[lo]) / (cumulative[hi] - cumulative[lo] || 1);
    out.r = points[lo][0] + (points[hi][0] - points[lo][0]) * t;
    out.y = points[lo][1] + (points[hi][1] - points[lo][1]) * t;
    const nr = normals[lo][0] + (normals[hi][0] - normals[lo][0]) * t;
    const ny = normals[lo][1] + (normals[hi][1] - normals[lo][1]) * t;
    const len = Math.hypot(nr, ny) || 1;
    out.nr = nr / len;
    out.ny = ny / len;
    return out;
  };
  return { length, at };
}

/** Tableau de flottants qui grandit (géométrie construite sans tableaux JS : moins de déchets). */
class Floats {
  data = new Float32Array(1 << 16);
  length = 0;

  push(a: number) {
    if (this.length === this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    this.data[this.length++] = a;
  }

  attribute(itemSize: number) {
    return new THREE.BufferAttribute(this.data.slice(0, this.length), itemSize);
  }
}

/** Copies du déroulé (un tour à gauche, sur place, à droite). */
const SHIFTS = [-1, 0, 1] as const;

/** Garde la partie du polygone convexe telle que nx·x + ny·y ≤ c (Sutherland–Hodgman). */
function clip(polygon: V2[], nx: number, ny: number, c: number): V2[] {
  // Demi-plan qui ne coupe pas (le cas courant) : polygone gardé tel quel, rien d'alloué
  let cuts = false;
  for (const p of polygon) {
    if (nx * p[0] + ny * p[1] - c > 0) {
      cuts = true;
      break;
    }
  }
  if (!cuts) return polygon;
  const out: V2[] = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const da = nx * a[0] + ny * a[1] - c;
    const db = nx * b[0] + ny * b[1] - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * Graines (meilleur candidat sur peu d'essais : tailles inégales) dans le domaine périodique
 * [0, period) × [0, length] ; plus serrées sur le ballon (le col, plus épais, casse en gros morceaux).
 */
function scatterSeeds(count: number, period: number, length: number, ballEnd: number, random: () => number): V2[] {
  const seeds: V2[] = [];
  for (let i = 0; i < count; i++) {
    let best: V2 = [0, 0];
    let bestDistance = -1;
    for (let k = 0; k < 5; k++) {
      const onBall = random() < 0.86;
      const candidate: V2 = [random() * period, onBall ? random() * ballEnd : ballEnd + random() * (length - ballEnd)];
      let nearest = Infinity;
      for (const seed of seeds) {
        let dx = Math.abs(seed[0] - candidate[0]);
        dx = Math.min(dx, period - dx);
        nearest = Math.min(nearest, dx * dx + (seed[1] - candidate[1]) ** 2);
      }
      if (nearest > bestDistance) {
        bestDistance = nearest;
        best = candidate;
      }
    }
    seeds.push(best);
  }
  return seeds;
}

export interface Shard {
  /** Centre de l'éclat (repère du modèle, origine au centre du ballon). */
  center: THREE.Vector3;
  /** Points de contact (coins, sur les deux faces, relatifs au centre) et rayon de l'éclat. */
  hull: THREE.Vector3[];
  size: number;
  /** Sur le col (au-dessus du congé). */
  neck: boolean;
  /** Normale de la paroi au centre de l'éclat (repère du modèle). */
  normal: THREE.Vector3;
}

export interface Fracture {
  geometry: THREE.BufferGeometry;
  shards: Shard[];
}

/**
 * Découpe la paroi en `count` éclats. Géométrie unique : positions relatives au centre de l'éclat
 * (unités du modèle), `aShard` = indice de l'éclat, `aEdge` = 1 sur la tranche.
 */
export function createFracture(count: number, neck: NeckShape, seed = 31): Fracture {
  return drain(fractureSteps(count, neck, seed));
}

/** `createFracture` découpé : une tranche par éclat. */
export function* fractureSteps(count: number, neck: NeckShape, seed = 31): Steps<Fracture> {
  const random = rng(seed);
  const profile = createProfile(neck);
  const period = Math.PI * 2 * REF_RADIUS;
  const length = profile.length;
  // Abscisse du haut du congé : au-delà, le col
  const probe: ProfileSample = { r: 0, y: 0, nr: 0, ny: 0 };
  let ballEnd = length;
  for (let s = 0; s < length; s += 0.01) {
    if (profile.at(s, probe).y > MODEL.neckBase) {
      ballEnd = s;
      break;
    }
  }
  yield;
  const seeds = scatterSeeds(count, period, length, ballEnd, random);
  yield;

  const positions = new Floats();
  const normals = new Floats();
  const ids = new Floats();
  const edges = new Floats();
  const shards: Shard[] = [];

  const sample: ProfileSample = { r: 0, y: 0, nr: 0, ny: 0 };
  const surface = (x: number, y: number, outer: THREE.Vector3, inner: THREE.Vector3, normal: THREE.Vector3) => {
    profile.at(y, sample);
    const angle = x / REF_RADIUS;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    normal.set(sample.nr * c, sample.ny, sample.nr * s);
    outer.set(sample.r * c, sample.y, sample.r * s);
    inner.copy(outer).addScaledVector(normal, -THICKNESS);
  };

  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();
  const expected = new THREE.Vector3();

  for (let index = 0; index < seeds.length; index++) {
    const [sx, sy] = seeds[index];
    let polygon: V2[] = [
      [sx - period / 2, 0],
      [sx + period / 2, 0],
      [sx + period / 2, length],
      [sx - period / 2, length],
    ];
    for (let j = 0; j < seeds.length; j++) {
      for (const turn of SHIFTS) {
        if (j === index && turn === 0) continue;
        const ox = seeds[j][0] + turn * period;
        const oy = seeds[j][1];
        const nx = ox - sx;
        const ny = oy - sy;
        polygon = clip(polygon, nx, ny, nx * (sx + ox) * 0.5 + ny * (sy + oy) * 0.5);
        if (polygon.length < 3) break;
      }
    }
    if (polygon.length < 3) continue;
    const shardId = shards.length;

    // Contour subdivisé (les arêtes droites du déroulé suivent la paroi), légèrement ébréché
    const boundary: V2[] = [];
    const corners: number[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i];
      const q = polygon[(i + 1) % polygon.length];
      const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / STEP));
      corners.push(boundary.length);
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const chip = k === 0 ? 0 : (random() - 0.5) * 0.012;
        boundary.push([p[0] + (q[0] - p[0]) * t - (q[1] - p[1]) * chip, p[1] + (q[1] - p[1]) * t + (q[0] - p[0]) * chip]);
      }
    }
    const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length;
    const cy = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
    let reach = 0;
    for (const p of boundary) reach = Math.max(reach, Math.hypot(p[0] - cx, p[1] - cy));
    const rings = Math.max(1, Math.ceil(reach / STEP));

    const outerC = new THREE.Vector3();
    const innerC = new THREE.Vector3();
    surface(cx, cy, outerC, innerC, expected);
    const center = outerC.clone().add(innerC).multiplyScalar(0.5);
    const wallNormal = expected.clone().normalize();

    const push = (verts: THREE.Vector3[], vnormals: THREE.Vector3[], edge: number) => {
      for (let i = 0; i < 3; i++) {
        positions.push(verts[i].x - center.x);
        positions.push(verts[i].y - center.y);
        positions.push(verts[i].z - center.z);
        normals.push(vnormals[i].x);
        normals.push(vnormals[i].y);
        normals.push(vnormals[i].z);
        ids.push(shardId);
        edges.push(edge);
      }
    };

    const ringPoint = (m: number, k: number): V2 => {
      const p = boundary[k % boundary.length];
      const t = m / rings;
      return [cx + (p[0] - cx) * t, cy + (p[1] - cy) * t];
    };
    const outerV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const innerV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const normalV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const innerN = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const emitTriangle = (p0: V2, p1: V2, p2: V2) => {
      [p0, p1, p2].forEach((p, i) => {
        surface(p[0], p[1], outerV[i], innerV[i], normalV[i]);
        innerN[i].copy(normalV[i]).negate();
      });
      ab.subVectors(outerV[1], outerV[0]);
      ac.subVectors(outerV[2], outerV[0]);
      faceNormal.crossVectors(ab, ac);
      expected.copy(normalV[0]).add(normalV[1]).add(normalV[2]);
      if (faceNormal.lengthSq() < 1e-14) return;
      if (faceNormal.dot(expected) < 0) {
        [outerV[1], outerV[2]] = [outerV[2], outerV[1]];
        [normalV[1], normalV[2]] = [normalV[2], normalV[1]];
      } else {
        [innerV[1], innerV[2]] = [innerV[2], innerV[1]];
        [innerN[1], innerN[2]] = [innerN[2], innerN[1]];
      }
      push(outerV, normalV, 0);
      push(innerV, innerN, 0);
    };
    for (let m = 1; m <= rings; m++) {
      for (let k = 0; k < boundary.length; k++) {
        if (m === 1) {
          emitTriangle([cx, cy], ringPoint(1, k), ringPoint(1, k + 1));
        } else {
          const inner0 = ringPoint(m - 1, k);
          const inner1 = ringPoint(m - 1, k + 1);
          emitTriangle(inner0, ringPoint(m, k), ringPoint(m, k + 1));
          emitTriangle(inner0, ringPoint(m, k + 1), inner1);
        }
      }
    }

    // Tranche : quads entre les deux faces le long du contour
    const o0 = new THREE.Vector3();
    const i0 = new THREE.Vector3();
    const o1 = new THREE.Vector3();
    const i1 = new THREE.Vector3();
    const n = new THREE.Vector3();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c3 = new THREE.Vector3();
    for (let k = 0; k < boundary.length; k++) {
      const p = boundary[k];
      const q = boundary[(k + 1) % boundary.length];
      if (p[1] < 1e-4 && q[1] < 1e-4) continue;
      surface(p[0], p[1], o0, i0, n);
      surface(q[0], q[1], o1, i1, n);
      for (const tri of [
        [o0, o1, i1],
        [o0, i1, i0],
      ]) {
        a.copy(tri[0]);
        b.copy(tri[1]);
        c3.copy(tri[2]);
        faceNormal.crossVectors(ab.subVectors(b, a), ac.subVectors(c3, a));
        if (faceNormal.lengthSq() < 1e-14) continue;
        expected.copy(a).add(b).add(c3).multiplyScalar(1 / 3).sub(center);
        if (faceNormal.dot(expected) < 0) {
          b.copy(tri[2]);
          c3.copy(tri[1]);
          faceNormal.negate();
        }
        faceNormal.normalize();
        push([a, b, c3], [faceNormal, faceNormal, faceNormal], 1);
      }
    }

    const hull: THREE.Vector3[] = [];
    let size = 0;
    corners.forEach((start, i) => {
      const end = corners[(i + 1) % corners.length];
      const middle = Math.floor((start + (end > start ? end : end + boundary.length)) / 2) % boundary.length;
      for (const k of [start, middle]) {
        const p = boundary[k];
        surface(p[0], p[1], o0, i0, n);
        for (const point of [o0, i0]) {
          const h = point.clone().sub(center);
          size = Math.max(size, h.length());
          hull.push(h);
        }
      }
    });
    shards.push({ center, hull, size: Math.max(size, 0.02), neck: center.y > MODEL.neckFlare, normal: wallNormal });
    yield;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions.attribute(3));
  geometry.setAttribute('normal', normals.attribute(3));
  geometry.setAttribute('aShard', ids.attribute(1));
  geometry.setAttribute('aEdge', edges.attribute(1));
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e3);
  return { geometry, shards };
}

/** Rejeu enregistré : `frames` images de `count` éclats (position xyz, quaternion xyzw). */
export interface ShardTrack {
  count: number;
  frames: number;
  fps: number;
  data: Float32Array;
  /** Rayon de chaque éclat (unités de la scène). */
  sizes: Float32Array;
}

export interface ShatterOptions {
  /** Centre du ballon (scène), rotation et échelle de la fiole au repos. */
  origin: THREE.Vector3;
  rotation: THREE.Quaternion;
  scale: number;
  /** Sol (y de la scène) et plan des lettres invisibles (z de la scène, les éclats y rebondissent). */
  floor: number;
  wall: number;
  /** Pesanteur et vitesse de projection (rayons du ballon / s², / s), rotation (rad / s), rebond. */
  gravity: number;
  speed: number;
  spin: number;
  bounce: number;
  duration: number;
  seed?: number;
}

/** Simule l'éclatement en pas fixe (scène) et l'enregistre à 60 images par seconde. */
export function simulateShatter(shards: Shard[], o: ShatterOptions): ShardTrack {
  return drain(shatterSteps(shards, o));
}

/** `simulateShatter` découpé : une tranche par image enregistrée. */
export function* shatterSteps(shards: Shard[], o: ShatterOptions): Steps<ShardTrack> {
  const random = rng(o.seed ?? 57);
  const count = shards.length;
  const fps = 60;
  const substeps = 4;
  const dt = 1 / (fps * substeps);
  const frames = Math.round(o.duration * fps) + 1;
  const data = new Float32Array(frames * count * 7);
  const sizes = new Float32Array(count);
  const R = MODEL.outerRadius * o.scale;
  const gravity = o.gravity * R;
  const restitution = o.bounce;
  // Centre de la poussée : un peu sous le centre du ballon (le liquide sous pression)
  const push = new THREE.Vector3(0, -0.12, 0.05).multiplyScalar(o.scale).applyQuaternion(o.rotation).add(o.origin);

  const hulls = shards.map((shard) => shard.hull.map((h) => h.clone().multiplyScalar(o.scale)));
  const bodies = shards.map((shard, i) => {
    sizes[i] = shard.size * o.scale;
    const position = shard.center.clone().multiplyScalar(o.scale).applyQuaternion(o.rotation).add(o.origin);
    const direction = position.clone().sub(push).normalize();
    const speed = (shard.neck ? 0.35 + 0.5 * random() : 0.55 + 0.9 * random()) * o.speed * R;
    const velocity = direction.multiplyScalar(speed);
    velocity.y += (shard.neck ? 1.6 + random() * 1.2 : 0.5 + random() * 1.3) * R;
    velocity.x += (random() - 0.5) * 0.8 * R;
    // Gerbe surtout dans le plan de l'écran, un peu vers l'avant : les éclats retombent devant le mot
    // (plus bas à l'écran, la perspective les écarte de ses lettres), rien ne fonce sur l'objectif
    velocity.z = velocity.z * 0.3 + (0.25 + 0.75 * random()) * 0.9 * R;
    const spin = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5)
      .normalize()
      .multiplyScalar(o.spin * (0.35 + random()) * (shard.neck ? 0.5 : 1));
    return {
      position,
      velocity,
      spin,
      quaternion: o.rotation.clone(),
      inertia: Math.max(sizes[i] * sizes[i] * 0.3, 1e-5),
      asleep: false,
      calm: 0,
    };
  });

  const r = new THREE.Vector3();
  const rn = new THREE.Vector3();
  const nw = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const spinQ = new THREE.Quaternion();
  let frame = 0;
  const record = () => {
    bodies.forEach((body, i) => {
      const k = (frame * count + i) * 7;
      data[k] = body.position.x;
      data[k + 1] = body.position.y;
      data[k + 2] = body.position.z;
      data[k + 3] = body.quaternion.x;
      data[k + 4] = body.quaternion.y;
      data[k + 5] = body.quaternion.z;
      data[k + 6] = body.quaternion.w;
    });
    frame++;
  };
  record();
  for (let f = 1; f < frames; f++) {
    for (let step = 0; step < substeps; step++) {
      bodies.forEach((body, i) => {
        if (body.asleep) return;
        const hull = hulls[i];
        body.velocity.multiplyScalar(Math.exp(-0.35 * dt));
        body.spin.multiplyScalar(Math.exp(-0.5 * dt));
        body.velocity.y -= gravity * dt;
        body.position.addScaledVector(body.velocity, dt);
        spinQ.set(body.spin.x * dt * 0.5, body.spin.y * dt * 0.5, body.spin.z * dt * 0.5, 0).multiply(body.quaternion);
        body.quaternion.set(
          body.quaternion.x + spinQ.x,
          body.quaternion.y + spinQ.y,
          body.quaternion.z + spinQ.z,
          body.quaternion.w + spinQ.w,
        );
        body.quaternion.normalize();
        // Plan des lettres : rebond mou (verre contre verre), rien ne passe derrière le mot
        let back = 0;
        for (const h of hull) {
          r.copy(h).applyQuaternion(body.quaternion);
          back = Math.max(back, o.wall - (body.position.z + r.z));
        }
        if (back > 0) {
          body.position.z += back;
          if (body.velocity.z < 0) body.velocity.z *= -0.25;
        }
        // Sol : point le plus enfoncé, impulsion au point de contact (rotation comprise)
        let depth = 0;
        let contact = -1;
        hull.forEach((h, k) => {
          r.copy(h).applyQuaternion(body.quaternion);
          const d = o.floor - (body.position.y + r.y);
          if (d > depth) {
            depth = d;
            contact = k;
          }
        });
        if (contact < 0) {
          body.calm = 0;
          return;
        }
        body.position.y += depth;
        // Posé sur une arête, un éclat mince bascule à plat (couple de la pesanteur, simplifié)
        nw.copy(shards[i].normal).applyQuaternion(body.quaternion);
        axis.set(0, nw.y >= 0 ? 1 : -1, 0).cross(nw).negate();
        body.spin.addScaledVector(axis, 38 * dt);
        body.spin.multiplyScalar(Math.exp(-3 * dt));
        r.copy(hull[contact]).applyQuaternion(body.quaternion);
        const vy = body.velocity.y + (body.spin.z * r.x - body.spin.x * r.z);
        if (vy < 0) {
          rn.set(-r.z, 0, r.x);
          const k = 1 + rn.lengthSq() / body.inertia;
          const j = (-(1 + restitution) * vy) / k;
          body.velocity.y += j;
          body.spin.addScaledVector(rn, j / body.inertia);
          // Frottement du sol : glissade et rotation freinées à chaque contact
          body.velocity.x *= 0.78;
          body.velocity.z *= 0.78;
          body.spin.multiplyScalar(0.8);
        }
        const energy = body.velocity.lengthSq() / (R * R) + body.spin.lengthSq() * 0.004;
        body.calm = energy < 0.02 ? body.calm + dt : 0;
        if (body.calm > 0.2) {
          body.asleep = true;
          body.velocity.set(0, 0, 0);
          body.spin.set(0, 0, 0);
        }
      });
    }
    record();
    yield;
  }
  return { count, frames, fps, data, sizes };
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

/**
 * Poses des éclats au temps `time` (s) dans une texture de 3 × count texels RGBA : position (w : rayon),
 * rotation, vitesse (w : 0).
 */
export function sampleShatter(track: ShardTrack, time: number, out: Float32Array) {
  const f = Math.min(Math.max(time, 0) * track.fps, track.frames - 1);
  const f0 = Math.floor(f);
  const f1 = Math.min(f0 + 1, track.frames - 1);
  const t = f - f0;
  const { count, data, fps } = track;
  for (let i = 0; i < count; i++) {
    const a = (f0 * count + i) * 7;
    const b = (f1 * count + i) * 7;
    const o = i * 12;
    for (let c = 0; c < 3; c++) {
      out[o + c] = data[a + c] + (data[b + c] - data[a + c]) * t;
      out[o + 8 + c] = f1 > f0 ? (data[b + c] - data[a + c]) * fps : 0;
    }
    out[o + 3] = track.sizes[i];
    qa.set(data[a + 3], data[a + 4], data[a + 5], data[a + 6]);
    qb.set(data[b + 3], data[b + 4], data[b + 5], data[b + 6]);
    qa.slerp(qb, t);
    out[o + 4] = qa.x;
    out[o + 5] = qa.y;
    out[o + 6] = qa.z;
    out[o + 7] = qa.w;
    out[o + 11] = 0;
  }
}
