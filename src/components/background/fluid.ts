import * as THREE from 'three';

// Fluide incompressible 2D sur GPU (« stable fluids » : advection semi-lagrangienne, confinement
// de la vorticité, projection par Jacobi), écrit pour three. La teinture est stockée
// prémultipliée : rgb = couleur × densité, a = densité (couleurs exactes quelle que soit la densité).
// Mode « offset » : la teinture porte un décalage de coordonnées (rg, en UV) advecté par le
// courant ; lire une image à uv + décalage la fait tourbillonner (fond remué par le curseur).

const BASE_VS = /* glsl */ `
uniform vec2 uTexel;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  vL = vUv - vec2(uTexel.x, 0.0);
  vR = vUv + vec2(uTexel.x, 0.0);
  vT = vUv + vec2(0.0, uTexel.y);
  vB = vUv - vec2(0.0, uTexel.y);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const ZERO_FS = /* glsl */ `
void main() {
  gl_FragColor = vec4(0.0);
}`;

const SPLAT_FS = /* glsl */ `
uniform sampler2D uTarget;
uniform float uAspect;
uniform vec2 uPoint;
uniform vec4 uValue;
uniform float uRadius;
varying vec2 vUv;
void main() {
  vec2 p = vUv - uPoint;
  p.x *= uAspect;
  float g = exp(-dot(p, p) / uRadius);
  gl_FragColor = texture2D(uTarget, vUv) + uValue * g;
}`;

const CURL_FS = /* glsl */ `
uniform sampler2D uVelocity;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
void main() {
  float L = texture2D(uVelocity, vL).y;
  float R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x;
  float B = texture2D(uVelocity, vB).x;
  gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}`;

const VORTICITY_FS = /* glsl */ `
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform float uCurlStrength;
uniform float uDt;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
void main() {
  float L = texture2D(uCurl, vL).x;
  float R = texture2D(uCurl, vR).x;
  float T = texture2D(uCurl, vT).x;
  float B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= uCurlStrength * C;
  force.y *= -1.0;
  vec2 velocity = texture2D(uVelocity, vUv).xy + force * uDt;
  velocity = clamp(velocity, vec2(-1000.0), vec2(1000.0));
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`;

const DIVERGENCE_FS = /* glsl */ `
uniform sampler2D uVelocity;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
void main() {
  float L = texture2D(uVelocity, vL).x;
  float R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y;
  float B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  // Bords : parois reflechissantes
  if (vL.x < 0.0) { L = -C.x; }
  if (vR.x > 1.0) { R = -C.x; }
  if (vT.y > 1.0) { T = -C.y; }
  if (vB.y < 0.0) { B = -C.y; }
  gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
}`;

const SCALE_FS = /* glsl */ `
uniform sampler2D uSource;
uniform float uScale;
varying vec2 vUv;
void main() {
  gl_FragColor = uScale * texture2D(uSource, vUv);
}`;

const PRESSURE_FS = /* glsl */ `
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
void main() {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  float divergence = texture2D(uDivergence, vUv).x;
  gl_FragColor = vec4((L + R + B + T - divergence) * 0.25, 0.0, 0.0, 1.0);
}`;

const GRADIENT_FS = /* glsl */ `
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
varying vec2 vUv;
varying vec2 vL;
varying vec2 vR;
varying vec2 vT;
varying vec2 vB;
void main() {
  float L = texture2D(uPressure, vL).x;
  float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x;
  float B = texture2D(uPressure, vB).x;
  vec2 velocity = texture2D(uVelocity, vUv).xy - vec2(R - L, T - B);
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`;

const ADVECTION_FS = /* glsl */ `
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uSimTexel;
uniform float uDt;
uniform float uDissipation;
varying vec2 vUv;
void main() {
  vec2 coord = vUv - uDt * texture2D(uVelocity, vUv).xy * uSimTexel;
  gl_FragColor = texture2D(uSource, coord) / (1.0 + uDissipation * uDt);
}`;

// Decalage advecte : D(x) = D(x - v dt) - v dt, puis retour au repos (dissipation)
const ADVECT_OFFSET_FS = /* glsl */ `
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uSimTexel;
uniform float uDt;
uniform float uDissipation;
varying vec2 vUv;
void main() {
  vec2 shift = uDt * texture2D(uVelocity, vUv).xy * uSimTexel;
  vec4 d = texture2D(uSource, vUv - shift);
  d.xy -= shift;
  gl_FragColor = d / (1.0 + uDissipation * uDt);
}`;

interface DoubleTarget {
  read: THREE.WebGLRenderTarget;
  write: THREE.WebGLRenderTarget;
  swap: () => void;
}

function createTarget(width: number, height: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(width, height, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    generateMipmaps: false,
  });
}

function createDouble(width: number, height: number): DoubleTarget {
  const target: DoubleTarget = {
    read: createTarget(width, height),
    write: createTarget(width, height),
    swap() {
      const read = target.read;
      target.read = target.write;
      target.write = read;
    },
  };
  return target;
}

/** Dimensions d'une grille : le petit côté vaut `resolution`, le grand suit le format de l'écran. */
function gridSize(resolution: number, aspect: number, max: number): [number, number] {
  const long = Math.min(Math.round(resolution * Math.max(aspect, 1 / aspect)), max);
  return aspect >= 1 ? [long, resolution] : [resolution, long];
}

export interface FluidStepParams {
  dt: number;
  curl: number;
  iterations: number;
  velocityDissipation: number;
  dyeDissipation: number;
  /** Teinture (défaut) ou décalage de coordonnées advecté. */
  dyeMode?: 'dye' | 'offset';
}

function pass(fragmentShader: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: BASE_VS,
    fragmentShader,
    uniforms: { uTexel: { value: new THREE.Vector2() }, ...uniforms },
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
}

export class FluidSolver {
  velocity: DoubleTarget;
  dye: DoubleTarget;
  pressure: DoubleTarget;
  divergence: THREE.WebGLRenderTarget;
  curl: THREE.WebGLRenderTarget;
  readonly simTexel = new THREE.Vector2();
  readonly dyeTexel = new THREE.Vector2();
  aspect = 1;

  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: THREE.Mesh;
  private readonly materials = {
    zero: pass(ZERO_FS, {}),
    splat: pass(SPLAT_FS, {
      uTarget: { value: null },
      uAspect: { value: 1 },
      uPoint: { value: new THREE.Vector2() },
      uValue: { value: new THREE.Vector4() },
      uRadius: { value: 0.004 },
    }),
    curl: pass(CURL_FS, { uVelocity: { value: null } }),
    vorticity: pass(VORTICITY_FS, {
      uVelocity: { value: null },
      uCurl: { value: null },
      uCurlStrength: { value: 30 },
      uDt: { value: 0 },
    }),
    divergence: pass(DIVERGENCE_FS, { uVelocity: { value: null } }),
    scale: pass(SCALE_FS, { uSource: { value: null }, uScale: { value: 0.8 } }),
    pressure: pass(PRESSURE_FS, { uPressure: { value: null }, uDivergence: { value: null } }),
    gradient: pass(GRADIENT_FS, { uPressure: { value: null }, uVelocity: { value: null } }),
    advection: pass(ADVECTION_FS, {
      uVelocity: { value: null },
      uSource: { value: null },
      uSimTexel: { value: new THREE.Vector2() },
      uDt: { value: 0 },
      uDissipation: { value: 0 },
    }),
    advectOffset: pass(ADVECT_OFFSET_FS, {
      uVelocity: { value: null },
      uSource: { value: null },
      uSimTexel: { value: new THREE.Vector2() },
      uDt: { value: 0 },
      uDissipation: { value: 0 },
    }),
  };

  constructor() {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.materials.splat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.velocity = createDouble(4, 4);
    this.dye = createDouble(4, 4);
    this.pressure = createDouble(4, 4);
    this.divergence = createTarget(4, 4);
    this.curl = createTarget(4, 4);
  }

  /** Redimensionne les grilles (le contenu est perdu : appelé hors explosion ou suivi d'un clear). */
  resize(aspect: number, simResolution: number, dyeResolution: number) {
    this.aspect = aspect;
    const [sw, sh] = gridSize(simResolution, aspect, 512);
    const [dw, dh] = gridSize(dyeResolution, aspect, 2048);
    for (const target of [this.velocity.read, this.velocity.write, this.pressure.read, this.pressure.write]) {
      target.setSize(sw, sh);
    }
    this.divergence.setSize(sw, sh);
    this.curl.setSize(sw, sh);
    this.dye.read.setSize(dw, dh);
    this.dye.write.setSize(dw, dh);
    this.simTexel.set(1 / sw, 1 / sh);
    this.dyeTexel.set(1 / dw, 1 / dh);
  }

  private blit(gl: THREE.WebGLRenderer, material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget) {
    (material.uniforms.uTexel.value as THREE.Vector2).set(1 / target.width, 1 / target.height);
    this.quad.material = material;
    gl.setRenderTarget(target);
    gl.render(this.scene, this.camera);
  }

  /** Exécute des passes sans effacement automatique ; restaure l'état du renderer. */
  private run(gl: THREE.WebGLRenderer, body: () => void) {
    const previous = gl.getRenderTarget();
    const autoClear = gl.autoClear;
    gl.autoClear = false;
    body();
    gl.autoClear = autoClear;
    gl.setRenderTarget(previous);
  }

  /**
   * Compile d'avance les programmes des passes (évite un à-coup au déclenchement). Sur une de ses
   * cibles, linéaire comme au vrai rendu : compilés pour l'écran (sortie sRGB), les programmes étaient
   * refaits au premier pas (77 ms au premier mouvement du pointeur).
   */
  precompile(gl: THREE.WebGLRenderer) {
    const previous = gl.getRenderTarget();
    gl.setRenderTarget(this.velocity.read);
    for (const material of Object.values(this.materials)) {
      this.quad.material = material;
      gl.compile(this.scene, this.camera);
    }
    gl.setRenderTarget(previous);
  }

  /** Remet vitesse, pression et teinture à zéro (sans dépendre de la couleur de fond du renderer). */
  clear(gl: THREE.WebGLRenderer) {
    this.run(gl, () => {
      for (const double of [this.velocity, this.pressure, this.dye]) {
        this.blit(gl, this.materials.zero, double.read);
        this.blit(gl, this.materials.zero, double.write);
      }
      this.blit(gl, this.materials.zero, this.divergence);
      this.blit(gl, this.materials.zero, this.curl);
    });
  }

  /**
   * Tache de couleur poussée par une impulsion. Point en UV d'écran, impulsion en texels de
   * grille par seconde, couleur linéaire (HDR permis), rayon en part de l'écran.
   */
  splat(
    gl: THREE.WebGLRenderer,
    point: THREE.Vector2,
    force: THREE.Vector2,
    color: THREE.Color,
    amount: number,
    radius: number,
  ) {
    const m = this.materials.splat;
    const u = m.uniforms;
    u.uAspect.value = this.aspect;
    (u.uPoint.value as THREE.Vector2).copy(point);
    u.uRadius.value = (radius / 100) * Math.max(this.aspect, 1);
    this.run(gl, () => {
      if (force.lengthSq() > 0) {
        u.uTarget.value = this.velocity.read.texture;
        (u.uValue.value as THREE.Vector4).set(force.x, force.y, 0, 0);
        this.blit(gl, m, this.velocity.write);
        this.velocity.swap();
      }
      if (amount === 0) return;
      u.uTarget.value = this.dye.read.texture;
      (u.uValue.value as THREE.Vector4).set(color.r * amount, color.g * amount, color.b * amount, amount);
      this.blit(gl, m, this.dye.write);
      this.dye.swap();
    });
  }

  step(gl: THREE.WebGLRenderer, params: FluidStepParams) {
    const m = this.materials;
    this.run(gl, () => {
      m.curl.uniforms.uVelocity.value = this.velocity.read.texture;
      this.blit(gl, m.curl, this.curl);

      m.vorticity.uniforms.uVelocity.value = this.velocity.read.texture;
      m.vorticity.uniforms.uCurl.value = this.curl.texture;
      m.vorticity.uniforms.uCurlStrength.value = params.curl;
      m.vorticity.uniforms.uDt.value = params.dt;
      this.blit(gl, m.vorticity, this.velocity.write);
      this.velocity.swap();

      m.divergence.uniforms.uVelocity.value = this.velocity.read.texture;
      this.blit(gl, m.divergence, this.divergence);

      // Pression du pas précédent atténuée : convergence plus rapide de Jacobi
      m.scale.uniforms.uSource.value = this.pressure.read.texture;
      m.scale.uniforms.uScale.value = 0.8;
      this.blit(gl, m.scale, this.pressure.write);
      this.pressure.swap();

      m.pressure.uniforms.uDivergence.value = this.divergence.texture;
      for (let i = 0; i < params.iterations; i++) {
        m.pressure.uniforms.uPressure.value = this.pressure.read.texture;
        this.blit(gl, m.pressure, this.pressure.write);
        this.pressure.swap();
      }

      m.gradient.uniforms.uPressure.value = this.pressure.read.texture;
      m.gradient.uniforms.uVelocity.value = this.velocity.read.texture;
      this.blit(gl, m.gradient, this.velocity.write);
      this.velocity.swap();

      const a = m.advection.uniforms;
      (a.uSimTexel.value as THREE.Vector2).copy(this.simTexel);
      a.uDt.value = params.dt;
      a.uVelocity.value = this.velocity.read.texture;
      a.uSource.value = this.velocity.read.texture;
      a.uDissipation.value = params.velocityDissipation;
      this.blit(gl, m.advection, this.velocity.write);
      this.velocity.swap();

      const dye = params.dyeMode === 'offset' ? m.advectOffset : m.advection;
      const d = dye.uniforms;
      (d.uSimTexel.value as THREE.Vector2).copy(this.simTexel);
      d.uDt.value = params.dt;
      d.uVelocity.value = this.velocity.read.texture;
      d.uSource.value = this.dye.read.texture;
      d.uDissipation.value = params.dyeDissipation;
      this.blit(gl, dye, this.dye.write);
      this.dye.swap();
    });
  }

  dispose() {
    for (const double of [this.velocity, this.dye, this.pressure]) {
      double.read.dispose();
      double.write.dispose();
    }
    this.divergence.dispose();
    this.curl.dispose();
    Object.values(this.materials).forEach((material) => material.dispose());
    this.quad.geometry.dispose();
  }
}
