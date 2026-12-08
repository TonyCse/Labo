import * as THREE from 'three';
import type { SplashRay } from './balloonState';

// Explosion du ballon (partie 3D) : gouttes brillantes projetées en étoile, étirées dans le sens
// de leur vitesse, et lambeaux de latex qui tournoient puis retombent. Instanciés, sans React.

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  size: number;
  life: number;
  age: number;
  spin: THREE.Vector3;
  rotation: THREE.Euler;
}

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const scale = new THREE.Vector3();
const direction = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);

export class PopBurst {
  readonly drops: THREE.InstancedMesh;
  readonly shreds: THREE.InstancedMesh;
  private readonly dropParticles: Particle[] = [];
  private readonly shredParticles: Particle[] = [];
  private active = false;

  constructor(
    dropCount: number,
    shredCount: number,
    shredGeometry: THREE.BufferGeometry,
    dropMaterial: THREE.Material,
    shredMaterial: THREE.Material,
  ) {
    const dropGeometry = new THREE.SphereGeometry(1, 14, 10);
    this.drops = new THREE.InstancedMesh(dropGeometry, dropMaterial, dropCount);
    this.shreds = new THREE.InstancedMesh(shredGeometry, shredMaterial, shredCount);
    for (const mesh of [this.drops, this.shreds]) {
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.userData.precompile = true;
    }
    const make = (): Particle => ({
      position: new THREE.Vector3(),
      velocity: new THREE.Vector3(),
      size: 0,
      life: 1,
      age: 0,
      spin: new THREE.Vector3(),
      rotation: new THREE.Euler(),
    });
    for (let i = 0; i < dropCount; i++) this.dropParticles.push(make());
    for (let i = 0; i < shredCount; i++) this.shredParticles.push(make());
  }

  /** Lance l'explosion depuis `center` ; `radius` : rayon du ballon ; `rays` : étoile partagée avec la tache 2D. */
  spawn(center: THREE.Vector3, radius: number, rays: SplashRay[], speed: number, random: () => number) {
    this.active = true;
    this.dropParticles.forEach((p, i) => {
      const ray = rays[i % rays.length];
      // Une goutte par branche de l'étoile, les autres en gerbe libre (plus fines)
      const onRay = i < rays.length;
      const angle = onRay ? ray.angle : random() * Math.PI * 2;
      direction.set(Math.cos(angle), Math.sin(angle), (random() - 0.5) * 0.6).normalize();
      p.position.copy(center).addScaledVector(direction, radius * (0.82 + random() * 0.12));
      p.velocity
        .copy(direction)
        .multiplyScalar(radius * speed * (onRay ? 0.55 + ray.distance * 0.3 : 0.5 + random() * 0.7) * (0.8 + random() * 0.4));
      p.size = radius * (onRay && ray.tear ? 0.035 + ray.size * 0.14 : 0.016 + random() * 0.022);
      p.life = 0.55 + random() * 0.3;
      p.age = 0;
    });
    this.shredParticles.forEach((p) => {
      direction.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1).normalize();
      p.position.copy(center).addScaledVector(direction, radius * (0.6 + random() * 0.35));
      p.velocity.copy(direction).multiplyScalar(radius * (1.6 + random() * 1.8));
      p.velocity.y += radius * 1.4;
      p.size = radius * (0.14 + random() * 0.12);
      p.life = 1.5 + random() * 0.8;
      p.age = 0;
      p.spin.set(random() * 14 - 7, random() * 14 - 7, random() * 10 - 5);
      p.rotation.set(random() * 6, random() * 6, random() * 6);
    });
    this.drops.visible = true;
    this.shreds.visible = true;
  }

  stop() {
    this.active = false;
    this.drops.visible = false;
    this.shreds.visible = false;
  }

  /** `gravity` en unités scène par s² (proportionnelle à l'écran). */
  update(dt: number, gravity: number) {
    if (!this.active) return;
    let alive = false;
    this.dropParticles.forEach((p, i) => {
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        matrix.makeScale(0, 0, 0);
      } else {
        alive = true;
        p.velocity.multiplyScalar(Math.pow(0.12, dt));
        p.velocity.y -= gravity * 0.35 * dt;
        p.position.addScaledVector(p.velocity, dt);
        const speed = p.velocity.length();
        direction.copy(p.velocity).normalize();
        quaternion.setFromUnitVectors(Z, direction);
        // Étirée dans le sens de la vitesse, rétrécit en fin de vie (la tache 2D prend le relais)
        const shrink = 1 - k * k;
        const stretch = 1 + Math.min(speed / Math.max(p.size * 14, 1e-4), 3.2);
        scale.set(p.size * shrink, p.size * shrink, p.size * shrink * stretch);
        matrix.compose(p.position, quaternion, scale);
      }
      this.drops.setMatrixAt(i, matrix);
    });
    this.shredParticles.forEach((p, i) => {
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        matrix.makeScale(0, 0, 0);
      } else {
        alive = true;
        // Freinage de l'air, puis chute en tournoyant
        p.velocity.multiplyScalar(Math.pow(0.25, dt));
        p.velocity.y -= gravity * dt;
        p.position.addScaledVector(p.velocity, dt);
        p.rotation.x += p.spin.x * dt;
        p.rotation.y += p.spin.y * dt;
        p.rotation.z += p.spin.z * dt;
        quaternion.setFromEuler(p.rotation);
        const fade = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1;
        scale.setScalar(p.size * fade);
        matrix.compose(p.position, quaternion, scale);
      }
      this.shreds.setMatrixAt(i, matrix);
    });
    this.drops.instanceMatrix.needsUpdate = true;
    this.shreds.instanceMatrix.needsUpdate = true;
    if (!alive) this.stop();
  }

  dispose() {
    this.drops.geometry.dispose();
    this.drops.dispose();
    this.shreds.dispose();
  }
}
