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
// redimensionnement), soleil et lune du shader `astreShader.ts` (textures des modèles fournis). L'éclipse
// avance en temps réel vers le thème choisi (`themeRuntime.t`, 0 jour → 1 nuit, durée `astre.duration`) ;
// gel, mouvement réduit : d'emblée. Dessiné par-dessus toute la scène (l'en-tête reste au-dessus du canvas
// d'un bout à l'autre de la page). Tant que les textures ne sont pas là : repli CSS du bouton.

interface Spring {
  x: number;
  v: number;
}

function stepSpring(spring: Spring, target: number, stiffness: number, damping: number, dt: number) {
  spring.v += (stiffness * (target - spring.x) - damping * spring.v) * dt;
  spring.x += spring.v * dt;
}

/** Bouton flottant (téléphone : en bas à droite, `bizarre.css`) : écarté pendant la carte du formulaire. */
const FLOATING = '(max-width: 40rem)';

function loadMap(url: string, repeat: boolean, onLoad: (texture: THREE.Texture) => void) {
  const texture = new THREE.TextureLoader().load(url, onLoad);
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
          uT: { value: 0 },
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
          uStars: { value: 1 },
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
    shown: false,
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
      document.documentElement.removeAttribute('data-bz-astre');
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

    // Éclipse : vers le thème choisi, en temps réel (gel, mouvement réduit : d'emblée)
    const target = state.theme === 'dark' ? 1 : 0;
    if (themeRuntime.hold >= 0) themeRuntime.t = Math.min(1, themeRuntime.hold);
    else if (still) themeRuntime.t = target;
    else {
      const step = dt / Math.max(t.duration, 0.05);
      themeRuntime.t = target > themeRuntime.t ? Math.min(target, themeRuntime.t + step) : Math.max(target, themeRuntime.t - step);
    }

    // Écarté (téléphone, carte du formulaire) : fondu, comme le bouton (bizarre.css)
    const away = r.floating && themeRuntime.away;
    r.alpha = still ? (away ? 0 : 1) : THREE.MathUtils.damp(r.alpha, away ? 0 : 1, 12, dt);

    const visible = !!button && r.rect.size > 0 && r.loaded >= 2 && isPartVisible(state.focus, 'typo');
    object.visible = visible && r.alpha > 0.002;
    if (visible !== r.shown) {
      r.shown = visible;
      document.documentElement.toggleAttribute('data-bz-astre', visible);
    }
    if (!visible) return;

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
    const { x, y, size } = r.rect;
    // Quad : la boîte du bouton, agrandie du survol (l'astre en sort un peu)
    const half = (size / 2) * Math.max(scale, 1) + 2;
    (u.uQuad.value as THREE.Vector4).set(x - half, y - half, 2 * half, 2 * half);
    (u.uCenter.value as THREE.Vector2).set(x, y);
    u.uSize.value = size;
    u.uPixel.value = 1 / dpr;
    u.uScale.value = scale;
    u.uT.value = themeRuntime.t;
    u.uHover.value = r.hover.x;
    u.uOnDark.value = themeRuntime.page;
    u.uAlpha.value = r.alpha;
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
    u.uStars.value = t.stars;
  });

  return (
    // Par-dessus toute la scène (calques transparents : jusqu'à 7,6 pour le portail)
    <mesh ref={mesh} renderOrder={100} frustumCulled={false} material={material} visible={false}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
