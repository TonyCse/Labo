import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { NOISE_GLSL } from '@/components/background/shaders/noise';
import { useTuning } from '@/store/useTuning';
import { FLASK } from './flask.constants';
import { flaskRuntime } from './flaskRuntime';

// Filet qui coule par la lèvre (fiole penchée, cf. `pour` écrit par Flask) : particules émises au bord le plus
// bas de la lèvre, en chute libre ; le filet est un tube qui passe par elles, de section débit / vitesse (il
// s'amincit en accélérant), puis se rompt en gouttes. Au sol : éclaboussures et flaque (film teinté, bord
// irrégulier, ménisque, reflets du studio en incidence rasante), qui sèche peu après. Lumière du liquide de la
// fiole : absorption (fond × transmittance, épaisseur traversée selon l'incidence) puis lumière ajoutée
// (reflets du studio, éclats, diffusion, lueur en sombre). Repère monde.

const EMIT_RATE = 110;
const MAX_PARTICLES = 160;
const SIDES = 14;
/** Anneaux : toutes les particules, plus le point vivant à la lèvre de chaque filet. */
const RINGS = MAX_PARTICLES + 16;
const MAX_DROPS = 64;
const MAX_RADIUS = 0.07;
/** Sol de la fiole au repos (monde), sans l'écart réglable. */
const REST_BOTTOM_Y = FLASK.bottomY - (FLASK.topY + FLASK.bottomY) / 2;

const VERTEX = /* glsl */ `
attribute float aThick;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vThick;
void main() {
  vWorld = position;
  vNormal = normal;
  vThick = aThick;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;

const COMMON = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uLight;
uniform float uDensity;
uniform float uRefThickness;
uniform samplerCube uEnv;
uniform float uEnvIntensity;
uniform float uSpecular;
uniform float uScatter;
uniform float uTheme;
uniform float uGlow;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vThick;

// Epaisseur traversee (corde d'un cylindre ou d'une sphere selon l'incidence) et transmittance
vec3 streamTransmittance(float ndv) {
  vec3 c = clamp(uColor, vec3(0.004), vec3(0.999));
  vec3 sigma = -log(c) / uRefThickness * uDensity;
  return exp(-sigma * 2.0 * vThick * ndv);
}

// Fresnel borne : au bord du filet, la reflexion rasante ne doit pas faire un cerne noir
float streamFresnel(float ndv) {
  return 0.02 + 0.6 * pow(1.0 - ndv, 5.0);
}
`;

const ABSORB_FRAGMENT = /* glsl */ `
${COMMON}
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  // Face avant seulement (la corde traversee compte deja toute l'epaisseur), quel que soit le sens des triangles
  float facing = dot(normalize(vNormal), V);
  if (facing < 0.0) discard;
  float ndv = clamp(facing, 0.0, 1.0);
  gl_FragColor = vec4(streamTransmittance(ndv) * (1.0 - streamFresnel(ndv)), 1.0);
}`;

const LIGHT_FRAGMENT = /* glsl */ `
${COMMON}
const vec3 STREAM_LIGHT_DIR = vec3(-0.3713907, 0.8253127, 0.4126563);
const vec3 STREAM_BACK_LIGHT = vec3(0.1961, 0.3922, -0.8987);
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 n = normalize(vNormal);
  if (dot(n, V) < 0.0) discard;
  float ndv = clamp(dot(n, V), 0.0, 1.0);
  vec3 T = streamTransmittance(ndv);
  float absorbed = 1.0 - (T.r + T.g + T.b) / 3.0;
  float fres = streamFresnel(ndv);
  // Reflet du studio (fond clair, haut plus lumineux) : le filet se lit en lignes claires
  vec3 R = reflect(-V, n);
  vec3 env = textureCube(uEnv, R).rgb;
  float sky = smoothstep(0.0, 0.5, R.y);
  vec3 backdrop = mix(vec3(0.62, 0.61, 0.6), vec3(1.0, 0.99, 0.97), sky);
  env = max(env, backdrop * (1.0 - uTheme * 0.85));
  vec3 col = env * fres * uEnvIntensity * (1.0 - uTheme * 0.7);
  // Eclats nets : lumiere principale et contre-jour
  float glint = pow(max(dot(reflect(-STREAM_LIGHT_DIR, n), V), 0.0), 160.0);
  glint += pow(max(dot(reflect(-STREAM_BACK_LIGHT, n), V), 0.0), 160.0) * 1.4;
  col += (uLight * 0.3 + 0.7) * glint * uSpecular * 0.8 * (1.0 - uTheme * 0.5);
  // Lumiere portee par le filet : diffusion, et coeur clair (le filet concentre la lumiere comme une lentille)
  col += uLight * (uScatter * absorbed + 0.22 * pow(ndv, 8.0));
  // Sombre : liquide lumineux
  col += uColor * uTheme * uGlow * (0.4 + 0.6 * absorbed);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** Marge du disque de la flaque autour de son rayon nominal (bord bruité). */
const PUDDLE_PAD = 1.3;

const PUDDLE_VERTEX = /* glsl */ `
varying vec2 vLocal;
varying vec3 vWorld;
void main() {
  vLocal = position.xy;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const PUDDLE_COMMON = /* glsl */ `
uniform vec3 uPuddleColor;
uniform float uAmount;
uniform vec2 uSeed;
uniform float uTime;
uniform samplerCube uEnv;
uniform float uTheme;
uniform float uTint;
uniform float uReflect;
uniform float uGlow;
varying vec2 vLocal;
varying vec3 vWorld;
${NOISE_GLSL}

// Masque de la flaque (rayon nominal 1) et distance relative au bord (1 sur le bord)
float puddleMask(out float edge) {
  vec2 q = vLocal * ${PUDDLE_PAD.toFixed(2)};
  float l = length(q);
  vec2 dir = q / max(l, 1e-4);
  float wob = 1.0 + 0.13 * snoise(dir * 1.2 + uSeed) + 0.06 * snoise(dir * 2.9 - uSeed * 1.7);
  edge = l / wob;
  float aa = fwidth(edge) * 1.2 + 0.004;
  return (1.0 - smoothstep(1.0 - aa, 1.0, edge)) * uAmount;
}

// Film presque plat, a peine ride : les reflets ondulent
vec3 puddleNormal() {
  vec2 p = vWorld.xz * 3.5 + vec2(uTime * 0.2, -uTime * 0.15);
  const float e = 0.05;
  float hx = snoise(p + vec2(e, 0.0)) - snoise(p - vec2(e, 0.0));
  float hz = snoise(p + vec2(0.0, e)) - snoise(p - vec2(0.0, e));
  return normalize(vec3(-hx * 0.15, 1.0, -hz * 0.15));
}

float puddleFresnel(vec3 n, vec3 V) {
  return 0.02 + 0.98 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 5.0);
}
`;

const PUDDLE_ABSORB_FRAGMENT = /* glsl */ `
${PUDDLE_COMMON}
void main() {
  float edge;
  float m = puddleMask(edge);
  if (m <= 0.0) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  float fres = puddleFresnel(puddleNormal(), V);
  // Le papier vu a travers le film (aller et retour), plus epais au bord (menisque)
  vec3 c = clamp(uPuddleColor, vec3(0.004), vec3(0.999));
  vec3 T = pow(c, vec3(uTint * (0.7 + 0.5 * smoothstep(0.8, 1.0, edge))));
  gl_FragColor = vec4(mix(vec3(1.0), T * (1.0 - fres), m), 1.0);
}`;

const PUDDLE_LIGHT_FRAGMENT = /* glsl */ `
${PUDDLE_COMMON}
void main() {
  float edge;
  float m = puddleMask(edge);
  if (m <= 0.0) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  vec3 n = puddleNormal();
  float fres = puddleFresnel(n, V);
  // Reflet du studio (fond clair) en incidence rasante
  vec3 env = textureCube(uEnv, reflect(-V, n)).rgb;
  env = max(env, vec3(0.84, 0.83, 0.82) * (1.0 - uTheme));
  vec3 col = env * fres * uReflect * (1.0 - uTheme * 0.6);
  // Menisque : filet clair juste a l'interieur du bord
  float rim = 1.0 - smoothstep(0.0, 0.05, abs(edge - 0.955));
  col += mix(uPuddleColor, vec3(1.0), 0.6) * rim * 0.3;
  // Sombre : le film luit faiblement, son bord davantage
  col += uPuddleColor * uTheme * uGlow * (0.05 + 0.35 * rim);
  gl_FragColor = vec4(col * m, 1.0);
  #include <colorspace_fragment>
}`;

function createPuddleUniforms() {
  return {
    uPuddleColor: { value: new THREE.Color() },
    uAmount: { value: 0 },
    uSeed: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uEnv: { value: null as THREE.Texture | null },
    uTheme: { value: 0 },
    uTint: { value: 0.35 },
    uReflect: { value: 1 },
    uGlow: { value: 1.7 },
  };
}

/** Gabarit d'une goutte (sphère indexée), recopié et étiré pour chaque goutte. */
function dropTemplate() {
  const sphere = new THREE.SphereGeometry(1, 14, 10);
  const position = Float32Array.from(sphere.getAttribute('position').array);
  const index = Uint32Array.from(sphere.index!.array);
  sphere.dispose();
  return { position, index, count: position.length / 3 };
}

const TEMPLATE = dropTemplate();

function createStreamGeometry() {
  const vertices = RINGS * SIDES + MAX_DROPS * TEMPLATE.count;
  const indices = RINGS * SIDES * 6 + MAX_DROPS * TEMPLATE.index.length;
  const geometry = new THREE.BufferGeometry();
  const attribute = (size: number) => new THREE.BufferAttribute(new Float32Array(vertices * size), size).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', attribute(3));
  geometry.setAttribute('normal', attribute(3));
  geometry.setAttribute('aThick', attribute(1));
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setDrawRange(0, 0);
  return geometry;
}

function createStreamUniforms() {
  return {
    uColor: { value: new THREE.Color() },
    uLight: { value: new THREE.Color() },
    uDensity: { value: 1 },
    uRefThickness: { value: 0.6 },
    uEnv: { value: null as THREE.Texture | null },
    uEnvIntensity: { value: 1 },
    uSpecular: { value: 1 },
    uScatter: { value: 0.3 },
    uTheme: { value: 0 },
    uGlow: { value: 1.7 },
  };
}

/** Particules du filet (ordre d'émission, tampon circulaire) et gouttes (rupture, éclaboussures). */
function createState() {
  return {
    position: new Float32Array(MAX_PARTICLES * 3),
    velocity: new Float32Array(MAX_PARTICLES * 3),
    /** Flux (section × vitesse) à l'émission : la section vaut flux / vitesse. */
    flux: new Float32Array(MAX_PARTICLES),
    age: new Float32Array(MAX_PARTICLES),
    life: new Float32Array(MAX_PARTICLES),
    chain: new Int32Array(MAX_PARTICLES),
    alive: new Uint8Array(MAX_PARTICLES),
    next: 0,
    dropPosition: new Float32Array(MAX_DROPS * 3),
    dropVelocity: new Float32Array(MAX_DROPS * 3),
    dropRadius: new Float32Array(MAX_DROPS),
    /** 1 : goutte du filet (elle éclabousse au sol), 2 : gouttelette d'éclaboussure. */
    dropKind: new Uint8Array(MAX_DROPS),
    dropNext: 0,
    chainId: 0,
    emitting: false,
    /** Débit lissé (le ballottement le fait varier d'une image à l'autre), ruptures comptées. */
    smoothFlux: 0,
    breaks: 0,
    /** Date de rupture de la dernière particule émise : jamais une plus récente avant elle. */
    lastBreak: 0,
    accumulator: 0,
    prevOrigin: new THREE.Vector3(),
    lastImpact: -1e3,
    /** Graine du bord de la flaque (une forme nouvelle à chaque flaque). */
    seedX: 0,
    seedZ: 0,
    time: 0,
    run: new Int32Array(MAX_PARTICLES),
  };
}

type StreamState = ReturnType<typeof createState>;

const tangent = new THREE.Vector3();
const normal = new THREE.Vector3();
const binormal = new THREE.Vector3();
const point = new THREE.Vector3();
const axis = new THREE.Vector3();
const live = new THREE.Vector3();
const liveVelocity = new THREE.Vector3();

/** Tracé d'un filet : positions et rayons lissés le long du tube (la tension de surface efface les à-coups). */
const trace = new Float32Array((MAX_PARTICLES + 1) * 4);
const traceTemp = new Float32Array((MAX_PARTICLES + 1) * 4);

function smoothTrace(total: number, passes: number) {
  for (let pass = 0; pass < passes; pass++) {
    traceTemp.set(trace.subarray(0, total * 4));
    // Les deux bouts restent en place (la lèvre, la tête du filet)
    for (let j = 1; j < total - 1; j++) {
      for (let c = 0; c < 4; c++) {
        trace[j * 4 + c] = 0.25 * traceTemp[(j - 1) * 4 + c] + 0.5 * traceTemp[j * 4 + c] + 0.25 * traceTemp[(j + 1) * 4 + c];
      }
    }
  }
}

function particleRadius(flux: number, vx: number, vy: number, vz: number) {
  return Math.min(Math.sqrt(flux / (Math.PI * Math.max(Math.hypot(vx, vy, vz), 0.1))), MAX_RADIUS);
}

function spawnDrop(s: StreamState, x: number, y: number, z: number, vx: number, vy: number, vz: number, radius: number, kind: number) {
  const i = s.dropNext;
  s.dropNext = (i + 1) % MAX_DROPS;
  s.dropPosition.set([x, y, z], i * 3);
  s.dropVelocity.set([vx, vy, vz], i * 3);
  s.dropRadius[i] = radius;
  s.dropKind[i] = kind;
}

/** Liquide arrivé au sol : la flaque grossit vers le point d'impact et prend la couleur du liquide. */
function addPuddle(s: StreamState, x: number, z: number, volume: number) {
  const puddle = flaskRuntime.puddle;
  if (puddle.volume <= 0) {
    s.seedX = Math.random() * 40;
    s.seedZ = Math.random() * 40;
  }
  const weight = volume / (puddle.volume + volume);
  puddle.x += (x - puddle.x) * weight;
  puddle.z += (z - puddle.z) * weight;
  puddle.color.lerp(flaskRuntime.color, weight);
  puddle.volume += volume;
  s.lastImpact = s.time;
}

/** Éclaboussure : quelques gouttelettes repartent du point d'impact. */
function splash(s: StreamState, x: number, y: number, z: number, vx: number, vz: number, radius: number, energy: number, amount: number) {
  const count = Math.floor(Math.random() * 2.2 * amount + Math.random());
  for (let k = 0; k < count; k++) {
    const turn = Math.random() * Math.PI * 2;
    const out = (0.25 + Math.random() * 0.6) * energy;
    const up = (0.35 + Math.random() * 0.8) * energy;
    const size = Math.max(radius * (0.3 + Math.random() * 0.4), 0.0035);
    spawnDrop(s, x, y + size, z, Math.cos(turn) * out + vx * 0.25, up, Math.sin(turn) * out + vz * 0.25, size, 2);
  }
}

export function PourStream() {
  const geometry = useMemo(() => createStreamGeometry(), []);
  const uniforms = useMemo(() => createStreamUniforms(), []);
  const [absorb, light] = useMemo(() => {
    const common = { vertexShader: VERTEX, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide };
    return [
      new THREE.ShaderMaterial({
        ...common,
        fragmentShader: ABSORB_FRAGMENT,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.ZeroFactor,
        blendDst: THREE.SrcColorFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      }),
      new THREE.ShaderMaterial({ ...common, fragmentShader: LIGHT_FRAGMENT, blending: THREE.AdditiveBlending }),
    ];
  }, [uniforms]);
  const puddleUniforms = useMemo(() => createPuddleUniforms(), []);
  const puddleGeometry = useMemo(() => new THREE.PlaneGeometry(2, 2), []);
  const [puddleAbsorb, puddleLight] = useMemo(() => {
    const common = { vertexShader: PUDDLE_VERTEX, uniforms: puddleUniforms, transparent: true, depthWrite: false };
    return [
      new THREE.ShaderMaterial({
        ...common,
        fragmentShader: PUDDLE_ABSORB_FRAGMENT,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.ZeroFactor,
        blendDst: THREE.SrcColorFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      }),
      new THREE.ShaderMaterial({ ...common, fragmentShader: PUDDLE_LIGHT_FRAGMENT, blending: THREE.AdditiveBlending }),
    ];
  }, [puddleUniforms]);
  useEffect(
    () => () => {
      geometry.dispose();
      absorb.dispose();
      light.dispose();
      puddleGeometry.dispose();
      puddleAbsorb.dispose();
      puddleLight.dispose();
    },
    [geometry, absorb, light, puddleGeometry, puddleAbsorb, puddleLight],
  );

  const group = useRef<THREE.Group>(null);
  const puddleMesh = useRef<THREE.Group>(null);
  const state = useMemo(() => createState(), []);

  useFrame((frame, delta) => {
    const root = group.current;
    if (!root) return;
    const dt = Math.min(delta, 1 / 30);
    const s = state;
    s.time += dt;
    const tuning = useTuning.getState();
    const t = tuning.pour;
    const g = t.gravity;
    const floor = REST_BOTTOM_Y - tuning.caustic.gap;
    const pour = flaskRuntime.pour;
    const puddle = flaskRuntime.puddle;
    // Hors du labo (fiole brisée, espace) : plus de filet, la flaque sèche vite
    const away = flaskRuntime.broken || flaskRuntime.space > 0.3;
    if (away) {
      s.alive.fill(0);
      s.dropRadius.fill(0);
    }

    // Particules du filet : chute libre, rupture en gouttes, impact au sol
    const p = s.position;
    const v = s.velocity;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!s.alive[i]) continue;
      const k = i * 3;
      v[k + 1] -= g * dt;
      p[k] += v[k] * dt;
      p[k + 1] += v[k + 1] * dt;
      p[k + 2] += v[k + 2] * dt;
      s.age[i] += dt;
      const radius = particleRadius(s.flux[i], v[k], v[k + 1], v[k + 2]);
      if (p[k + 1] - radius < floor) {
        s.alive[i] = 0;
        addPuddle(s, p[k], p[k + 2], s.flux[i] / (EMIT_RATE * t.width * t.width));
        const energy = Math.min(Math.abs(v[k + 1]) / 3, 1);
        if (Math.random() < 0.45) splash(s, p[k], floor, p[k + 2], v[k], v[k + 2], radius, energy, t.splash);
      } else if (s.age[i] > s.life[i]) {
        // Rupture (Plateau-Rayleigh) par le bas du filet : une goutte d'environ deux fois le rayon, une sur trois
        s.alive[i] = 0;
        if (s.breaks++ % 3 === 0) spawnDrop(s, p[k], p[k + 1], p[k + 2], v[k], v[k + 1], v[k + 2], Math.min(radius * 1.7, 0.04), 1);
      }
    }

    // Gouttes : chute libre ; au sol, la flaque, et une goutte du filet éclabousse
    const dp = s.dropPosition;
    const dv = s.dropVelocity;
    for (let i = 0; i < MAX_DROPS; i++) {
      const radius = s.dropRadius[i];
      if (radius <= 0) continue;
      const k = i * 3;
      dv[k + 1] -= g * dt;
      dp[k] += dv[k] * dt;
      dp[k + 1] += dv[k + 1] * dt;
      dp[k + 2] += dv[k + 2] * dt;
      if (dp[k + 1] - radius < floor) {
        s.dropRadius[i] = 0;
        addPuddle(s, dp[k], dp[k + 2], (4 / 3) * Math.PI * radius * radius * radius);
        if (s.dropKind[i] === 1) {
          splash(s, dp[k], floor, dp[k + 2], dv[k], dv[k + 2], radius * 0.6, Math.min(Math.abs(dv[k + 1]) / 3, 1), t.splash * 1.4);
        }
      }
    }

    // Émission au bord de la lèvre, répartie dans l'image (la lèvre bouge entre deux images)
    const emitting = !away && pour.rate > 1e-5;
    if (emitting) {
      if (!s.emitting) {
        s.chainId++;
        s.accumulator = 0.999;
        s.prevOrigin.copy(pour.origin);
        s.lastBreak = 0;
      }
      s.accumulator += dt * EMIT_RATE;
      const count = Math.min(Math.floor(s.accumulator), 8);
      s.accumulator -= Math.floor(s.accumulator);
      const target = pour.area * pour.speed * t.width * t.width;
      s.smoothFlux = s.emitting ? THREE.MathUtils.damp(s.smoothFlux, target, 8, dt) : target;
      const flux = s.smoothFlux;
      for (let e = 0; e < count; e++) {
        const f = (e + 1) / count;
        const lag = (1 - f) * dt;
        const i = s.next;
        s.next = (i + 1) % MAX_PARTICLES;
        point.lerpVectors(s.prevOrigin, pour.origin, f);
        const vx = pour.direction.x * pour.speed + pour.velocity.x * 0.7;
        let vy = pour.direction.y * pour.speed + pour.velocity.y * 0.7;
        const vz = pour.direction.z * pour.speed + pour.velocity.z * 0.7;
        vy -= g * lag;
        const k = i * 3;
        p[k] = point.x + vx * lag;
        p[k + 1] = point.y + vy * lag;
        p[k + 2] = point.z + vz * lag;
        v[k] = vx;
        v[k + 1] = vy;
        v[k + 2] = vz;
        s.flux[i] = flux;
        s.age[i] = lag;
        // Un filet épais tient plus longtemps avant de se rompre ; il se rompt toujours par le bas, jamais au
        // milieu : une particule ne se rompt pas avant celle émise juste avant elle
        const thickness = Math.sqrt(Math.max(particleRadius(flux, 0, pour.speed, 0), 0.002) / 0.012);
        const born = s.time - lag;
        const wander = 0.9 + 0.2 * Math.sin(born * 7.3) * Math.sin(born * 3.1 + 1.3);
        const breakAt = Math.max(born + t.breakup * wander * THREE.MathUtils.clamp(thickness, 0.6, 1.6), s.lastBreak + 1e-4);
        s.lastBreak = breakAt;
        s.life[i] = breakAt - born;
        s.chain[i] = s.chainId;
        s.alive[i] = 1;
      }
    }
    s.emitting = emitting;
    s.prevOrigin.copy(pour.origin);

    // Flaque : elle sèche quelques secondes après le dernier impact
    if (s.time - s.lastImpact > t.puddleDelay || away) {
      puddle.volume *= Math.exp(-dt / Math.max(away ? 0.4 : t.puddleLife, 0.05));
      if (puddle.volume < 1e-6) puddle.volume = 0;
    }

    // Géométrie : tubes des filets (anneaux suivant l'ordre d'émission), puis gouttes
    const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
    const normals = geometry.getAttribute('normal') as THREE.BufferAttribute;
    const thick = geometry.getAttribute('aThick') as THREE.BufferAttribute;
    const index = geometry.index!;
    const pos = positions.array as Float32Array;
    const nor = normals.array as Float32Array;
    const thi = thick.array as Float32Array;
    const idx = index.array as Uint32Array;
    let vertexCount = 0;
    let indexCount = 0;

    const ring = (center: THREE.Vector3, radius: number) => {
      const base = vertexCount;
      for (let j = 0; j < SIDES; j++) {
        const angle = (j / SIDES) * Math.PI * 2;
        const c = Math.cos(angle);
        const sn = Math.sin(angle);
        const nx = normal.x * c + binormal.x * sn;
        const ny = normal.y * c + binormal.y * sn;
        const nz = normal.z * c + binormal.z * sn;
        const o = (base + j) * 3;
        pos[o] = center.x + nx * radius;
        pos[o + 1] = center.y + ny * radius;
        pos[o + 2] = center.z + nz * radius;
        nor[o] = nx;
        nor[o + 1] = ny;
        nor[o + 2] = nz;
        thi[base + j] = radius;
      }
      vertexCount += SIDES;
      return base;
    };

    // Un filet : particules consécutives d'une même émission ; le dernier anneau suit la lèvre tant qu'il coule
    const run = s.run;
    const flushRun = (length: number, attached: boolean) => {
      const total = length + (attached ? 1 : 0);
      if (total < 2 || vertexCount + total * SIDES > RINGS * SIDES) return;
      // Tracé : positions et rayons (section = flux / vitesse), puis lissage le long du filet
      for (let j = 0; j < total; j++) {
        const o = j * 4;
        if (j >= length) {
          trace[o] = live.x;
          trace[o + 1] = live.y;
          trace[o + 2] = live.z;
          trace[o + 3] = particleRadius(s.smoothFlux, liveVelocity.x, liveVelocity.y, liveVelocity.z);
        } else {
          const k = run[j] * 3;
          trace[o] = p[k];
          trace[o + 1] = p[k + 1];
          trace[o + 2] = p[k + 2];
          trace[o + 3] = particleRadius(s.flux[run[j]], v[k], v[k + 1], v[k + 2]);
        }
      }
      smoothTrace(total, 3);
      let previousBase = -1;
      for (let j = 0; j < total; j++) {
        const next = Math.min(j + 1, total - 1) * 4;
        const prev = Math.max(j - 1, 0) * 4;
        point.fromArray(trace, j * 4);
        tangent.set(trace[next] - trace[prev], trace[next + 1] - trace[prev + 1], trace[next + 2] - trace[prev + 2]);
        if (tangent.lengthSq() < 1e-12) tangent.set(0, -1, 0);
        tangent.normalize();
        // Repère transporté le long du filet (pas de torsion)
        if (j === 0) {
          axis.set(Math.abs(tangent.x) < 0.9 ? 1 : 0, Math.abs(tangent.x) < 0.9 ? 0 : 1, 0);
          normal.crossVectors(tangent, axis).normalize();
        } else {
          normal.addScaledVector(tangent, -tangent.dot(normal)).normalize();
        }
        binormal.crossVectors(tangent, normal);
        let radius = trace[j * 4 + 3];
        // Bout arrondi en tête du filet ; queue effilée quand il s'est détaché de la lèvre
        if (j === 0) radius *= 0.7;
        if (j === total - 1 && !attached) radius *= 0.45;
        const base = ring(point, radius);
        if (previousBase >= 0) {
          for (let m = 0; m < SIDES; m++) {
            const a = previousBase + m;
            const b = previousBase + ((m + 1) % SIDES);
            const c = base + m;
            const d = base + ((m + 1) % SIDES);
            idx[indexCount++] = a;
            idx[indexCount++] = c;
            idx[indexCount++] = b;
            idx[indexCount++] = b;
            idx[indexCount++] = c;
            idx[indexCount++] = d;
          }
        }
        previousBase = base;
      }
    };

    live.copy(pour.origin);
    liveVelocity.copy(pour.direction).multiplyScalar(pour.speed);
    let length = 0;
    let lastChain = -1;
    for (let n = 0; n < MAX_PARTICLES; n++) {
      const i = (s.next + n) % MAX_PARTICLES;
      if (!s.alive[i]) {
        if (length) flushRun(length, false);
        length = 0;
        continue;
      }
      if (length && s.chain[i] !== lastChain) {
        flushRun(length, false);
        length = 0;
      }
      run[length++] = i;
      lastChain = s.chain[i];
    }
    if (length) flushRun(length, emitting && lastChain === s.chainId);

    // Gouttes : sphères étirées le long de la vitesse
    for (let i = 0; i < MAX_DROPS; i++) {
      const radius = s.dropRadius[i];
      if (radius <= 0) continue;
      const k = i * 3;
      const speed = Math.hypot(dv[k], dv[k + 1], dv[k + 2]);
      if (speed > 1e-4) axis.set(dv[k] / speed, dv[k + 1] / speed, dv[k + 2] / speed);
      else axis.set(0, 1, 0);
      const along = 1 + speed * 0.12;
      const across = 1 / Math.sqrt(along);
      const base = vertexCount;
      const template = TEMPLATE.position;
      for (let m = 0; m < TEMPLATE.count; m++) {
        const tx = template[m * 3];
        const ty = template[m * 3 + 1];
        const tz = template[m * 3 + 2];
        const proj = tx * axis.x + ty * axis.y + tz * axis.z;
        const o = (base + m) * 3;
        pos[o] = dp[k] + radius * (axis.x * proj * along + (tx - axis.x * proj) * across);
        pos[o + 1] = dp[k + 1] + radius * (axis.y * proj * along + (ty - axis.y * proj) * across);
        pos[o + 2] = dp[k + 2] + radius * (axis.z * proj * along + (tz - axis.z * proj) * across);
        // Normale de l'ellipsoïde : inverse de l'étirement
        let nx = axis.x * (proj / along) + (tx - axis.x * proj) / across;
        let ny = axis.y * (proj / along) + (ty - axis.y * proj) / across;
        let nz = axis.z * (proj / along) + (tz - axis.z * proj) / across;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
        nor[o] = nx;
        nor[o + 1] = ny;
        nor[o + 2] = nz;
        thi[base + m] = radius;
      }
      const tIndex = TEMPLATE.index;
      for (let m = 0; m < tIndex.length; m++) idx[indexCount++] = base + tIndex[m];
      vertexCount += TEMPLATE.count;
    }

    root.visible = indexCount > 0;
    geometry.setDrawRange(0, indexCount);
    if (indexCount > 0) {
      for (const [attribute, size] of [
        [positions, 3],
        [normals, 3],
        [thick, 1],
      ] as const) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, vertexCount * size);
        attribute.needsUpdate = true;
      }
      index.clearUpdateRanges();
      index.addUpdateRange(0, indexCount);
      index.needsUpdate = true;
    }

    // Lumière du liquide de la fiole (eau claire de la recette : plus pâle)
    const liquid = tuning.liquid;
    const water = 1 - flaskRuntime.water * (1 - tuning.recipe.waterOpacity);
    uniforms.uColor.value.copy(flaskRuntime.color);
    uniforms.uLight.value.copy(flaskRuntime.colorLight);
    uniforms.uDensity.value = liquid.density * water * t.density;
    uniforms.uRefThickness.value = liquid.refThickness;
    uniforms.uEnv.value = frame.scene.environment;
    uniforms.uEnvIntensity.value = liquid.envIntensity;
    uniforms.uSpecular.value = liquid.specular;
    uniforms.uScatter.value = liquid.scatter;
    uniforms.uTheme.value = flaskRuntime.theme;
    uniforms.uGlow.value = liquid.glow;

    // Flaque : rayon donné par le volume répandu (film d'épaisseur fixe), borné ; posée sur le sol
    const pm = puddleMesh.current;
    if (pm) {
      const radius = Math.min(t.puddleMax, Math.sqrt(puddle.volume / (Math.PI * t.puddleDepth)));
      const amount = THREE.MathUtils.smoothstep(puddle.volume, 0, 0.0015) * (1 - THREE.MathUtils.smoothstep(flaskRuntime.space, 0, 0.6));
      pm.visible = amount > 0.001 && radius > 0.005;
      pm.position.set(puddle.x, floor + 0.002, puddle.z);
      pm.scale.setScalar(radius * PUDDLE_PAD);
      const pu = puddleUniforms;
      pu.uPuddleColor.value.copy(puddle.color);
      pu.uAmount.value = amount;
      pu.uSeed.value.set(s.seedX, s.seedZ);
      pu.uTime.value = s.time;
      pu.uEnv.value = frame.scene.environment;
      pu.uTheme.value = flaskRuntime.theme;
      pu.uTint.value = t.puddleTint;
      pu.uReflect.value = t.puddleReflect;
      pu.uGlow.value = liquid.glow;
    }
  }, -4);

  return (
    <>
      <group ref={group} visible={false} userData={{ precompile: true }}>
        <mesh geometry={geometry} material={absorb} frustumCulled={false} renderOrder={8} />
        <mesh geometry={geometry} material={light} frustumCulled={false} renderOrder={9} />
      </group>
      {/* Flaque : juste après l'ombre au sol (-450), avant la fiole */}
      <group ref={puddleMesh} rotation-x={-Math.PI / 2} visible={false} userData={{ precompile: true }}>
        <mesh geometry={puddleGeometry} material={puddleAbsorb} renderOrder={-440} />
        <mesh geometry={puddleGeometry} material={puddleLight} renderOrder={-439} />
      </group>
    </>
  );
}
