'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ASTRES } from '../astres.constants';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { themeRuntime, writeDark } from '../theme';
import { useBizarreTuning } from '../tuning';
import { ASTRE_FS } from './astreShader';
import { backgroundUniforms } from './backgroundGlsl';
import { GLASS_VS } from './glassShader';

// Astre de l'interrupteur clair / sombre : quad calé sur le bouton DOM (`dom/ThemeToggle.tsx`, mesuré au
// redimensionnement), soleil et lune du shader `astreShader.ts` (textures des modèles fournis). Rien ne paraît
// avant lui (pas de repli CSS, sauf sans WebGL ou textures introuvables : `html[data-bz-astre-fail]`) : une
// fois la scène prête et les textures chargées, il tombe d'au-dessus de l'écran à sa place (`stepArrive`). La
// bascule avance en temps réel vers le thème choisi (`themeRuntime.path` et `t`) : vers la nuit, la lune tombe
// du haut de l'écran devant le soleil, éclipse, le soleil s'éteint et la lune s'éclaire (`moonSky`) ; vers le
// jour, le soleil tombe du haut de l'écran devant la lune, qui s'efface derrière lui (`sunSky`) ; la page suit
// l'éclipse (`writeDark`). Gel, mouvement réduit : d'emblée. Dessiné par-dessus toute la scène (l'en-tête reste
// au-dessus du canvas d'un bout à l'autre de la page).

interface Spring {
  x: number;
  v: number;
}

function stepSpring(spring: Spring, target: number, stiffness: number, damping: number, dt: number) {
  spring.v += (stiffness * (target - spring.x) - damping * spring.v) * dt;
  spring.x += spring.v * dt;
}

type Tuning = ReturnType<typeof useBizarreTuning.getState>['astre'];

interface Arrive {
  phase: 'idle' | 'wait' | 'fall' | 'done';
  age: number;
  /** Décalage sous sa place (px, vers le bas ; négatif : au-dessus) et vitesse (px/s). */
  y: number;
  v: number;
  /** Pesanteur (px / s²), restitution, durée écoulée de l'appui en cours (-1 : en l'air), vitesse d'entrée. */
  g: number;
  e: number;
  contact: number;
  v0: number;
}

/**
 * Arrivée : une fois l'astre dessinable (`go` : scène prête, textures chargées, bouton mesuré), il attend
 * au-dessus de l'écran (`top` px plus haut que sa place) `arriveDelay` s, puis tombe (en `arriveTime` s au
 * moins) ; il touche sa place sur un appui mou (oscillation amortie de pulsation `arriveFloor`, calculée
 * exactement : il en ressort à `e` × sa vitesse d'entrée, e = `arriveBounce`, moindre si le rebond dépassait
 * `hop` px), rebondit de moins en moins haut. `skip` (gel, mouvement réduit, écarté) : posé d'emblée.
 */
function stepArrive(a: Arrive, dt: number, go: boolean, skip: boolean, top: number, hop: number, t: Tuning) {
  if (a.phase === 'done' || !go) return;
  const done = () => {
    a.phase = 'done';
    a.y = a.v = 0;
  };
  if (skip) return done();
  if (a.phase === 'idle' || a.phase === 'wait') {
    if (a.phase === 'idle') {
      a.phase = 'wait';
      a.age = 0;
    }
    a.y = -top;
    a.v = 0;
    a.age += dt;
    if (a.age < t.arriveDelay) return;
    a.phase = 'fall';
    a.g = Math.max(Math.min(t.arriveGravity, (2 * top) / Math.max(t.arriveTime, 0.05) ** 2), 1);
    // Le rebond monte de e² × la hauteur de chute : au plus `hop` px
    a.e = THREE.MathUtils.clamp(Math.min(t.arriveBounce, Math.sqrt(hop / Math.max(top, 1))), 0.02, 0.95);
    a.contact = -1;
  }
  const lnE = Math.log(a.e);
  const zeta = -lnE / Math.sqrt(Math.PI * Math.PI + lnE * lnE);
  const w = Math.max(t.arriveFloor, 1);
  const wd = w * Math.sqrt(1 - zeta * zeta);
  const end = Math.PI / wd;
  let left = dt;
  for (let guard = 0; guard < 16 && left > 0; guard++) {
    if (a.contact < 0) {
      // En l'air : chute libre exacte, jusqu'à l'impact s'il tombe dans l'image
      const hit = (-a.v + Math.sqrt(Math.max(a.v * a.v - 2 * a.g * a.y, 0))) / a.g;
      if (hit > left) {
        a.y += a.v * left + 0.5 * a.g * left * left;
        a.v += a.g * left;
        return;
      }
      left -= hit;
      a.v0 = a.v + a.g * hit;
      a.y = 0;
      a.contact = 0;
    } else {
      // Appui : x(τ) = v0 / ωd · e^(-ζωτ) · sin(ωd τ), jusqu'à son retour à sa place
      const tau = Math.min(a.contact + left, end);
      left -= tau - a.contact;
      a.contact = tau;
      const k = Math.exp(-zeta * w * tau);
      a.y = (a.v0 / wd) * k * Math.sin(wd * tau);
      a.v = a.v0 * k * (Math.cos(wd * tau) - ((zeta * w) / wd) * Math.sin(wd * tau));
      if (tau >= end) {
        a.contact = -1;
        a.y = 0;
        a.v = -a.e * a.v0;
        // Rebond de moins d'un demi-pixel : posé
        if (a.v * a.v < a.g) return done();
      }
    }
  }
}

/**
 * Chute d'un astre (la lune vers la nuit, le soleil vers le jour) : hauteur au-dessus de sa place (px), `s` s
 * après qu'il est lâché de `drop` px plus haut (caché au-dessus de l'écran ; avant : `drop`). Chute libre
 * (`dropGravity`, accrue si la chute dépassait ~1 s) ; posé, il s'enfonce d'au plus `dropGive` de son rayon et
 * revient (amortissement critique : vitesse continue). `fall` : durée de la chute.
 */
function dropHeight(s: number, drop: number, radius: number, t: Tuning) {
  const g = Math.max(t.dropGravity, (2 * drop) / 1.1 ** 2, 1);
  const fall = Math.sqrt((2 * drop) / g);
  let height: number;
  if (s <= 0) height = drop;
  else if (s < fall) height = drop - 0.5 * g * s * s;
  else {
    const tau = s - fall;
    const v = g * fall;
    const omega = Math.max(t.dropCatch, v / (Math.E * Math.max(t.dropGive * radius, 0.5)));
    height = -v * tau * Math.exp(-omega * tau);
  }
  return { fall, height };
}

/** Ciel de l'astre (uniforms du shader, px rapportés à l'échelle du survol). */
interface Sky {
  /** Durée de la bascule en cours (s). */
  total: number;
  /** Hauteur du soleil et de la lune au-dessus de la place de l'astre (px d'écran). */
  sunY: number;
  moonY: number;
  sunVis: number;
  moonVis: number;
  /** Lumière de la lune (vers le soleil ou les phases de la nuit), lumière cendrée, halo de la nuit. */
  light: THREE.Vector3;
  earth: number;
  glow: number;
  /** Part de la couronne (× la part du soleil couverte, calculée par le shader) et de l'anneau de diamant. */
  ecl: number;
  bead: number;
  /** Soleil devant la lune (vers le jour), sinon la lune devant lui ; rayon de la lune (× celui du soleil). */
  front: number;
  moonR: number;
  /** Part sombre de la page (`themeRuntime.dark`) : elle s'assombrit quand la lune couvre le soleil, s'éclaire quand le soleil la couvre. */
  dark: number;
}

const smooth = THREE.MathUtils.smoothstep;
const clamp01 = (x: number) => THREE.MathUtils.clamp(x, 0, 1);
/** Phases de la nuit : lumière d'en haut à gauche, presque pleine au bout (`NIGHT_PHASE`, rad depuis l'œil). */
const NIGHT_DIR = new THREE.Vector2(-0.78, 0.62).normalize();
const NIGHT_PHASE = 0.55;
/** Rayon de la lune (× celui du soleil) : un peu plus grande, pour la totalité. */
const MOON_R = 1.035;

function phaseLight(out: THREE.Vector3, dir: THREE.Vector2, phase: number) {
  return out.set(dir.x * Math.sin(phase), dir.y * Math.sin(phase), Math.cos(phase));
}

/** Part du soleil couverte par la lune (comme le shader) : centres à `gap` px (rapportés à l'échelle). */
function coverage(gap: number, sR: number) {
  return 1 - smooth(Math.abs(gap), 0.03 * sR, 0.6 * sR);
}

/**
 * Vers la nuit (`k` 0 → 1 ; le retour le rejoue à rebours) : après `moonLead` s, la lune tombe du haut de
 * l'écran devant le soleil, éclairée par lui (il est derrière elle : croissant tourné vers lui, noire devant
 * lui) ; posée, couronne ; puis la nuit (`night` s) : couronne et soleil éteints, la lune s'éclaire par phases.
 */
function moonSky(sky: Sky, k: number, drop: number, size: number, scale: number, t: Tuning) {
  const sR = size * 0.27;
  const lead = Math.max(t.moonLead, 0);
  const night = Math.max(t.night, 0.05);
  const { fall } = dropHeight(1e9, drop, sR * 1.035, t);
  sky.total = lead + fall + night;
  const s = k * sky.total - lead;
  const moonY = dropHeight(s, drop, sR * 1.035, t).height;
  const n = clamp01((s - fall) / night);
  sky.sunY = 0;
  sky.moonY = moonY;
  sky.sunVis = 1 - smooth(n, 0.2, 0.65);
  sky.moonVis = k > 0 ? 1 : 0;
  sky.ecl = 1 - smooth(n, 0.35, 0.83);
  sky.glow = smooth(n, 0.35, 1);
  if (n < 0.24) sky.light.set(0, -moonY / scale / sR, -2.5).normalize();
  else phaseLight(sky.light, NIGHT_DIR, THREE.MathUtils.lerp(3.08, NIGHT_PHASE, smooth(n, 0.24, 1)));
  sky.earth = THREE.MathUtils.lerp(0.05, 0.012, coverage(moonY / scale, sR) * (1 - smooth(n, 0.35, 0.6)));
  sky.bead = sky.sunVis;
  sky.front = 0;
  sky.moonR = MOON_R;
  // Page : un peu plus sombre à mesure que la lune couvre le soleil, puis la nuit tombe
  sky.dark = Math.max(0.35 * smooth(coverage(moonY / scale, sR), 0.5, 1), smooth(n, 0, 0.45));
}

const lightDir = new THREE.Vector2();
const UP = new THREE.Vector2(0, 1);

/**
 * Vers le jour (`k` 0 → 1 ; 2026-12-27, demandé : « que le soleil tombe devant la lune, pas l'inverse », sans
 * voir la lune partir en bas) : après `sunLead` s, le soleil tombe du haut de l'écran devant la lune, qui
 * s'éclaire par le haut à mesure qu'il approche (il est devant elle : presque pleine sous lui) ; posé, il la
 * cache, et elle s'efface derrière lui, sur place, pendant `day` s (sa lueur de la nuit s'éteint avant).
 */
function sunSky(sky: Sky, k: number, drop: number, size: number, scale: number, t: Tuning) {
  const sR = size * 0.27;
  const lead = Math.max(t.sunLead, 0);
  const day = Math.max(t.day, 0.05);
  const { fall } = dropHeight(1e9, drop, sR, t);
  sky.total = lead + fall + day;
  const s = k * sky.total - lead;
  const sunY = dropHeight(s, drop, sR, t).height;
  const d = clamp01((s - fall) / day);
  const near = smooth(s / Math.max(fall, 1e-3), 0, 1);
  sky.sunY = sunY;
  sky.moonY = 0;
  sky.sunVis = s > 0 ? 1 : 0;
  sky.moonVis = 1 - smooth(d, 0.2, 0.5);
  sky.ecl = 0;
  sky.bead = 0;
  sky.front = 1;
  // Plus grande que lui, elle en dépasserait d'un liseré (au rebond, en s'effaçant) : rétrécie derrière lui dès
  // qu'il la couvre
  const hidden = Math.max(smooth(coverage(sunY / scale, sR), 0.55, 1), smooth(d, 0, 0.25));
  sky.moonR = THREE.MathUtils.lerp(MOON_R, 0.94, hidden);
  sky.glow = 1 - smooth(near, 0, 0.8);
  // Lumière : des phases de la nuit vers le soleil, au-dessus d'elle et devant (angle depuis l'œil)
  const lz = 2.5 / Math.hypot(Math.max(sunY, 0) / scale / sR, 2.5);
  lightDir.set(NIGHT_DIR.x, NIGHT_DIR.y).lerp(UP, near).normalize();
  phaseLight(sky.light, lightDir, THREE.MathUtils.lerp(NIGHT_PHASE, Math.acos(lz), near));
  sky.earth = 0.05 * (1 - near);
  // Page : un peu plus claire à mesure que le soleil couvre la lune, puis le jour revient
  sky.dark = 1 - Math.max(0.35 * smooth(coverage(sunY / scale, sR), 0.5, 1), smooth(d, 0, 0.45));
}

function loadMap(url: string, repeat: boolean, onLoad: (texture: THREE.Texture) => void) {
  // Introuvable : le repli CSS du bouton prend sa place
  const texture = new THREE.TextureLoader().load(url, onLoad, undefined, () => document.documentElement.setAttribute('data-bz-astre-fail', ''));
  // Valeurs sRGB lues telles quelles (le shader les linéarise lui-même)
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

/**
 * Posé sur le thème : jour = trajet de la lune au départ, nuit = trajet du soleil au départ (le bout de
 * chaque trajet est le départ de l'autre : même image).
 */
function settle(dark: boolean) {
  themeRuntime.path = dark ? 'sun' : 'moon';
  themeRuntime.t = 0;
}

/**
 * Ciel du trajet en cours à l'avancée `k` ; l'astre qui tombe part caché au-dessus de l'écran (survol compris),
 * mesuré depuis la place de repos `restY` : la course ne change pas en route.
 */
function sky(out: Sky, k: number, restY: number, size: number, scale: number, t: Tuning) {
  const drop = Math.max(restY, 0) + 1.3 * size * 0.27 * 1.035;
  if (themeRuntime.path === 'moon') moonSky(out, k, drop, size, scale, t);
  else sunSky(out, k, drop, size, scale, t);
  return out;
}

export function Astre() {
  const mesh = useRef<THREE.Mesh>(null);
  const gl = useThree((s) => s.gl);
  const dpr = useThree((s) => s.viewport.dpr);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLASS_VS,
        fragmentShader: ASTRE_FS,
        uniforms: {
          uQuad: { value: new THREE.Vector4() },
          // Taille de l'écran (px CSS), écrite par DotField
          uView: backgroundUniforms.uView,
          uCenter: { value: new THREE.Vector2() },
          uSize: { value: 1 },
          uPixel: { value: 1 },
          uScale: { value: 1 },
          uSunPos: { value: new THREE.Vector2() },
          uMoon: { value: new THREE.Vector2() },
          uSunVis: { value: 1 },
          uMoonVis: { value: 0 },
          uLight: { value: new THREE.Vector3(0, 0, 1) },
          uEarth: { value: 0.05 },
          uGlow: { value: 0 },
          uEcl: { value: 0 },
          uBead: { value: 0 },
          uFront: { value: 0 },
          uMoonR: { value: 1.035 },
          uTime: { value: 0 },
          uSpin: { value: new THREE.Vector2(0.4, 1.9) },
          uHover: { value: 0 },
          uOnDark: { value: 0 },
          uAlpha: { value: 1 },
          uSunMap: { value: null as THREE.Texture | null },
          uMoonMap: { value: null as THREE.Texture | null },
          uLod: { value: new THREE.Vector2() },
          uShell: { value: 0.5 },
          uHot: { value: 0.5 },
          uGlare: { value: 1 },
          uCorona: { value: 1 },
          uMoonLight: { value: 1 },
        },
        transparent: true,
        premultipliedAlpha: true,
        depthTest: false,
        depthWrite: false,
      }),
    [],
  );

  const run = useRef({
    loaded: 0,
    rect: { x: 0, y: 0, size: 0 },
    measured: null as HTMLButtonElement | null,
    dirty: true,
    observer: null as ResizeObserver | null,
    hover: { x: 0, v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    arrive: { phase: 'idle', age: 0, y: 0, v: 0, g: 1, e: 0.25, contact: -1, v0: 0 } as Arrive,
    warm: 0,
    sky: { total: 1, sunY: 0, moonY: 0, sunVis: 1, moonVis: 0, light: new THREE.Vector3(0, 0, 1), earth: 0.05, glow: 0, ecl: 0, bead: 0, front: 0, moonR: 1.035, dark: 0 } as Sky,
  });

  useEffect(() => {
    const r = run.current;
    // Textures envoyées au GPU dès leur arrivée (pas à la première image où elles servent)
    const done = (texture: THREE.Texture) => {
      gl.initTexture(texture);
      r.loaded++;
    };
    const sun = loadMap(ASTRES.sun.url, true, done);
    const moon = loadMap(ASTRES.moon.url, false, done);
    material.uniforms.uSunMap.value = sun;
    material.uniforms.uMoonMap.value = moon;
    // Thème déjà choisi (rechargement) : posé, sans éclipse
    settle(useBizarre.getState().theme === 'dark');
    return () => {
      sun.dispose();
      moon.dispose();
      material.dispose();
    };
  }, [gl, material]);

  useEffect(() => {
    const r = run.current;
    const invalidate = () => {
      r.dirty = true;
    };
    r.observer = new ResizeObserver(invalidate);
    window.addEventListener('resize', invalidate);
    void document.fonts?.ready.then(invalidate);
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { __bizarreTheme: themeRuntime });
    // La page suit l'éclipse dessinée ici (`writeDark`), plus la minuterie de `setTheme`
    themeRuntime.live = true;
    return () => {
      themeRuntime.live = false;
      r.observer?.disconnect();
      r.observer = null;
      r.measured = null;
      window.removeEventListener('resize', invalidate);
    };
  }, []);

  useFrame((_, delta) => {
    const r = run.current;
    const object = mesh.current;
    if (!object) return;
    const button = themeRuntime.button;
    if (button !== r.measured) {
      r.observer?.disconnect();
      if (button) r.observer?.observe(button);
      r.measured = button;
      r.dirty = true;
    }
    if (button && r.dirty) {
      const box = button.getBoundingClientRect();
      r.rect = { x: box.left + box.width / 2, y: box.top + box.height / 2, size: Math.min(box.width, box.height) };
      r.dirty = false;
    }
    const state = useBizarre.getState();
    const t = useBizarreTuning.getState().astre;
    const dt = Math.min(delta, 1 / 30);
    const still = state.freeze || state.reducedMotion;

    const { x, y: restY, size } = r.rect;

    // Arrivée : rien avant que l'astre soit dessinable, puis il tombe à sa place
    const drawable = !!button && size > 0 && r.loaded >= 2 && isPartVisible(state.focus, 'typo');
    const a = r.arrive;
    stepArrive(a, dt, drawable && state.ready, still, restY + size * 0.55, size * t.arriveHop, t);
    const y = restY + a.y;

    // Bascule : en temps réel vers le thème choisi, sur le trajet en cours (lune vers la nuit, soleil vers le
    // jour ; un clic en route le rejoue à rebours) ; arrivé au bout, l'autre trajet prend le relais (même image)
    const dark = state.theme === 'dark';
    const tr = themeRuntime;
    const target = (tr.path === 'moon') === dark ? 1 : 0;
    if (tr.hold >= 0) tr.t = Math.min(1, tr.hold);
    else if (still) settle(dark);
    else {
      const step = dt / sky(r.sky, tr.t, restY, size, 1, t).total;
      tr.t = target > tr.t ? Math.min(target, tr.t + step) : Math.max(target, tr.t - step);
      if (tr.t >= 1) settle(tr.path === 'moon');
    }
    // Page : part sombre au fil de l'éclipse (astre pas encore mesuré : d'emblée)
    writeDark(size > 0 ? sky(r.sky, tr.t, restY, size, 1, t).dark : dark ? 1 : 0);

    const visible = drawable && (a.phase === 'fall' || a.phase === 'done');
    // Chauffe : dessiné deux images à sa place, transparent, dès que la scène est prête (premier usage du
    // programme et des textures au GPU pendant le fondu du canvas, pas à son apparition : 50 ms sur téléphone)
    const warm = drawable && a.phase === 'wait' && r.warm < 2;
    if (warm) r.warm++;
    object.visible = warm || visible;
    if (!object.visible) return;
    const cy = warm ? restY : y;

    const hoverTarget = themeRuntime.hovered || themeRuntime.focusVisible ? 1 : 0;
    const pressTarget = themeRuntime.pressed ? 1 : 0;
    if (state.reducedMotion) {
      r.hover = { x: hoverTarget, v: 0 };
      r.press = { x: 0, v: 0 };
    } else {
      stepSpring(r.hover, hoverTarget, 170, 21, dt);
      stepSpring(r.press, pressTarget, 520, 22, dt);
    }
    const scale = 1 + t.hoverScale * r.hover.x - t.pressScale * r.press.x;

    const u = material.uniforms;
    const view = sky(r.sky, tr.t, restY, size, scale, t);
    // Quad : la boîte du bouton, agrandie du survol (l'astre en sort un peu), et l'astre qui tombe
    const half = (size / 2) * Math.max(scale, 1) + 2;
    let top = cy - half;
    const high = Math.max(view.moonVis > 0 ? view.moonY : 0, view.sunVis > 0 ? view.sunY : 0);
    if (high > 0) top = Math.min(top, cy - high - 1.15 * size * 0.27 * 1.035 * scale - 2);
    let bottom = cy + half;
    if (view.moonVis > 0 && view.moonY < 0) bottom = Math.max(bottom, cy - view.moonY + 1.15 * size * 0.27 * 1.035 * scale + 2);
    (u.uQuad.value as THREE.Vector4).set(x - half, top, 2 * half, bottom - top);
    (u.uCenter.value as THREE.Vector2).set(x, cy);
    u.uSize.value = size;
    (u.uSunPos.value as THREE.Vector2).set(0, view.sunY / scale);
    (u.uMoon.value as THREE.Vector2).set(0, view.moonY / scale);
    u.uSunVis.value = view.sunVis;
    u.uMoonVis.value = view.moonVis;
    (u.uLight.value as THREE.Vector3).copy(view.light);
    u.uEarth.value = view.earth;
    u.uGlow.value = view.glow;
    u.uEcl.value = view.ecl;
    u.uBead.value = view.bead;
    u.uFront.value = view.front;
    u.uMoonR.value = view.moonR;
    u.uPixel.value = 1 / dpr;
    u.uScale.value = scale;
    u.uHover.value = r.hover.x;
    u.uOnDark.value = themeRuntime.dark;
    u.uAlpha.value = warm ? 0 : 1;
    if (!still) {
      u.uTime.value += dt;
      (u.uSpin.value as THREE.Vector2).x += dt * ASTRES.sun.coreSpin * t.spin;
      (u.uSpin.value as THREE.Vector2).y += dt * ASTRES.sun.shellSpin * t.spin;
    }
    // Niveau de mip au centre du disque : texels de la carte par pixel de l'écran
    const radius = size * 0.27 * scale * dpr;
    const lod = (width: number) => Math.max(0, Math.log2(width / (2 * Math.PI) / Math.max(radius, 1)) + t.lodBias);
    (u.uLod.value as THREE.Vector2).set(lod(ASTRES.sun.width), lod(ASTRES.moon.width));
    u.uShell.value = t.shell;
    u.uHot.value = t.hot;
    u.uGlare.value = t.glare;
    u.uCorona.value = t.corona;
    u.uMoonLight.value = t.moonLight;
  });

  return (
    // Par-dessus toute la scène (calques transparents : jusqu'à 7,6 pour le portail)
    <mesh ref={mesh} renderOrder={100} frustumCulled={false} material={material} visible={false}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
