import * as THREE from 'three';

// Ficelle du ballon : chaîne verlet (N points, distance fixe entre voisins), rendue en tube fin
// recalculé sur le CPU à chaque frame (quelques centaines de sommets). Elle traîne derrière le
// ballon, ondule au vent et se tortille ; tenue à la souris, son bout suit le pointeur.

const RADIAL = 6;
const SAMPLES_PER_SEGMENT = 3;

const tangent = new THREE.Vector3();
const side = new THREE.Vector3();
const up = new THREE.Vector3();
const FORWARD = new THREE.Vector3(0, 0, 1);

export class StringSim {
  readonly count: number;
  readonly points: Float32Array;
  private readonly previous: Float32Array;
  private readonly samples: Float32Array;
  readonly geometry: THREE.BufferGeometry;
  private readonly sampleCount: number;
  segment = 0.05;

  constructor(count: number) {
    this.count = count;
    this.points = new Float32Array(count * 3);
    this.previous = new Float32Array(count * 3);
    this.sampleCount = (count - 1) * SAMPLES_PER_SEGMENT + 1;
    this.samples = new Float32Array(this.sampleCount * 3);
    const vertices = this.sampleCount * RADIAL;
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    // Normales radiales : la ficelle satinée accroche la lumière du studio
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    const index: number[] = [];
    for (let s = 0; s < this.sampleCount - 1; s++) {
      for (let r = 0; r < RADIAL; r++) {
        const a = s * RADIAL + r;
        const b = s * RADIAL + ((r + 1) % RADIAL);
        const c = a + RADIAL;
        const d = b + RADIAL;
        index.push(a, c, b, b, c, d);
      }
    }
    this.geometry.setIndex(index);
    // Boîte large : la ficelle bouge sans recalcul de bornes (frustumCulled désactivé de toute façon)
    this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  }

  /** Ficelle tendue vers le bas depuis (x, y, z), longueur totale `length`. */
  reset(x: number, y: number, z: number, length: number) {
    this.segment = length / (this.count - 1);
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      this.points[k] = x;
      this.points[k + 1] = y - i * this.segment;
      this.points[k + 2] = z;
    }
    this.previous.set(this.points);
  }

  /**
   * Un pas de simulation. `top` : point d'accroche (nœud du ballon) ou null (ficelle lâchée) ;
   * `bottom` : point tenu (souris) ou null ; `held` : son indice (le bout par défaut).
   */
  step(
    dt: number,
    top: THREE.Vector3 | null,
    bottom: THREE.Vector3 | null,
    {
      gravity,
      damping,
      iterations,
      wind,
      time,
      held = this.count - 1,
    }: { gravity: number; damping: number; iterations: number; wind: number; time: number; held?: number },
  ) {
    const p = this.points;
    const q = this.previous;
    const dt2 = dt * dt;
    for (let i = 0; i < this.count; i++) {
      const k = i * 3;
      const vx = (p[k] - q[k]) * damping;
      const vy = (p[k + 1] - q[k + 1]) * damping;
      const vz = (p[k + 2] - q[k + 2]) * damping;
      q[k] = p[k];
      q[k + 1] = p[k + 1];
      q[k + 2] = p[k + 2];
      // Vent : ondulation qui descend le long de la ficelle (plus forte vers le bas)
      const t = i / (this.count - 1);
      const breeze = Math.sin(time * 2.3 - t * 5.5) * wind * t;
      p[k] += vx + breeze * dt2;
      p[k + 1] += vy - gravity * dt2;
      p[k + 2] += vz * 0.6;
    }
    for (let n = 0; n < iterations; n++) {
      if (top) {
        p[0] = top.x;
        p[1] = top.y;
        p[2] = top.z;
      }
      if (bottom) {
        const k = held * 3;
        p[k] = bottom.x;
        p[k + 1] = bottom.y;
        p[k + 2] = bottom.z;
      }
      for (let i = 0; i < this.count - 1; i++) {
        const a = i * 3;
        const b = a + 3;
        const dx = p[b] - p[a];
        const dy = p[b + 1] - p[a + 1];
        const dz = p[b + 2] - p[a + 2];
        const length = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        const diff = (length - this.segment) / length;
        // Points épinglés (nœud, point tenu) : la correction va entièrement à l'autre point
        const pinnedA = (i === 0 && top !== null) || (bottom !== null && i === held);
        const pinnedB = bottom !== null && i + 1 === held;
        const wa = pinnedA ? 0 : pinnedB ? 1 : 0.5;
        const wb = pinnedB ? 0 : pinnedA ? 1 : 0.5;
        p[a] += dx * diff * wa;
        p[a + 1] += dy * diff * wa;
        p[a + 2] += dz * diff * wa;
        p[b] -= dx * diff * wb;
        p[b + 1] -= dy * diff * wb;
        p[b + 2] -= dz * diff * wb;
      }
    }
  }

  /** Catmull-Rom entre les points, puis anneaux du tube (rayon s'affinant vers le bout). */
  updateGeometry(radius: number) {
    const p = this.points;
    const s = this.samples;
    const last = this.count - 1;
    let o = 0;
    for (let i = 0; i < last; i++) {
      const i0 = Math.max(i - 1, 0) * 3;
      const i1 = i * 3;
      const i2 = (i + 1) * 3;
      const i3 = Math.min(i + 2, last) * 3;
      for (let j = 0; j < SAMPLES_PER_SEGMENT; j++) {
        const t = j / SAMPLES_PER_SEGMENT;
        const t2 = t * t;
        const t3 = t2 * t;
        for (let c = 0; c < 3; c++) {
          s[o + c] =
            0.5 *
            (2 * p[i1 + c] +
              (-p[i0 + c] + p[i2 + c]) * t +
              (2 * p[i0 + c] - 5 * p[i1 + c] + 4 * p[i2 + c] - p[i3 + c]) * t2 +
              (-p[i0 + c] + 3 * p[i1 + c] - 3 * p[i2 + c] + p[i3 + c]) * t3);
        }
        o += 3;
      }
    }
    s[o] = p[last * 3];
    s[o + 1] = p[last * 3 + 1];
    s[o + 2] = p[last * 3 + 2];

    const position = this.geometry.attributes.position as THREE.BufferAttribute;
    const normal = this.geometry.attributes.normal as THREE.BufferAttribute;
    const out = position.array as Float32Array;
    const normals = normal.array as Float32Array;
    for (let i = 0; i < this.sampleCount; i++) {
      const a = Math.max(i - 1, 0) * 3;
      const b = Math.min(i + 1, this.sampleCount - 1) * 3;
      tangent.set(s[b] - s[a], s[b + 1] - s[a + 1], s[b + 2] - s[a + 2]).normalize();
      side.crossVectors(tangent, FORWARD);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      up.crossVectors(side, tangent).normalize();
      const r = radius * (1 - (i / (this.sampleCount - 1)) * 0.35);
      for (let k = 0; k < RADIAL; k++) {
        const angle = (k / RADIAL) * Math.PI * 2;
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        const v = (i * RADIAL + k) * 3;
        out[v] = s[i * 3] + (side.x * ca + up.x * sa) * r;
        out[v + 1] = s[i * 3 + 1] + (side.y * ca + up.y * sa) * r;
        out[v + 2] = s[i * 3 + 2] + (side.z * ca + up.z * sa) * r;
        normals[v] = side.x * ca + up.x * sa;
        normals[v + 1] = side.y * ca + up.y * sa;
        normals[v + 2] = side.z * ca + up.z * sa;
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
  }

  /** Bout libre de la ficelle et direction du dernier segment. */
  end(target: THREE.Vector3) {
    const k = (this.count - 1) * 3;
    return target.set(this.points[k], this.points[k + 1], this.points[k + 2]);
  }

  dispose() {
    this.geometry.dispose();
  }
}
