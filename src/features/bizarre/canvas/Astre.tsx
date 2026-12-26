'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { ASTRES } from '../astres.constants';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { themeRuntime } from '../theme';
import { useBizarreTuning } from '../tuning';
import { ASTRE_FS } from './astreShader';
import { backgroundUniforms } from './backgroundGlsl';
import { GLASS_VS } from './glassShader';

// Astre de l'interrupteur clair / sombre : quad calé sur le bouton DOM (`dom/ThemeToggle.tsx`, mesuré au
// redimensionnement), soleil et lune du shader `astreShader.ts` (textures des modèles fournis). Rien ne paraît
// avant lui (pas de repli CSS, sauf sans WebGL ou textures introuvables : `html[data-bz-astre-fail]`) : une
// fois la scène prête et les textures chargées, il tombe d'au-dessus de l'écran à sa place (`stepArrive`). La
// bascule avance en temps réel vers le thème choisi (`themeRuntime.t`, 0 jour → 1 nuit) : la lune tombe du
// haut de l'écran devant le soleil (`moonPath`), puis la nuit (`astre.night` s) ; gel, mouvement réduit :
// d'emblée. Dessiné par-dessus toute la scène (l'en-tête reste au-dessus du canvas d'un bout à l'autre de la
// page).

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
 * Chute de la lune (px ; fonction de l'avancée de la bascule : le retour la rejoue à rebours). `drop` : hauteur
 * d'où elle part (cachée au-dessus de l'écran), `radius` : son rayon. Après `moonLead` s, chute libre
 * (`moonGravity`, accrue si la chute dépassait ~1 s) ; posée devant le soleil, elle s'enfonce d'au plus
 * `moonGive` de son rayon et revient (amortissement critique : vitesse continue). Rend la durée totale de la
 * bascule, la hauteur de la lune au-dessus du soleil et l'avancée de la nuit (0 → 1, `night` s après la pose).
 */
function moonPath(k: number, drop: number, radius: number, t: Tuning) {
  const lead = Math.max(t.moonLead, 0);
  const g = Math.max(t.moonGravity, 2 * drop / 1.1 ** 2, 1);
  const fall = Math.sqrt((2 * drop) / g);
  const night = Math.max(t.night, 0.05);
  const total = lead + fall + night;
  const s = k * total - lead;
  let height: number;
  if (s <= 0) height = drop;
  else if (s < fall) height = drop - 0.5 * g * s * s;
  else {
    const tau = s - fall;
    const v = g * fall;
    const omega = Math.max(t.moonCatch, v / (Math.E * Math.max(t.moonGive * radius, 0.5)));
    height = -v * tau * Math.exp(-omega * tau);
  }
  return { total, height, night: THREE.MathUtils.clamp((s - fall) / night, 0, 1) };
}

/** Bouton flottant (téléphone : en bas à droite, `bizarre.css`) : écarté pendant la carte du formulaire. */
const FLOATING = '(max-width: 40rem)';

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
          uMoon: { value: new THREE.Vector2() },
          uMoonVis: { value: 0 },
          uNight: { value: 0 },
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
    floating: false,
    observer: null as ResizeObserver | null,
    hover: { x: 0, v: 0 } as Spring,
    press: { x: 0, v: 0 } as Spring,
    alpha: 1,
    arrive: { phase: 'idle', age: 0, y: 0, v: 0, g: 1, e: 0.25, contact: -1, v0: 0 } as Arrive,
    warm: 0,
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
    themeRuntime.t = useBizarre.getState().theme === 'dark' ? 1 : 0;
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
    const media = window.matchMedia(FLOATING);
    r.observer = new ResizeObserver(invalidate);
    window.addEventListener('resize', invalidate);
    media.addEventListener('change', invalidate);
    void document.fonts?.ready.then(invalidate);
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { __bizarreTheme: themeRuntime });
    return () => {
      r.observer?.disconnect();
      r.observer = null;
      r.measured = null;
      window.removeEventListener('resize', invalidate);
      media.removeEventListener('change', invalidate);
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
      r.floating = window.matchMedia(FLOATING).matches;
      r.dirty = false;
    }
    const state = useBizarre.getState();
    const t = useBizarreTuning.getState().astre;
    const dt = Math.min(delta, 1 / 30);
    const still = state.freeze || state.reducedMotion;

    const { x, y: restY, size } = r.rect;
    // Écarté (téléphone, carte du formulaire) : fondu, comme le bouton (bizarre.css)
    const away = r.floating && themeRuntime.away;
    r.alpha = still ? (away ? 0 : 1) : THREE.MathUtils.damp(r.alpha, away ? 0 : 1, 12, dt);

    // Arrivée : rien avant que l'astre soit dessinable, puis il tombe à sa place
    const drawable = !!button && size > 0 && r.loaded >= 2 && isPartVisible(state.focus, 'typo');
    const a = r.arrive;
    stepArrive(a, dt, drawable && state.ready, still || away, restY + size * 0.55, size * t.arriveHop, t);
    const y = restY + a.y;

    // Bascule : la lune tombe du haut de l'écran devant le soleil, puis la nuit ; en temps réel vers le thème
    // choisi (gel, mouvement réduit : d'emblée)
    // Départ caché au-dessus de l'écran (survol compris), mesuré depuis la place de repos : la course ne
    // change pas en route
    const moonR = size * 0.27 * 1.035;
    const path = (k: number) => moonPath(k, Math.max(restY, 0) + 1.3 * moonR, moonR, t);
    const target = state.theme === 'dark' ? 1 : 0;
    if (themeRuntime.hold >= 0) themeRuntime.t = Math.min(1, themeRuntime.hold);
    else if (still) themeRuntime.t = target;
    else {
      const step = dt / path(themeRuntime.t).total;
      themeRuntime.t = target > themeRuntime.t ? Math.min(target, themeRuntime.t + step) : Math.max(target, themeRuntime.t - step);
    }

    const visible = drawable && (a.phase === 'fall' || a.phase === 'done');
    // Chauffe : dessiné deux images à sa place, transparent, dès que la scène est prête (premier usage du
    // programme et des textures au GPU pendant le fondu du canvas, pas à son apparition : 50 ms sur téléphone)
    const warm = drawable && a.phase === 'wait' && r.warm < 2;
    if (warm) r.warm++;
    object.visible = warm || (visible && r.alpha > 0.002);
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
    const moon = path(themeRuntime.t);
    // Quad : la boîte du bouton, agrandie du survol (l'astre en sort un peu), et la lune qui tombe
    const half = (size / 2) * Math.max(scale, 1) + 2;
    let top = cy - half;
    if (themeRuntime.t > 0) top = Math.min(top, cy - moon.height - 1.15 * moonR * scale - 2);
    (u.uQuad.value as THREE.Vector4).set(x - half, top, 2 * half, cy + half - top);
    (u.uCenter.value as THREE.Vector2).set(x, cy);
    u.uSize.value = size;
    (u.uMoon.value as THREE.Vector2).set(0, moon.height / scale);
    u.uMoonVis.value = themeRuntime.t > 0 ? 1 : 0;
    u.uNight.value = moon.night;
    u.uPixel.value = 1 / dpr;
    u.uScale.value = scale;
    u.uHover.value = r.hover.x;
    u.uOnDark.value = themeRuntime.page;
    u.uAlpha.value = warm ? 0 : r.alpha;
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
