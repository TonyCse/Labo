import * as THREE from 'three';
import { STAR_FS, STAR_VS, starColor } from '@/components/tunnel/starShader';
import { seededRandom } from '@/lib/math';
import { CAMERA } from '../config';
import { layoutRings, pathPoint, tunnelView, updateTunnelView, type RingLayout, type TunnelPose, type TunnelTuning } from './path';
import { SpaceObjects, type SpaceTuning } from './space';
import { DUST_FS, DUST_VS, LIGHT_FS, LIGHT_VS, RING_FS, RING_VS, SKY_FS, SKY_VS } from './tunnelShaders';

// Scène du tunnel de la fin, hors React et hors de la scène de /bizarre : elle a sa caméra et se rend dans
// une cible linéaire que le portail pose dans le trou du R (puis sur tout l'écran). Contenu repris du
// tunnel de l'accueil : ciel bleu nuit et Voie lactée, étoiles lointaines (à l'infini) et proches
// (parallaxe), anneaux à arcs brillants le long de l'hélice, poussière étirée par la vitesse, lumière du
// bout. Géométries refaites quand les réglages, le nombre d'étoiles ou le format changent. Objets de l'espace
// (`space.ts` : planètes, engins, astéroïdes, comète) dessinés après les étoiles et la lumière du bout ; ils
// écrivent la profondeur, contre laquelle anneaux et poussière sont testés (la cible a un tampon de profondeur).
// Sortie : la galaxie rosit (`rose` : ciel, anneaux, poussière, lumière du bout, objets éclairés par le jour
// qui passe le latex, rien n'est caché : la caméra retournée revoit le chemin de l'aller, plus loin), puis la
// membrane (`latex`) : parois roses, anneaux en stries, lumière du bout devenue le col (`tunnelShaders.ts`) ;
// les objets de l'espace s'effacent derrière elle.

const RING_SEGMENTS = 256;

/** Mélange prémultiplié : alpha nul = addition (anneaux, lumière du bout), alpha > 0 = recouvrement (latex). */
const PREMULTIPLIED = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.OneFactor,
  blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
} as const;

/** Fenêtre du studio, dehors (repère de la caméra au départ) : la membrane est plus claire de ce côté. */
const KEY_DIR = new THREE.Vector3(-0.5, 0.75, -0.45).normalize();

export interface TunnelCounts {
  stars: number;
  nearStars: number;
  dust: number;
  asteroids: number;
  holeSteps: number;
}

function createRingGeometry(layout: RingLayout) {
  const geometry = new THREE.InstancedBufferGeometry();
  const ring = new Float32Array((RING_SEGMENTS + 1) * 4);
  const index: number[] = [];
  for (let j = 0; j <= RING_SEGMENTS; j++) {
    const angle = (j / RING_SEGMENTS) * Math.PI * 2;
    ring.set([angle, -1, angle, 1], j * 4);
    if (j < RING_SEGMENTS) {
      const a = j * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  geometry.setIndex(index);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RING_SEGMENTS + 1) * 2 * 3), 3));
  geometry.setAttribute('aRing', new THREE.BufferAttribute(ring, 2));
  geometry.setAttribute('iCenter', new THREE.InstancedBufferAttribute(layout.center, 4));
  geometry.setAttribute('iBasisX', new THREE.InstancedBufferAttribute(layout.basisX, 3));
  geometry.setAttribute('iBasisY', new THREE.InstancedBufferAttribute(layout.basisY, 3));
  geometry.setAttribute('iParams', new THREE.InstancedBufferAttribute(layout.params, 4));
  geometry.instanceCount = layout.count;
  return geometry;
}

function createDust(count: number, t: TunnelTuning) {
  const random = seededRandom(41);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex([0, 1, 2, 1, 3, 2]);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  geometry.setAttribute('aQuad', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), 2));
  const dust = new Float32Array(count * 4);
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const s = -6 + random() * (t.lightAt + 9);
    pathPoint(s, t, p);
    const r = 0.2 + Math.pow(random(), 0.8) * 3.4;
    const a = random() * Math.PI * 2;
    dust.set([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.z, random()], i * 4);
  }
  geometry.setAttribute('iDust', new THREE.InstancedBufferAttribute(dust, 4));
  geometry.instanceCount = count;
  return geometry;
}

function starGeometry(count: number, place: (random: () => number, target: Float32Array, i: number) => void, size: (random: () => number) => [number, number], seed: number) {
  const random = seededRandom(seed);
  const positions = new Float32Array(count * 3);
  const stars = new Float32Array(count * 4);
  const colors = new Float32Array(count * 3);
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    place(random, positions, i);
    const [px, bright] = size(random);
    stars.set([px, random(), random(), bright], i * 4);
    starColor(random(), color);
    colors.set([color.r, color.g, color.b], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aStar', new THREE.BufferAttribute(stars, 4));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

/** Étoiles proches : coquille large autour de la trajectoire (recul du zoom compris). */
function createNearStars(count: number, t: TunnelTuning) {
  const p = new THREE.Vector3();
  return starGeometry(
    count,
    (random, target, i) => {
      pathPoint(-14 + random() * (t.lightAt + 54), t, p);
      const r = 4.5 + Math.pow(random(), 0.6) * 24;
      const a = random() * Math.PI * 2;
      target.set([p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, p.z], i * 3);
    },
    (random) => [0.9 + Math.pow(random(), 5) * 3.2, 0.35 + Math.pow(random(), 3) * 1.6],
    97,
  );
}

/** Normale du plan galactique (repère de la caméra au départ) : bande inclinée de `bandTilt` degrés. */
function bandNormal(t: TunnelTuning, target: THREE.Vector3) {
  const tilt = THREE.MathUtils.degToRad(t.bandTilt);
  return target.set(-Math.sin(tilt), Math.cos(tilt), -t.bandOffset).normalize();
}

function bulgeDirection(t: TunnelTuning, normal: THREE.Vector3, target: THREE.Vector3) {
  const tilt = THREE.MathUtils.degToRad(t.bandTilt);
  target.set(0, 0, -1).addScaledVector(new THREE.Vector3(Math.cos(tilt), Math.sin(tilt), 0), t.bulgeShift);
  target.addScaledVector(normal, -target.dot(normal));
  return target.normalize();
}

/** Étoiles lointaines : sphère complète (à l'infini), une part resserrée sur le plan galactique. */
function createFarStars(count: number, t: TunnelTuning) {
  const normal = bandNormal(t, new THREE.Vector3());
  const d = new THREE.Vector3();
  let inBand = false;
  let gaussRandom: () => number = Math.random;
  const gauss = () => {
    const u = Math.max(gaussRandom(), 1e-6);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * gaussRandom());
  };
  return starGeometry(
    count,
    (random, target, i) => {
      gaussRandom = random;
      d.set(gauss(), gauss(), gauss()).normalize();
      inBand = random() < 0.5;
      if (inBand) d.addScaledVector(normal, -d.dot(normal) + gauss() * t.bandWidth * 0.55).normalize();
      target.set([d.x * 60, d.y * 60, d.z * 60], i * 3);
    },
    (random) => {
      const big = Math.pow(random(), inBand ? 9 : 6);
      return [0.55 + big * 3.4, (inBand ? 0.3 : 0.4) + big * 2.2 + random() * 0.35];
    },
    211,
  );
}

function shader(vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: Partial<THREE.ShaderMaterialParameters> = {}) {
  return new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    ...extra,
  });
}

export interface TunnelFrame {
  /** Profondeur visée (unités), pointeur (-1 → 1), pas de temps, gel ou mouvement réduit. */
  goal: number;
  pointerX: number;
  pointerY: number;
  delta: number;
  still: boolean;
  /** Taille de l'écran (px CSS), px de la cible par px CSS, point de fuite à l'écran (px). */
  width: number;
  height: number;
  pixelRatio: number;
  vanishX: number;
  vanishY: number;
  /** Anneaux allumés (cascade), étoiles allumées une à une, arrivée au bout, teinte de la formule. */
  rings: number;
  stars: number;
  arrival: number;
  formula: THREE.Color;
  /** Sortie : galaxie rosie (0 → 1), membrane de latex (0 → 1), ses teintes (linéaires), col vu de dedans (unités, plis). */
  rose: number;
  latex: number;
  membrane: THREE.Color;
  deep: THREE.Color;
  neckOpen: number;
  neckLip: number;
  pleats: number;
  /** Pivot de la caméra vers d'où elle vient (rad, 0 → pi) : elle recule vers le col ; part du pivot (0 → 1). */
  back: number;
  look: number;
  /**
   * Voile de la membrane sur le ciel (0 → 1, séparé de `latex` : la galaxie reste vue au travers) ; lumière du
   * bout dessinée (non : la caméra est hors du tunnel, le vrai col du ballon la remplace) ; pose imposée de la
   * caméra (galaxie vue dans le ballon), sinon la marche au défilement.
   */
  skin: number;
  light: boolean;
  pose: TunnelPose | null;
  /** Anneaux effacés (0 → 1) : au bout du tunnel, avant le demi-tour (2026-12-26, demandé). */
  ringsGone: number;
  /** Champ vertical (degrés) : élargi pour que la galaxie vue dans le ballon rétrécisse avec lui ; sinon celui de la scène. */
  fov?: number;
}

export class TunnelWorld {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, 200);
  /** Horloge du tunnel (s), arrêtée au gel et en mouvement réduit. */
  time = 0;
  private key = '';
  private readonly shared = {
    uTime: { value: 0 },
    uSpace: { value: 0 },
    uFormula: { value: new THREE.Color('#BFD3FF') },
    uTint: { value: 0.25 },
    uExit: { value: 0 },
    uRose: { value: 0 },
    uLatex: { value: 0 },
    uMembrane: { value: new THREE.Color('#e0628c') },
  };
  private readonly sky: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly far: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly near: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly rings: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly dust: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly light: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly space = new SpaceObjects();
  private readonly scratch = {
    normal: new THREE.Vector3(),
    bulge: new THREE.Vector3(),
    rot: new THREE.Matrix4(),
    m3: new THREE.Matrix3(),
    neck: new THREE.Vector3(),
    inverse: new THREE.Quaternion(),
  };

  constructor() {
    this.scene.background = new THREE.Color(0x000000);
    const star = (near: number) =>
      shader(STAR_VS, STAR_FS, {
        uTime: { value: 0 },
        uPixelRatio: { value: 1 },
        uReveal: { value: 1 },
        uTwinkle: { value: 0.35 },
        uNear: { value: near },
        uOpacity: { value: 1 },
      });
    this.sky = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      shader(
        SKY_VS,
        SKY_FS,
        {
          uRot: { value: new THREE.Matrix3() },
          uTanHalf: { value: Math.tan(THREE.MathUtils.degToRad(CAMERA.fov / 2)) },
          uAspect: { value: 1 },
          uShift: { value: new THREE.Vector2() },
          uNormal: { value: new THREE.Vector3(0, 1, 0) },
          uBulge: { value: new THREE.Vector3(0, 0, -1) },
          uSky: { value: new THREE.Color('#0A1022') },
          uBandColor: { value: new THREE.Color('#5a74c8') },
          uCoreColor: { value: new THREE.Color('#c9d6ff') },
          uBandWidth: { value: 0.085 },
          uBand: { value: 1 },
          uLanes: { value: 0.8 },
          uRose: this.shared.uRose,
          uLatex: { value: 0 },
          uMembrane: this.shared.uMembrane,
          uNeckDir: { value: new THREE.Vector3(0, 0, -1) },
          uKeyDir: { value: KEY_DIR },
        },
        { blending: THREE.NoBlending, transparent: false },
      ),
    );
    this.far = new THREE.Points(new THREE.BufferGeometry(), star(0));
    this.far.matrixAutoUpdate = false;
    this.near = new THREE.Points(new THREE.BufferGeometry(), star(1));
    this.light = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      shader(
        LIGHT_VS,
        LIGHT_FS,
        {
          ...this.shared,
          uLightRadius: { value: 2.6 },
          uLightIntensity: { value: 2.2 },
          uArrival: { value: 0 },
          uDeep: { value: new THREE.Color('#a8355f') },
          uNeckOpen: { value: 0.42 },
          uNeckLip: { value: 0.14 },
          uPleats: { value: 11 },
        },
        PREMULTIPLIED,
      ),
    );
    this.rings = new THREE.Mesh(
      new THREE.BufferGeometry(),
      shader(
        RING_VS,
        RING_FS,
        {
          ...this.shared,
          uPixelWorld: { value: 0.001 },
          uWidth: { value: 0.0045 },
          uPixels: { value: 1.1 },
          uBase: { value: 0.3 },
          uArc: { value: 5 },
          uArcLength: { value: 1.4 },
          uArcStep: { value: 0.95 },
          uArcSpeed: { value: 0.05 },
          uDepth: { value: 64 },
          uGone: { value: 0 },
        },
        // Rubans construits face à la caméra : leur sens de parcours dépend du regard ; cachés par les objets
        { side: THREE.DoubleSide, depthTest: true, ...PREMULTIPLIED },
      ),
    );
    this.dust = new THREE.Mesh(
      new THREE.BufferGeometry(),
      shader(
        DUST_VS,
        DUST_FS,
        {
          ...this.shared,
          uMotion: { value: new THREE.Vector3() },
          uResolution: { value: new THREE.Vector2(1, 1) },
          uWidthPx: { value: 1.4 },
          uIntensity: { value: 0.9 },
        },
        { side: THREE.DoubleSide, depthTest: true },
      ),
    );
    const items: [THREE.Object3D, number][] = [
      [this.sky, -990],
      [this.far, -895],
      [this.near, -890],
      [this.light, -880],
      [this.rings, -420],
      [this.dust, -410],
    ];
    for (const [object, order] of items) {
      object.renderOrder = order;
      object.frustumCulled = false;
      this.scene.add(object);
    }
    this.scene.add(this.space.group);
  }

  /** Géométries pour ces réglages, ces nombres et ce format (refaites seulement s'ils changent). */
  build(t: TunnelTuning, counts: TunnelCounts, aspect: number, space: SpaceTuning, end: number) {
    this.space.build(t, counts.asteroids, aspect, space, end, counts.holeSteps);
    const key = JSON.stringify([t.helix, t.twist, t.twistPhase, t.firstRing, t.spacing, t.ringRadius, t.lightAt, t.bandTilt, t.bandWidth, t.bandOffset, counts]);
    if (key === this.key) return;
    this.key = key;
    this.rings.geometry.dispose();
    this.dust.geometry.dispose();
    this.near.geometry.dispose();
    this.far.geometry.dispose();
    this.rings.geometry = createRingGeometry(layoutRings(t));
    this.dust.geometry = createDust(counts.dust, t);
    this.near.geometry = createNearStars(counts.nearStars, t);
    this.far.geometry = createFarStars(counts.stars, t);
    pathPoint(t.lightAt, t, this.light.position);
  }

  /** Avance la caméra et pose les uniforms de l'image. */
  update(f: TunnelFrame, t: TunnelTuning, space: SpaceTuning) {
    const camera = this.camera;
    const dt = Math.min(f.delta, 1 / 30);
    if (!f.still) this.time += dt;
    const w = Math.max(f.width, 1);
    const h = Math.max(f.height, 1);
    camera.aspect = w / h;
    camera.fov = f.fov ?? CAMERA.fov;
    // Point de fuite au centre du trou : la vue est décalée (sous-rectangle d'une vue plus grande)
    const ox = w / 2 - f.vanishX;
    const oy = h / 2 - f.vanishY;
    if (Math.abs(ox) > 0.01 || Math.abs(oy) > 0.01) camera.setViewOffset(w, h, ox, oy, w, h);
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateProjectionMatrix();
    updateTunnelView(camera, f.goal, f.pointerX, f.pointerY, f.delta, f.still, t, f.back, f.pose);
    const v = tunnelView;

    const s = this.shared;
    s.uTime.value = this.time;
    s.uSpace.value = f.rings;
    s.uTint.value = t.formulaTint;
    s.uFormula.value.copy(f.formula);
    s.uExit.value = f.arrival * 0.85;
    s.uRose.value = f.rose;
    s.uLatex.value = f.latex;
    s.uMembrane.value.copy(f.membrane);

    const sky = this.sky.material.uniforms;
    sky.uRot.value.copy(this.scratch.m3.setFromMatrix4(this.scratch.rot.makeRotationFromQuaternion(v.rel)));
    sky.uTanHalf.value = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    sky.uAspect.value = w / h;
    sky.uShift.value.set((2 * ox) / w, (-2 * oy) / h);
    sky.uNormal.value.copy(bandNormal(t, this.scratch.normal));
    sky.uBulge.value.copy(bulgeDirection(t, this.scratch.normal, this.scratch.bulge));
    sky.uSky.value.set(t.sky);
    sky.uBandColor.value.set(t.bandColor);
    sky.uBandWidth.value = t.bandWidth;
    sky.uLanes.value = t.dustLanes;
    sky.uBand.value = t.milkyWay;
    sky.uLatex.value = f.skin;
    // Direction du col (lumière du bout) dans le repère du départ
    if (f.rose > 0 || f.latex > 0) {
      const neck = this.scratch.neck.copy(this.light.position).sub(camera.position);
      if (neck.lengthSq() > 1e-8) sky.uNeckDir.value.copy(neck.normalize().applyQuaternion(this.scratch.inverse.copy(v.start).invert()));
    }

    // Étoiles lointaines à l'infini : autour de la caméra, dans le repère de son départ
    this.far.matrix.compose(camera.position, v.start, this.far.scale);
    this.far.matrixWorldNeedsUpdate = true;
    for (const [points, opacity] of [
      [this.far, 1 - 0.3 * f.latex],
      [this.near, t.starsNear * (1 - 0.15 * f.latex)],
    ] as const) {
      const u = points.material.uniforms;
      u.uTime.value = this.time;
      u.uPixelRatio.value = f.pixelRatio;
      u.uReveal.value = f.stars;
      u.uTwinkle.value = f.still ? 0 : t.twinkle;
      u.uOpacity.value = opacity;
    }

    const r = this.rings.material.uniforms;
    r.uPixelWorld.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / h;
    r.uWidth.value = t.ringWidth;
    r.uPixels.value = t.ringPixels;
    r.uBase.value = t.ringBase;
    r.uArc.value = t.arcIntensity;
    r.uArcLength.value = t.arcLength;
    r.uArcStep.value = t.arcStep;
    r.uArcSpeed.value = f.still ? 0 : t.arcSpeed;
    r.uDepth.value = t.depth;
    r.uGone.value = f.ringsGone;
    this.rings.visible = f.ringsGone < 0.999;

    const d = this.dust.material.uniforms;
    const streak = f.still ? 0 : Math.min(v.speed * t.dustExposure, 3.5);
    d.uMotion.value.copy(v.forward).multiplyScalar(streak);
    d.uResolution.value.set(w, h);
    d.uWidthPx.value = t.dustWidth;
    d.uIntensity.value = t.dustIntensity;

    this.light.visible = f.light;
    const l = this.light.material.uniforms;
    l.uArrival.value = f.arrival;
    // Le col est plus large que la lumière : il s'évase jusqu'à la membrane
    l.uLightRadius.value = t.lightRadius * (w < h ? 0.7 : 1) * (1 + 1.3 * f.latex);
    l.uLightIntensity.value = t.lightIntensity;
    (l.uDeep.value as THREE.Color).copy(f.deep);
    l.uNeckOpen.value = f.neckOpen;
    l.uNeckLip.value = f.neckLip;
    l.uPleats.value = f.pleats;

    // Rosis par le jour qui passe le latex ; retournée, la caméra les voit de plus loin (le chemin de
    // l'aller) ; ils restent visibles jusqu'au bout (2026-12-26, demandé : la galaxie se voit dans le ballon)
    this.space.update(
      { delta: f.delta, still: f.still, reveal: f.stars, arrival: f.arrival, formula: f.formula, rose: f.rose, membrane: f.membrane, reach: 1 + 0.7 * f.look, look: f.look },
      t,
      space,
      w,
      h,
    );
  }

  /**
   * Rendu à vide dans `target` (plages de dessin nulles) : tampons des géométries envoyés, programmes liés,
   * sans le coût des pixels. Fait une fois à l'arrivée : le premier vrai rendu (zoom) ne saute pas.
   */
  warm(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget) {
    const objects: THREE.Mesh[] = [this.sky, this.rings, this.dust, this.light, ...this.space.meshes];
    const points = [this.far, this.near];
    for (const object of [...objects, ...points]) object.geometry.setDrawRange(0, 0);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previous);
    for (const object of [...objects, ...points]) object.geometry.setDrawRange(0, Infinity);
  }

  /**
   * Croiseur du demi-tour (GLB) : chargé une fois `start` (après l'arrivée), puis, une étape par image :
   * compilé pour la cible du tunnel (même clé de programme que le rendu), textures envoyées une à une, chaque
   * pièce rendue à vide seule, une fois la file du GPU vidée (`drained` : premier usage de son programme,
   * géométrie envoyée), puis montré. Rien ne se compile ni ne s'envoie au premier rendu où il paraît.
   */
  prepareShip(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, start: boolean) {
    const space = this.space;
    if (start) space.loadShip(renderer.capabilities.getMaxAnisotropy());
    if (space.shipState === 'loaded' && space.shipModel) {
      space.shipState = 'compiling';
      const previous = renderer.getRenderTarget();
      renderer.setRenderTarget(target);
      renderer
        .compileAsync(space.shipModel, this.camera, this.scene)
        .catch(() => undefined)
        .then(() => {
          if (space.shipState === 'compiling') space.shipState = 'compiled';
        });
      renderer.setRenderTarget(previous);
    } else if (space.shipState === 'compiled') {
      const texture = space.shipTextures.find((item) => !this.sent.has(item));
      if (texture) {
        renderer.initTexture(texture);
        this.sent.add(texture);
      } else {
        const mesh = space.shipMeshes.find((item) => !this.bound.has(item));
        if (mesh && !this.drained(renderer)) return;
        if (mesh) {
          this.bound.add(mesh);
          const previous = renderer.getRenderTarget();
          const clear = renderer.autoClear;
          renderer.autoClear = false;
          mesh.geometry.setDrawRange(0, 0);
          renderer.setRenderTarget(target);
          renderer.render(mesh, this.camera);
          renderer.setRenderTarget(previous);
          mesh.geometry.setDrawRange(0, Infinity);
          renderer.autoClear = clear;
        } else space.showShip();
      }
    }
  }
  private readonly sent = new WeakSet<THREE.Texture>();
  private readonly bound = new WeakSet<THREE.Mesh>();
  private fence: { gl: WebGL2RenderingContext; sync: WebGLSync } | null = null;

  /**
   * File du GPU vidée : barrière posée, puis attendue image après image sans bloquer. Le premier usage d'un
   * programme interroge le GPU de façon synchrone (uniforms, journal) : s'il compile encore autre chose (reste
   * de la page, éclatement), l'image attendait jusqu'à 80 ms sur téléphone CPU / 4.
   */
  private drained(renderer: THREE.WebGLRenderer) {
    const gl = renderer.getContext();
    if (!(gl instanceof WebGL2RenderingContext)) return true;
    if (!this.fence) {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!sync) return true;
      this.fence = { gl, sync };
      gl.flush();
      return false;
    }
    if (gl.getSyncParameter(this.fence.sync, gl.SYNC_STATUS) !== gl.SIGNALED) return false;
    gl.deleteSync(this.fence.sync);
    this.fence = null;
    return true;
  }

  dispose() {
    for (const object of [this.sky, this.far, this.near, this.rings, this.dust, this.light]) {
      object.geometry.dispose();
      object.material.dispose();
    }
    this.space.dispose();
    if (this.fence) this.fence.gl.deleteSync(this.fence.sync);
    this.fence = null;
  }
}
