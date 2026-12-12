import { useProgress } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import { useEffect, useRef } from 'react';
import type { Rgb } from 'culori/fn';
import * as THREE from 'three';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { departFactor, smoothstep } from '@/components/tunnel/tunnelTimeline';
import { universeRuntime } from '@/components/universe/universeRuntime';
import {
  cardsRevealFactor,
  contactFactor,
  revealFactor,
  rushFactor,
  spaceAmount,
  whiteoutFactor,
} from '@/components/universe/universeTimeline';
import { createOklchMix, parseRgb, rgbToThree, shadeOklch, toHex, towards } from '@/lib/colors';
import { setJourneyWeights } from '@/lib/journey';
import { easeInOutCubic } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { sceneHoldsReleased } from './readiness';

/** Écrit la couleur du liquide et ses dérivées (profonde, claire, pastel pour l'aurora). */
function applyLiquidColor(rgb: Rgb) {
  rgbToThree(rgb, flaskRuntime.color);
  rgbToThree(shadeOklch(rgb, -0.14, 0.02), flaskRuntime.colorDeep);
  rgbToThree(shadeOklch(rgb, 0.07, 0), flaskRuntime.colorLight);
  rgbToThree(towards(rgb, '#ffffff', 0.55), flaskRuntime.colorPastel);
}

/** Transitions de couleur du liquide en OKLCH (≈ 1,2 s), interruptibles. */
function LiquidColorController() {
  const transition = useRef<{
    current: Rgb;
    mix: ((t: number) => Rgb) | null;
    target: string;
    elapsed: number;
  } | null>(null);

  useEffect(() => {
    const initial = parseRgb(useLab.getState().targetColor);
    applyLiquidColor(initial);
    transition.current = { current: initial, mix: null, target: useLab.getState().targetColor, elapsed: 0 };
    return useLab.subscribe(
      (s) => s.targetColor,
      (target) => {
        const state = transition.current;
        if (!state) return;
        state.mix = createOklchMix(state.current, target);
        state.target = target;
        state.elapsed = 0;
      },
    );
  }, []);

  useFrame((_, delta) => {
    const state = transition.current;
    if (!state?.mix) return;
    const duration = useTuning.getState().liquid.colorDuration;
    state.elapsed += delta;
    const k = Math.min(state.elapsed / Math.max(duration, 0.01), 1);
    state.current = state.mix(easeInOutCubic(k));
    applyLiquidColor(state.current);
    if (k >= 1) {
      state.mix = null;
      useLab.setState({ liquidColor: toHex(state.current) });
    }
  }, -4);

  return null;
}

/** Bascule clair / sombre choisie : fondu du décor puis allumage du tube néon (scintillement). */
function ThemeController() {
  useEffect(() => {
    const dark = document.documentElement.dataset.theme === 'dark' || useLab.getState().theme === 'dark';
    flaskRuntime.userTheme = dark ? 1 : 0;
    flaskRuntime.userNeon = dark ? 1 : 0;
    let timeline: gsap.core.Timeline | null = null;
    const unsubscribe = useLab.subscribe(
      (s) => s.theme,
      (theme) => {
        timeline?.kill();
        const reduced = useLab.getState().reducedMotion;
        timeline = gsap.timeline();
        if (theme === 'dark') {
          timeline.to(flaskRuntime, { userTheme: 1, duration: reduced ? 0.25 : 1.1, ease: 'power2.inOut' }, 0);
          if (reduced) {
            timeline.to(flaskRuntime, { userNeon: 1, duration: 0.25 }, 0);
          } else {
            timeline.set(flaskRuntime, { userNeon: 0 }, 0);
            // Allumage d'un tube néon : deux ratés puis pleine intensité
            timeline.to(
              flaskRuntime,
              {
                keyframes: [
                  { userNeon: 1, duration: 0.05 },
                  { userNeon: 0.12, duration: 0.09 },
                  { userNeon: 0.85, duration: 0.05 },
                  { userNeon: 0.3, duration: 0.14 },
                  { userNeon: 1, duration: 0.3, ease: 'power2.out' },
                ],
              },
              0.55,
            );
          }
        } else {
          timeline.to(flaskRuntime, { userNeon: 0, duration: reduced ? 0.2 : 0.35, ease: 'power2.in' }, 0);
          timeline.to(flaskRuntime, { userTheme: 0, duration: reduced ? 0.25 : 1, ease: 'power2.inOut' }, 0.1);
        }
      },
    );
    return () => {
      unsubscribe();
      timeline?.kill();
    };
  }, []);
  return null;
}

/**
 * Thème effectif : choix de l'utilisateur, forcé vers le sombre dans l'espace du tunnel
 * (ciel nocturne, étoiles, néon et bloom même en mode clair) jusqu'au passage de la lumière.
 * Écrit aussi les facteurs de la fin du parcours et les poids des univers (lib/journey.ts). Avant
 * tout lecteur du thème.
 */
function SpaceController() {
  useFrame(() => {
    const { tunnel, universe, cards, contact } = scrollRuntime;
    const space = spaceAmount(tunnel, universe);
    flaskRuntime.space = space;
    flaskRuntime.depart = departFactor(tunnel);
    universeRuntime.rush = rushFactor(universe);
    universeRuntime.whiteout = whiteoutFactor(universe);
    universeRuntime.reveal = revealFactor(universe);
    universeRuntime.cards = cardsRevealFactor(cards);
    universeRuntime.contact = contactFactor(contact);
    setJourneyWeights(space, universeRuntime.reveal, universeRuntime.cards);
    flaskRuntime.theme = Math.max(flaskRuntime.userTheme, space);
    flaskRuntime.neon = Math.max(flaskRuntime.userNeon, smoothstep(space, 0.45, 1));
  }, -9);
  return null;
}

/** Relaie la progression du chargement (drei) vers le loader DOM, sans importer three côté DOM. */
export function LoadingBridge() {
  const progress = useProgress((s) => s.progress);
  useEffect(() => {
    useLab.setState({ loadProgress: progress });
  }, [progress]);
  return null;
}

/** Monté une fois tout chargé : précompile les shaders puis signale que la scène est prête. */
/**
 * Précompile les shaders de la scène. Contenus cachés au départ (explosion, tunnel, variante du
 * contact) : rendus visibles le temps de collecter leurs matériaux, sinon compileAsync les ignore
 * et ils compileraient en pleine transition.
 */
export function precompileScene(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
  const hidden: THREE.Object3D[] = [];
  scene.traverse((object) => {
    if (object.userData.precompile && !object.visible) {
      object.visible = true;
      hidden.push(object);
    }
  });
  // La scène se dessine toujours dans les cibles linéaires du composer : compiler pour une cible
  // (sortie linéaire), sinon chaque programme est refait à son premier vrai rendu (sortie sRGB de
  // l'écran) et un contenu caché au départ recompile en pleine transition. Les programmes sont
  // créés pendant l'appel synchrone : la cible est rendue aussitôt après.
  const previous = gl.getRenderTarget();
  gl.setRenderTarget(compileTarget());
  const done = gl.compileAsync(scene, camera);
  gl.setRenderTarget(previous);
  hidden.forEach((object) => (object.visible = false));
  return done;
}

let linearTarget: THREE.WebGLRenderTarget | null = null;
/** Cible linéaire minuscule, seulement pour fixer l'espace de sortie des programmes compilés. */
function compileTarget() {
  return (linearTarget ??= new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: true }));
}

export function SceneReady() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    let cancelled = false;
    let frame = 0;
    // Développement : scène inspectable depuis la console et les scripts de capture
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { __three: { gl, scene, camera } });
    sceneHoldsReleased()
      .then(() => (cancelled ? undefined : precompileScene(gl, scene, camera)))
      .catch(() => undefined)
      .then(() => {
        if (cancelled) return;
        // Deux frames de marge : les FBO et la caméra sont en place avant le fondu du loader
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => {
            if (!cancelled) useLab.setState({ ready: true, loadProgress: 100 });
          });
        });
      });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [gl, scene, camera]);
  return null;
}

export function Controllers() {
  return (
    <>
      <LiquidColorController />
      <ThemeController />
      <SpaceController />
    </>
  );
}
