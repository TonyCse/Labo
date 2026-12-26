'use client';

import { useThree } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import type * as THREE from 'three';
import { useBizarre } from '../store';
import { wordRuntime } from './wordRuntime';

// Arrivée de la scène : tout le contenu du canvas est dans un groupe caché (ReadyStage) jusqu'à ce que
// les shaders de l'accueil soient compilés en parallèle (SceneReady, monté avec la fiole une fois le
// modèle chargé : `compileAsync`, KHR_parallel_shader_compile, qui parcourt aussi les objets cachés) et
// que BIZARRE soit tracé (police chargée). Puis le groupe paraît, deux images passent et le canvas paraît
// en fondu court par-dessus l'affiche de l'arrivée (`html[data-bz-ready]`, `dom/ArrivalPoster.tsx`).
// Sans cela, le premier rendu de la fiole compilait ses programmes sur le fil principal (0,8 s de page
// figée, à la première visite : getProgramInfoLog attend la fin de la compilation). Le reste de la page
// (éclatement, tunnel, ballon, cartes : LaterStage) attend : compilé ensuite, une partie par temps libre,
// caché jusque-là (2026-12-26 : compilé avec l'accueil, il retardait son arrivée). Les passes du fluide,
// hors scène, se compilent à la première image (quelques dizaines de ms, canvas encore caché).

/** Au-delà, la scène paraît même si la compilation n'a pas répondu (ms). */
const READY_TIMEOUT = 8000;
/** BIZARRE attendu au plus (ms) : sa police peut ne jamais venir. */
const WORD_WAIT = 3000;
/** Fondu du canvas (ms) : `--bz-arrive` de bizarre.css ; le reste de la page se compile après. */
const ARRIVE_MS = 350;

/** Étapes de l'arrivée : accueil montré (`hero`), reste de la page compilé et montré (`later`). */
export const sceneStage = { hero: false, later: false };

const stage: { group: THREE.Group | null; later: THREE.Group | null } = { group: null, later: null };

function reveal() {
  if (stage.group) stage.group.visible = true;
  sceneStage.hero = true;
}

function revealLater() {
  if (stage.later) stage.later.visible = true;
  sceneStage.later = true;
}

function markReady() {
  reveal();
  if (useBizarre.getState().ready) return;
  useBizarre.setState({ ready: true });
  document.documentElement.setAttribute('data-bz-ready', '');
}

/**
 * Programmes compilés après l'arrivée, avant le reste de la page (variante complète de la fiole : celle de
 * l'arrivée, plus légère, la remplace une fois compilée). `object` n'a pas à être dans la scène.
 */
type Deferred = { object: THREE.Object3D; done: () => void };
const deferred = new Set<Deferred>();
let compileDeferred: ((d: Deferred) => void) | null = null;

/** Compile `object` après l'arrivée (temps libre), puis appelle `done`. Rend l'annulation. */
export function compileAfterArrival(object: THREE.Object3D, done: () => void) {
  const d = { object, done };
  deferred.add(d);
  compileDeferred?.(d);
  return () => {
    deferred.delete(d);
  };
}

const idle = (fn: () => void) => {
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 120 });
  else window.setTimeout(fn, 16);
};

/** Groupe de tout le contenu du canvas, caché jusqu'à la fin de la compilation. */
export function ReadyStage({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const g = group.current;
    if (!g) return;
    stage.group = g;
    if (!useBizarre.getState().ready) g.visible = false;
    const timeout = window.setTimeout(() => {
      markReady();
      revealLater();
    }, READY_TIMEOUT);
    return () => {
      window.clearTimeout(timeout);
      stage.group = null;
    };
  }, []);
  return <group ref={group}>{children}</group>;
}

/** Reste de la page (après l'accueil) : caché jusqu'à ce que ses programmes soient compilés. */
export function LaterStage({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    const g = group.current;
    if (!g) return;
    stage.later = g;
    g.visible = sceneStage.later;
    return () => {
      if (stage.later === g) stage.later = null;
    };
  }, []);
  return <group ref={group}>{children}</group>;
}

/** Résolue quand BIZARRE est tracé dans l'atlas (police chargée), au plus après WORD_WAIT. */
function wordDrawn() {
  return new Promise<void>((resolve) => {
    const start = performance.now();
    const check = () => {
      if (wordRuntime.texture || performance.now() - start > WORD_WAIT) resolve();
      else window.setTimeout(check, 16);
    };
    check();
  });
}

/**
 * Monté avec la fiole : compile l'accueil en parallèle, puis le montre ; ensuite le reste de la page. La
 * compilation part une image après le montage, d'un effet passif : en développement, StrictMode libère les
 * matériaux (fiole) en rejouant les effets passifs ; parti d'un effet de mise en page, l'image pouvait
 * passer avant ce rejeu, et la compilation interrogeait des programmes supprimés (« Program object
 * expected »).
 */
export function SceneReady() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    let cancelled = false;
    let frame = 0;
    let timer = 0;

    // Reste de la page : une partie par temps libre (la compilation part du fil principal), montré à la fin ;
    // avant lui, les programmes différés (fiole complète)
    const compileLater = () => {
      compileDeferred = (d) =>
        idle(() => {
          if (cancelled || !deferred.has(d)) return;
          gl.compileAsync(d.object, camera, scene)
            .catch(() => undefined)
            .then(() => {
              if (cancelled || !deferred.delete(d)) return;
              d.done();
            });
        });
      for (const d of deferred) compileDeferred(d);
      const later = stage.later;
      if (sceneStage.later) return;
      if (!later) {
        revealLater();
        return;
      }
      const queue = [...later.children];
      const pending: Promise<unknown>[] = [];
      const next = () => {
        if (cancelled) return;
        const part = queue.shift();
        if (part) {
          pending.push(gl.compileAsync(part, camera, scene).catch(() => undefined));
          idle(next);
          return;
        }
        Promise.all(pending).then(() => {
          if (!cancelled) revealLater();
        });
      };
      idle(next);
    };

    // Remonté après l'arrivée (fiole suspendue de nouveau) : seulement les programmes différés et le reste,
    // s'il n'a pas fini
    if (useBizarre.getState().ready) {
      timer = window.setTimeout(compileLater, ARRIVE_MS + 50);
      return () => {
        cancelled = true;
        compileDeferred = null;
        window.clearTimeout(timer);
      };
    }

    frame = requestAnimationFrame(() => {
      // Accueil : tout sauf le reste de la page (objets posés hors du groupe compris). Rechargée loin dans
      // la page (éclatement, tunnel, ballon) : tout d'emblée, le reste montré avec l'accueil
      const deep = window.scrollY > 2 * window.innerHeight;
      if (deep) revealLater();
      const root = stage.group;
      const parts = [
        ...scene.children.filter((o) => o !== root),
        ...(root ? root.children.filter((o) => deep || o !== stage.later) : []),
      ];
      Promise.all(parts.map((o) => gl.compileAsync(o, camera, scene).catch(() => undefined)))
        .then(wordDrawn)
        .then(() => {
          if (cancelled) return;
          reveal();
          // Deux images rendues (textures envoyées, poses posées) avant le fondu
          frame = requestAnimationFrame(() => {
            frame = requestAnimationFrame(() => {
              markReady();
              timer = window.setTimeout(compileLater, ARRIVE_MS + 50);
            });
          });
        });
    });
    return () => {
      cancelled = true;
      compileDeferred = null;
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [gl, scene, camera]);

  return null;
}
