import * as THREE from 'three';
import { seededRandom } from '@/lib/math';
import { FLASK, FLASK_OUTER_PROFILE } from './flask.constants';

// Bris de la fiole (transition T1), sans dépendance :
// 1. Pré-fracture : la paroi (surface de révolution) est « déroulée » (tour × longueur du profil) et
//    découpée en cellules de Voronoi convexes (graines bien réparties, domaine périodique en tour).
//    Chaque cellule devient un éclat épais : face extérieure, face intérieure et tranche.
// 2. Simulation précalculée en pas fixe : gravité, rotation, traînée, rebonds amortis sur le sol
//    (impulsions au point de contact). Enregistrée image par image, rejouée au défilement : le bris
//    est réversible (en remontant, la fiole se reconstitue).
// Repère : celui de la fiole (origine au centre du ballon, axe y vertical).

/** Rayon de référence du déroulé : un tour vaut 2π × REF_RADIUS. */
const REF_RADIUS = 0.42;
/** Subdivision des éclats (unités déroulées) : les faces suivent la courbure. */
const STEP = 0.07;
/** Épaisseur du verre des éclats. */
const THICKNESS = 0.034;

type V2 = [number, number];

interface ProfilePoint3 {
  r: number;
  y: number;
  nr: number;
  ny: number;
}

/** Échantillonne le profil extérieur à l'abscisse curviligne `s` (position et normale lissée). */
function createProfile() {
  const points = FLASK_OUTER_PROFILE;
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    cumulative.push(cumulative[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  }
  // Normales aux sommets : moyenne des deux segments voisins (ombrage lisse)
  const normals: V2[] = points.map((_, i) => {
    const a = points[Math.max(i - 1, 0)];
    const b = points[Math.min(i + 1, points.length - 1)];
    const dr = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dr, dy) || 1;
    return [dy / len, -dr / len];
  });
  const length = cumulative[cumulative.length - 1];
  const at = (s: number, out: ProfilePoint3) => {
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

/** Garde la partie du polygone convexe telle que nx·x + ny·y ≤ c (Sutherland–Hodgman). */
function clip(polygon: V2[], nx: number, ny: number, c: number): V2[] {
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

/** Graines bien réparties (meilleur candidat) dans le domaine périodique [0, period) × [0, length]. */
function scatterSeeds(count: number, period: number, length: number, random: () => number): V2[] {
  const seeds: V2[] = [];
  for (let i = 0; i < count; i++) {
    let best: V2 = [0, 0];
    let bestDistance = -1;
    for (let k = 0; k < 14; k++) {
      // Un peu plus de petits éclats vers le bas du ballon (là où la pression pousse)
      const candidate: V2 = [random() * period, Math.pow(random(), 1.08) * length];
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
  /** Centre de l'éclat (repère de la fiole) : position initiale de la simulation. */
  center: THREE.Vector3;
  /** Points de contact (coins des faces, relatifs au centre) et rayon de l'éclat. */
  hull: THREE.Vector3[];
  size: number;
}

export interface Fracture {
  geometry: THREE.BufferGeometry;
  shards: Shard[];
}

/**
 * Découpe la paroi en `count` éclats. Géométrie unique (attribut `aShard` = indice de l'éclat,
 * positions relatives au centre de l'éclat) ; groupe 0 = faces, groupe 1 = tranches.
 */
export function createFracture(count: number, seed = 11): Fracture {
  const random = seededRandom(seed);
  const profile = createProfile();
  const period = Math.PI * 2 * REF_RADIUS;
  const length = profile.length;
  const seeds = scatterSeeds(count, period, length, random);

  const faces: number[] = [];
  const faceNormals: number[] = [];
  const faceIds: number[] = [];
  const edges: number[] = [];
  const edgeNormals: number[] = [];
  const edgeIds: number[] = [];
  const shards: Shard[] = [];

  const sample: ProfilePoint3 = { r: 0, y: 0, nr: 0, ny: 0 };
  /** Point du déroulé → paroi extérieure (out) et intérieure (inner), normale extérieure. */
  const surface = (x: number, y: number, outer: THREE.Vector3, inner: THREE.Vector3, normal: THREE.Vector3) => {
    profile.at(y, sample);
    const angle = x / REF_RADIUS;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    normal.set(sample.nr * c, sample.ny, sample.nr * s);
    outer.set(sample.r * c, sample.y, sample.r * s);
    inner.copy(outer).addScaledVector(normal, -THICKNESS);
  };

  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c3 = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const faceNormal = new THREE.Vector3();
  const expected = new THREE.Vector3();

  for (let index = 0; index < seeds.length; index++) {
    const [sx, sy] = seeds[index];
    // Cellule de Voronoi : rectangle d'une demi-période de part et d'autre, coupé par les bissectrices
    let polygon: V2[] = [
      [sx - period / 2, 0],
      [sx + period / 2, 0],
      [sx + period / 2, length],
      [sx - period / 2, length],
    ];
    for (let j = 0; j < seeds.length; j++) {
      for (const shift of [-period, 0, period]) {
        if (j === index && shift === 0) continue;
        const ox = seeds[j][0] + shift;
        const oy = seeds[j][1];
        const nx = ox - sx;
        const ny = oy - sy;
        polygon = clip(polygon, nx, ny, nx * (sx + ox) * 0.5 + ny * (sy + oy) * 0.5);
        if (polygon.length < 3) break;
      }
    }
    if (polygon.length < 3) continue;

    // Contour subdivisé (les arêtes droites du déroulé suivent la paroi) et centre
    const boundary: V2[] = [];
    const corners: number[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i];
      const q = polygon[(i + 1) % polygon.length];
      const steps = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / STEP));
      corners.push(boundary.length);
      for (let k = 0; k < steps; k++) boundary.push([p[0] + ((q[0] - p[0]) * k) / steps, p[1] + ((q[1] - p[1]) * k) / steps]);
    }
    const cx = polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length;
    const cy = polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length;
    let reach = 0;
    for (const p of boundary) reach = Math.max(reach, Math.hypot(p[0] - cx, p[1] - cy));
    const rings = Math.max(1, Math.ceil(reach / STEP));

    // Centre de l'éclat : milieu de la paroi sous le centre du déroulé
    const outerC = new THREE.Vector3();
    const innerC = new THREE.Vector3();
    surface(cx, cy, outerC, innerC, expected);
    const center = outerC.clone().add(innerC).multiplyScalar(0.5);

    const pushFace = (target: number[], normals: number[], ids: number[], verts: THREE.Vector3[], vnormals: THREE.Vector3[]) => {
      for (let i = 0; i < 3; i++) {
        target.push(verts[i].x - center.x, verts[i].y - center.y, verts[i].z - center.z);
        normals.push(vnormals[i].x, vnormals[i].y, vnormals[i].z);
        ids.push(index);
      }
    };

    // Faces : anneaux concentriques du centre vers le contour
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
      // Orientation : face extérieure tournée vers l'extérieur (pôle : déroulé singulier)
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
      pushFace(faces, faceNormals, faceIds, outerV, normalV);
      pushFace(faces, faceNormals, faceIds, innerV, innerN);
    };
    for (let m = 1; m <= rings; m++) {
      for (let k = 0; k < boundary.length; k++) {
        const outer0 = ringPoint(m, k);
        const outer1 = ringPoint(m, k + 1);
        if (m === 1) {
          emitTriangle([cx, cy], outer0, outer1);
        } else {
          const inner0 = ringPoint(m - 1, k);
          const inner1 = ringPoint(m - 1, k + 1);
          emitTriangle(inner0, outer0, outer1);
          emitTriangle(inner0, outer1, inner1);
        }
      }
    }

    // Tranche : quads entre faces extérieure et intérieure le long du contour (sauf au pôle, réduit à un point)
    const o0 = new THREE.Vector3();
    const i0 = new THREE.Vector3();
    const o1 = new THREE.Vector3();
    const i1 = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let k = 0; k < boundary.length; k++) {
      const p = boundary[k];
      const q = boundary[(k + 1) % boundary.length];
      if (p[1] < 1e-4 && q[1] < 1e-4) continue;
      surface(p[0], p[1], o0, i0, n);
      surface(q[0], q[1], o1, i1, n);
      const quads: THREE.Vector3[][] = [
        [o0, o1, i1],
        [o0, i1, i0],
      ];
      for (const tri of quads) {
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
        pushFace(edges, edgeNormals, edgeIds, [a, b, c3], [faceNormal, faceNormal, faceNormal]);
      }
    }

    // Points de contact : coins et milieux des arêtes, sur les deux faces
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
    shards.push({ center, hull, size: Math.max(size, 0.02) });
  }

  // Réindexation : les éclats retenus sont numérotés dans l'ordre
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array(faces.length + edges.length);
  positions.set(faces, 0);
  positions.set(edges, faces.length);
  const normals = new Float32Array(faceNormals.length + edgeNormals.length);
  normals.set(faceNormals, 0);
  normals.set(edgeNormals, faceNormals.length);
  const ids = new Float32Array(faceIds.length + edgeIds.length);
  const remap = new Map<number, number>();
  [...faceIds, ...edgeIds].forEach((id, i) => {
    if (!remap.has(id)) remap.set(id, remap.size);
    ids[i] = remap.get(id)!;
  });
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('aShard', new THREE.BufferAttribute(ids, 1));
  geometry.addGroup(0, faceIds.length, 0);
  geometry.addGroup(faceIds.length, edgeIds.length, 1);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 50);
  return { geometry, shards };
}

/** Rejeu enregistré : `frames` images de `count` éclats (position xyz, quaternion xyzw). */
export interface ShardTrack {
  count: number;
  frames: number;
  fps: number;
  duration: number;
  data: Float32Array;
}

export interface ShatterOptions {
  /** Hauteur du sol (repère de la fiole). */
  floor: number;
  duration?: number;
  seed?: number;
}

/** Simule l'explosion en pas fixe et l'enregistre (60 images par seconde de simulation). */
export function simulateShatter(shards: Shard[], { floor, duration = 3, seed = 23 }: ShatterOptions): ShardTrack {
  const random = seededRandom(seed);
  const count = shards.length;
  const fps = 60;
  const substeps = 3;
  const dt = 1 / (fps * substeps);
  const frames = Math.round(duration * fps) + 1;
  const data = new Float32Array(frames * count * 7);
  const gravity = 6.2;
  const restitution = 0.3;
  const origin = new THREE.Vector3(0, -0.16, 0.08);

  const bodies = shards.map((shard) => {
    const position = shard.center.clone();
    const direction = shard.center.clone().sub(origin).normalize();
    const neck = shard.center.y > FLASK.neck.junctionY;
    const speed = neck ? 0.7 + random() * 0.9 : 1.2 + random() * 1.5;
    const velocity = direction.multiplyScalar(speed);
    velocity.y += neck ? 1.4 + random() * 0.9 : 0.8 + random() * 1.0;
    velocity.x += (random() - 0.5) * 0.7;
    velocity.z += (random() - 0.5) * 0.7 + (shard.center.z > 0 ? 0.35 : 0);
    const spin = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize().multiplyScalar(3 + random() * 9);
    return {
      position,
      velocity,
      spin,
      quaternion: new THREE.Quaternion(),
      inertia: shard.size * shard.size * 0.3,
      asleep: false,
      calm: 0,
    };
  });

  const r = new THREE.Vector3();
  const rn = new THREE.Vector3();
  const spinQ = new THREE.Quaternion();
  let frame = 0;
  const record = () => {
    bodies.forEach((body, i) => {
      const o = (frame * count + i) * 7;
      data[o] = body.position.x;
      data[o + 1] = body.position.y;
      data[o + 2] = body.position.z;
      data[o + 3] = body.quaternion.x;
      data[o + 4] = body.quaternion.y;
      data[o + 5] = body.quaternion.z;
      data[o + 6] = body.quaternion.w;
    });
    frame++;
  };
  record();
  for (let f = 1; f < frames; f++) {
    for (let step = 0; step < substeps; step++) {
      bodies.forEach((body, i) => {
        if (body.asleep) return;
        const shard = shards[i];
        // Traînée de l'air, gravité
        body.velocity.multiplyScalar(Math.exp(-0.22 * dt));
        body.spin.multiplyScalar(Math.exp(-0.35 * dt));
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
        // Sol : point le plus enfoncé, impulsion au point de contact (rotation comprise)
        let depth = 0;
        let contact = -1;
        shard.hull.forEach((h, k) => {
          r.copy(h).applyQuaternion(body.quaternion);
          const d = floor - (body.position.y + r.y);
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
        r.copy(shard.hull[contact]).applyQuaternion(body.quaternion);
        // Vitesse du point de contact : v + ω × r
        const vy = body.velocity.y + (body.spin.z * r.x - body.spin.x * r.z);
        if (vy < 0) {
          rn.set(-r.z, 0, r.x);
          const k = 1 + rn.lengthSq() / body.inertia;
          const j = (-(1 + restitution) * vy) / k;
          body.velocity.y += j;
          body.spin.addScaledVector(rn, j / body.inertia);
          // Frottement : glissade et rotation freinées à chaque contact
          body.velocity.x *= 0.82;
          body.velocity.z *= 0.82;
          body.spin.multiplyScalar(0.86);
        }
        const energy = body.velocity.lengthSq() + body.spin.lengthSq() * 0.01;
        body.calm = energy < 0.012 ? body.calm + dt : 0;
        if (body.calm > 0.25) {
          body.asleep = true;
          body.velocity.set(0, 0, 0);
          body.spin.set(0, 0, 0);
        }
      });
    }
    record();
  }
  return { count, frames, fps, duration, data };
}

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

/** Pose des éclats au temps `time` (s) : positions (xyz) et rotations (xyzw) interpolées. */
export function sampleTrack(track: ShardTrack, time: number, positions: Float32Array, rotations: Float32Array) {
  const f = Math.min(Math.max(time, 0) * track.fps, track.frames - 1);
  const f0 = Math.floor(f);
  const f1 = Math.min(f0 + 1, track.frames - 1);
  const t = f - f0;
  const { count, data } = track;
  for (let i = 0; i < count; i++) {
    const a = (f0 * count + i) * 7;
    const b = (f1 * count + i) * 7;
    positions[i * 3] = data[a] + (data[b] - data[a]) * t;
    positions[i * 3 + 1] = data[a + 1] + (data[b + 1] - data[a + 1]) * t;
    positions[i * 3 + 2] = data[a + 2] + (data[b + 2] - data[a + 2]) * t;
    qa.set(data[a + 3], data[a + 4], data[a + 5], data[a + 6]);
    qb.set(data[b + 3], data[b + 4], data[b + 5], data[b + 6]);
    qa.slerp(qb, t);
    rotations[i * 4] = qa.x;
    rotations[i * 4 + 1] = qa.y;
    rotations[i * 4 + 2] = qa.z;
    rotations[i * 4 + 3] = qa.w;
  }
}
