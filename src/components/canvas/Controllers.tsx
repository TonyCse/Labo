import { useProgress } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import gsap from 'gsap';
import { useEffect, useRef } from 'react';
import type { Rgb } from 'culori/fn';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { createOklchMix, parseRgb, rgbToThree, shadeOklch, toHex, towards } from '@/lib/colors';
import { easeInOutCubic } from '@/lib/math';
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

/** Bascule clair / sombre : fondu du décor puis allumage du tube néon (scintillement). */
function ThemeController() {
  useEffect(() => {
    const dark = document.documentElement.dataset.theme === 'dark' || useLab.getState().theme === 'dark';
    flaskRuntime.theme = dark ? 1 : 0;
    flaskRuntime.neon = dark ? 1 : 0;
    let timeline: gsap.core.Timeline | null = null;
    const unsubscribe = useLab.subscribe(
      (s) => s.theme,
      (theme) => {
        timeline?.kill();
        const reduced = useLab.getState().reducedMotion;
        timeline = gsap.timeline();
        if (theme === 'dark') {
          timeline.to(flaskRuntime, { theme: 1, duration: reduced ? 0.25 : 1.1, ease: 'power2.inOut' }, 0);
          if (reduced) {
            timeline.to(flaskRuntime, { neon: 1, duration: 0.25 }, 0);
          } else {
            timeline.set(flaskRuntime, { neon: 0 }, 0);
            // Allumage d'un tube néon : deux ratés puis pleine intensité
            timeline.to(
              flaskRuntime,
              {
                keyframes: [
                  { neon: 1, duration: 0.05 },
                  { neon: 0.12, duration: 0.09 },
                  { neon: 0.85, duration: 0.05 },
                  { neon: 0.3, duration: 0.14 },
                  { neon: 1, duration: 0.3, ease: 'power2.out' },
                ],
              },
              0.55,
            );
          }
        } else {
          timeline.to(flaskRuntime, { neon: 0, duration: reduced ? 0.2 : 0.35, ease: 'power2.in' }, 0);
          timeline.to(flaskRuntime, { theme: 0, duration: reduced ? 0.25 : 1, ease: 'power2.inOut' }, 0.1);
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

/** Relaie la progression du chargement (drei) vers le loader DOM, sans importer three côté DOM. */
export function LoadingBridge() {
  const progress = useProgress((s) => s.progress);
  useEffect(() => {
    useLab.setState({ loadProgress: progress });
  }, [progress]);
  return null;
}

/** Monté une fois tout chargé : précompile les shaders puis signale que la scène est prête. */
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
      .then(() => (cancelled ? undefined : gl.compileAsync(scene, camera)))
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
    </>
  );
}
