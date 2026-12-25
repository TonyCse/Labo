'use client';

import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type * as THREE from 'three';
import { useBizarre } from '../store';

// Arrivée de la scène : tout le contenu du canvas est dans un groupe caché (ReadyStage) jusqu'à ce que
// ses shaders soient compilés en parallèle (SceneReady, monté avec la fiole une fois le modèle chargé :
// `compileAsync`, KHR_parallel_shader_compile, qui parcourt aussi les objets cachés). Puis le groupe
// paraît, deux images passent et le canvas paraît en fondu (`html[data-bz-ready]`). Sans cela, le
// premier rendu de la fiole compilait ses programmes sur le fil principal (0,8 s de page figée, à la
// première visite : getProgramInfoLog attend la fin de la compilation). Les passes du fluide, hors
// scène, se compilent à la première image (quelques dizaines de ms, canvas encore caché).

/** Au-delà, la scène paraît même si la compilation n'a pas répondu (ms). */
const READY_TIMEOUT = 8000;

const stage: { group: THREE.Group | null } = { group: null };

function reveal() {
  if (stage.group) stage.group.visible = true;
}

function markReady() {
  reveal();
  if (useBizarre.getState().ready) return;
  useBizarre.setState({ ready: true });
  document.documentElement.setAttribute('data-bz-ready', '');
}

/** Groupe de tout le contenu du canvas, caché jusqu'à la fin de la compilation. */
export function ReadyStage({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const g = group.current;
    if (!g) return;
    stage.group = g;
    if (!useBizarre.getState().ready) g.visible = false;
    const timeout = window.setTimeout(markReady, READY_TIMEOUT);
    return () => {
      window.clearTimeout(timeout);
      stage.group = null;
    };
  }, []);
  return <group ref={group}>{children}</group>;
}

/**
 * Monté avec la fiole : compile toute la scène en parallèle, puis la montre. La compilation part une
 * image après le montage, d'un effet passif : en développement, StrictMode libère les matériaux (fiole)
 * en rejouant les effets passifs ; parti d'un effet de mise en page, l'image pouvait passer avant ce
 * rejeu, et la compilation interrogeait des programmes supprimés (« Program object expected »).
 */
export function SceneReady() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    if (useBizarre.getState().ready) return;
    let cancelled = false;
    let frame = requestAnimationFrame(() => {
      gl.compileAsync(scene, camera)
        .catch(() => undefined)
        .then(() => {
          if (cancelled) return;
          reveal();
          // Deux images rendues (textures envoyées, poses posées) avant le fondu
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(markReady);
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
