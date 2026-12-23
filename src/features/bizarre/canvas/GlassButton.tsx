'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { colorRuntime } from '../colors';
import { GLASS_BY_COLOR } from '../config';
import { glassRuntime } from '../glass';
import { isPartVisible } from '../params';
import { scrollRuntime } from '../scroll';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { backgroundUniforms } from './backgroundGlsl';
import { GLASS_FS, GLASS_VS } from './glassShader';
import { srgb } from './srgb';

// Corps en verre du bouton « Explorer le lab » : quad calé sur la boîte du bouton DOM (mesurée au
// redimensionnement), états (survol, appui, focus clavier) en ressorts, intégrés à chaque image. Le
// contenu DOM (texte, flèche) suit le soulèvement et l'écrasement du verre.

/** Marges du quad autour du bouton (px) : ombre et halo. */
const MARGIN = { x: 80, top: 60, bottom: 100 };
const FOCUS_INK = '#0e0e12';
/** Lumière par défaut (direction écran, y vers le bas) : en haut, un peu à gauche. */
const LIGHT = new THREE.Vector2(-0.3, -1).normalize();

const pointer = { x: -1e4, y: -1e4 };

interface Spring {
  x: number;
  v: number;
}

function stepSpring(spring: Spring, target: number, stiffness: number, damping: number, dt: number) {
  spring.v += (stiffness * (target - spring.x) - damping * spring.v) * dt;
  spring.x += spring.v * dt;
}

const mixA = new THREE.Vector3();
const mixB = new THREE.Vector3();
const toward = new THREE.Vector2();
const WHITE = new THREE.Vector3(1, 1, 1);

/** Mélange sRGB de deux `#rrggbb`. */
function mixHex(a: string, b: string, t: number, target: THREE.Vector3) {
  return target.copy(srgb(a, mixA)).lerp(srgb(b, mixB), t);
}

const noPull = { x: 0, y: 0 };

/** Décalage `translate` en ligne d'un élément (px), posé par le magnétisme du curseur. */
function readTranslate(element: HTMLElement | null) {
  const value = element?.style.translate;
  if (!value || value === 'none') return noPull;
  const [x = '0', y = '0'] = value.split(' ');
  return { x: Number.parseFloat(x) || 0, y: Number.parseFloat(y) || 0 };
}

export function GlassButton() {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: GLASS_VS,
        fragmentShader: GLASS_FS,
        uniforms: {
          ...backgroundUniforms,
          uQuad: { value: new THREE.Vector4() },
          uCenter: { value: new THREE.Vector2() },
          uHalf: { value: new THREE.Vector2(1, 1) },
          uBevel: { value: 16 },
          uRefract: { value: 0 },
          uDispersion: { value: 0 },
          uFrost: { value: 0 },
          uFrostBlur: { value: 0 },
          uGlass: { value: new THREE.Vector3(1, 1, 1) },
          uAccent: { value: new THREE.Vector3() },
          uBandColor: { value: new THREE.Vector3() },
          uTint: { value: 0 },
          uShade: { value: 0 },
          uEdgeTint: { value: 0 },
          uRim: { value: 0 },
          uRimWidth: { value: 2 },
          uBottomLight: { value: 0 },
          uSpecular: { value: 0 },
          uSpecularLow: { value: 0 },
          uGlint: { value: 0 },
          uBand: { value: 0 },
          uBandWidth: { value: 4 },
          uHalo: { value: 0 },
          uHaloSpread: { value: 16 },
          uShadow: { value: 0 },
          uShadowBlur: { value: 10 },
          uShadowOffset: { value: 0 },
          uHover: { value: 0 },
          uLight: { value: LIGHT.clone() },
          uPointer: { value: new THREE.Vector2(-1e4, -1e4) },
          uHoverGlow: { value: 0 },
          uGlowWhite: { value: 0.45 },
          uHoverRim: { value: 0 },
          uFocus: { value: 0 },
          uFocusGap: { value: 5 },
          uFocusWidth: { value: 2 },
          uFocusColor: { value: new THREE.Vector3() },
          uFade: { value: 1 },
        },
        depthTest: false,
        depthWrite: false,
      }),
    [],
  );
  useEffect(() => () => material.dispose(), [material]);

  const run = useRef({
    rect: { x: 0, y: 0, w: 0, h: 0 },
    measured: null as HTMLButtonElement | null,
    dirty: true,
    observer: null as ResizeObserver | null,
    hover: { x: 0, v: 0 },
    press: { x: 0, v: 0 },
    focus: 0,
    light: LIGHT.clone(),
    transform: '',
    shown: false,
    // Réglages du coloris affiché, fondus pendant un changement de coloris
    tone: { ...GLASS_BY_COLOR.jaune },
    toneReady: false,
  });

  useEffect(() => {
    const r = run.current;
    const invalidate = () => {
      r.dirty = true;
    };
    const onMove = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
    };
    r.observer = new ResizeObserver(invalidate);
    window.addEventListener('resize', invalidate);
    window.addEventListener('pointermove', onMove, { passive: true });
    void document.fonts?.ready.then(invalidate);
    return () => {
      r.observer?.disconnect();
      r.observer = null;
      r.measured = null;
      window.removeEventListener('resize', invalidate);
      window.removeEventListener('pointermove', onMove);
      glassRuntime.content?.style.removeProperty('transform');
      r.transform = '';
      document.documentElement.removeAttribute('data-bz-glass');
    };
  }, []);

  useFrame((_, delta) => {
    const r = run.current;
    const object = mesh.current;
    if (!object) return;
    const button = glassRuntime.button;
    // Boîte du bouton : mesurée au branchement, au redimensionnement et au chargement des polices
    if (button !== r.measured) {
      r.observer?.disconnect();
      if (button) r.observer?.observe(button);
      r.measured = button;
      r.dirty = true;
    }
    // Attiré par le curseur contextuel (`translate` en ligne) et soulevé par l'accueil qui s'efface au
    // défilement (décalage écrit dans le DOM au début de l'image) : le verre suit le bouton. Boîte de
    // repos retenue
    const pull = readTranslate(button);
    const hero = scrollRuntime.heroRise;
    if (button && r.dirty) {
      const box = button.getBoundingClientRect();
      r.rect = { x: box.left - pull.x, y: box.top - pull.y - hero, w: box.width, h: box.height };
      r.dirty = false;
    }
    const state = useBizarre.getState();
    const visible = !!button && r.rect.w > 0 && isPartVisible(state.focus, 'bouton');
    // Effacé avec l'accroche : plus dessiné (le repli CSS reste réglé sur `visible`)
    object.visible = visible && scrollRuntime.heroFade > 0.001;
    if (visible !== r.shown) {
      r.shown = visible;
      document.documentElement.toggleAttribute('data-bz-glass', visible);
    }
    if (!visible) return;

    const t = useBizarreTuning.getState().button;
    const reduced = state.reducedMotion;
    const dt = Math.min(delta, 1 / 30);
    const hoverTarget = glassRuntime.hovered || glassRuntime.focusVisible ? 1 : 0;
    const pressTarget = glassRuntime.pressed ? 1 : 0;
    if (reduced) {
      r.hover = { x: hoverTarget, v: 0 };
      r.press = { x: pressTarget, v: 0 };
    } else {
      // Survol légèrement amorti ; appui en gel : écrasé vite, il rebondit en s'étirant au relâché
      stepSpring(r.hover, hoverTarget, 170, 21, dt);
      stepSpring(r.press, pressTarget, 520, 15, dt);
    }
    r.focus = THREE.MathUtils.damp(r.focus, glassRuntime.focusVisible ? 1 : 0, 18, dt);
    const hover = r.hover.x;
    const press = reduced ? 0 : r.press.x;
    const lift = reduced ? 0 : t.lift * hover;
    const sx = 1 + t.squashX * press;
    const sy = 1 - t.squashY * press;

    const { w, h } = r.rect;
    const x = r.rect.x + pull.x;
    const y = r.rect.y + pull.y + hero;
    const cx = x + w / 2;
    const cy = y + h / 2 - lift;
    const u = material.uniforms;
    (u.uQuad.value as THREE.Vector4).set(x - MARGIN.x, y - MARGIN.top - lift, w + 2 * MARGIN.x, h + MARGIN.top + MARGIN.bottom);
    (u.uCenter.value as THREE.Vector2).set(cx, cy);
    (u.uHalf.value as THREE.Vector2).set((w / 2) * sx, (h / 2) * sy);

    // Lumière : tournée vers le pointeur au survol (position rapportée à la taille de la pilule)
    const light = r.light.copy(LIGHT);
    if (hover > 0.001) {
      const rx = THREE.MathUtils.clamp((pointer.x - cx) / (w / 2), -1.5, 1.5);
      const ry = THREE.MathUtils.clamp((pointer.y - cy) / (h / 2), -1.5, 1.5) - 0.9;
      light.lerp(toward.set(rx, ry).normalize(), THREE.MathUtils.clamp(hover, 0, 1)).normalize();
    }
    (u.uLight.value as THREE.Vector2).copy(light);
    (u.uPointer.value as THREE.Vector2).set(pointer.x, pointer.y);

    u.uBevel.value = Math.min(t.bevel, h / 2);
    u.uRefract.value = t.refraction;
    u.uDispersion.value = t.dispersion;
    u.uFrost.value = t.frost;
    u.uFrostBlur.value = t.frostBlur;
    srgb(t.glassColor, u.uGlass.value as THREE.Vector3);
    const tone = r.tone;
    const goal = GLASS_BY_COLOR[colorRuntime.key];
    // Première image : réglages du coloris pris tels quels (pas de fondu depuis le jaune)
    const toneRate = !r.toneReady || state.freeze || reduced ? Infinity : 6;
    r.toneReady = true;
    for (const key of ['tint', 'shade', 'bandMix', 'bandLift', 'glowWhite'] as const) {
      tone[key] = toneRate === Infinity ? goal[key] : THREE.MathUtils.damp(tone[key], goal[key], toneRate, dt);
    }
    srgb(colorRuntime.accent, u.uAccent.value as THREE.Vector3);
    const band = mixHex(colorRuntime.accent, colorRuntime.light, tone.bandMix, u.uBandColor.value as THREE.Vector3);
    band.lerp(WHITE, tone.bandLift);
    u.uTint.value = t.tint * tone.tint;
    u.uEdgeTint.value = t.edgeTint * tone.tint;
    u.uShade.value = tone.shade;
    u.uGlowWhite.value = tone.glowWhite;
    u.uRim.value = t.rim;
    u.uRimWidth.value = t.rimWidth;
    u.uBottomLight.value = t.bottomLight;
    u.uSpecular.value = t.specular;
    u.uSpecularLow.value = t.specularLow;
    u.uGlint.value = t.glint;
    u.uBand.value = t.band;
    u.uBandWidth.value = t.bandWidth;
    u.uHalo.value = t.halo;
    u.uHaloSpread.value = t.haloSpread;
    // Soulevé : ombre plus loin, plus floue, plus légère
    u.uShadow.value = t.shadow * (1 - 0.2 * hover);
    u.uShadowBlur.value = t.shadowBlur * (1 + 0.3 * hover);
    u.uShadowOffset.value = t.shadowOffset * (1 + 0.5 * hover);
    u.uHover.value = hover;
    u.uHoverGlow.value = t.hoverGlow;
    u.uHoverRim.value = t.hoverRim;
    u.uFocus.value = r.focus;
    u.uFocusGap.value = t.focusGap;
    u.uFocusWidth.value = t.focusWidth;
    srgb(FOCUS_INK, u.uFocusColor.value as THREE.Vector3);
    u.uFade.value = scrollRuntime.heroFade;

    // Le texte suit le verre (écrit seulement quand il change)
    const content = glassRuntime.content;
    const transform = `translate3d(0, ${(-lift).toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    if (content && transform !== r.transform) {
      content.style.transform = transform;
      r.transform = transform;
    }
  }, -1);

  return (
    <mesh ref={mesh} renderOrder={-999} frustumCulled={false} material={material}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
