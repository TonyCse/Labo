'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { FluidSolver } from '@/components/background/fluid';
import { BZ_QUALITY, PAGE_BG, REF } from '../config';
import { HALFTONE_ALPHABET, HALFTONE_MAPS, HALFTONE_OFFSET, HALFTONE_PITCH } from '../halftone.constants';
import { clusterAnchors, heroLayout } from '../layout';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { CLUSTER_COUNT, DOT_FS, DOT_VS, RADIUS_SCALE } from './dotShader';

// Fond de /bizarre : grille de points, amas de trame relevés sur la maquette qui respirent, dérivent
// et scintillent, traînée du curseur (fluide de l'accueil réutilisé tel quel, en mode « décalage »).
// Au repos, à t = 0, l'image est celle de la maquette : toutes les animations partent de zéro.

const NO_DYE = new THREE.Color(0, 0, 0);
/** Écart entre deux touches le long du geste (px) : la traînée reste continue. */
const SPLAT_SPACING = 8;

/** Pointeur en px CSS, relevé sur window (le DOM de la page passe par-dessus le canvas). */
const pointer = { x: 0, y: 0, moved: false, seen: false };

/** Carte des amas : un octet par case de la grille de la maquette (rayon × RADIUS_SCALE). */
function createHalftoneMap() {
  const cols = Math.ceil((REF.width - HALFTONE_OFFSET[0]) / HALFTONE_PITCH) + 2;
  const rows = Math.ceil((REF.height - HALFTONE_OFFSET[1]) / HALFTONE_PITCH) + 2;
  const data = new Uint8Array(cols * rows);
  for (const map of HALFTONE_MAPS) {
    map.rows.forEach((line, j) => {
      for (let i = 0; i < line.length; i++) {
        const radius = HALFTONE_ALPHABET.indexOf(line[i]) / 10;
        data[(map.row + j) * cols + map.col + i] = Math.min(255, Math.round(radius * RADIUS_SCALE));
      }
    });
  }
  const texture = new THREE.DataTexture(data, cols, rows, THREE.RedFormat, THREE.UnsignedByteType);
  texture.unpackAlignment = 1;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

/** Cadre d'un amas dans la maquette (px) : ses cases, marge vide comprise. */
const CLUSTER_BOXES = HALFTONE_MAPS.map(
  (map) =>
    new THREE.Vector4(
      HALFTONE_OFFSET[0] + (map.col - 0.5) * HALFTONE_PITCH,
      HALFTONE_OFFSET[1] + (map.row - 0.5) * HALFTONE_PITCH,
      HALFTONE_OFFSET[0] + (map.col + map.rows[0].length - 0.5) * HALFTONE_PITCH,
      HALFTONE_OFFSET[1] + (map.row + map.rows.length - 0.5) * HALFTONE_PITCH,
    ),
);

/** Valeurs sRGB brutes d'un `#rrggbb` : le shader mélange en sRGB puis convertit. */
function srgb(hex: string, target: THREE.Vector3) {
  const n = parseInt(hex.slice(1, 7), 16);
  return target.set(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

export function DotField() {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const quality = useBizarre((s) => s.quality);

  const halftone = useMemo(() => createHalftoneMap(), []);
  useEffect(() => () => halftone.dispose(), [halftone]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: DOT_VS,
        fragmentShader: DOT_FS,
        uniforms: {
          uView: { value: new THREE.Vector2(1, 1) },
          uPitch: { value: 18 },
          uGridOffset: { value: new THREE.Vector2() },
          uBaseRadius: { value: 1 },
          uMap: { value: halftone },
          uMapSize: { value: new THREE.Vector2(halftone.image.width, halftone.image.height) },
          uMapPitch: { value: HALFTONE_PITCH },
          uMapOffset: { value: new THREE.Vector2(...HALFTONE_OFFSET) },
          uCluster: { value: Array.from({ length: CLUSTER_COUNT }, () => new THREE.Vector4()) },
          uClusterRef: { value: HALFTONE_MAPS.map((map) => new THREE.Vector2(map.x, map.y)) },
          uClusterBox: { value: CLUSTER_BOXES },
          uDotScale: { value: 1 },
          uShimmer: { value: 0 },
          uTime: { value: 0 },
          uPaper: { value: new THREE.Vector3() },
          uBase: { value: new THREE.Vector3() },
          uInk: { value: new THREE.Vector3() },
          uShowDots: { value: 1 },
          uFluid: { value: null as THREE.Texture | null },
          uFluidOn: { value: 0 },
          uStir: { value: 0 },
          uTrailGain: { value: 1 },
          uTrailMax: { value: 3 },
          uTrailInk: { value: 1 },
          uTrailBreakup: { value: 0 },
        },
        depthTest: false,
        depthWrite: false,
      }),
    [halftone],
  );
  useEffect(() => () => material.dispose(), [material]);

  // Fluide : passes compilées à la première image (jamais au montage, cf. StrictMode)
  const solver = useMemo(() => new FluidSolver(), []);
  useEffect(() => () => solver.dispose(), [solver]);
  const run = useRef({ ready: false, idle: Infinity, time: 0, lastX: 0, lastY: 0 });
  // Centres des amas, recalculés quand la taille de l'écran ou l'échelle change
  const anchorCache = useRef({ key: '', anchors: [] as { x: number; y: number }[] });
  const force = useMemo(() => new THREE.Vector2(), []);
  const point = useMemo(() => new THREE.Vector2(), []);

  useEffect(() => {
    const q = BZ_QUALITY[quality];
    solver.resize(size.width / Math.max(size.height, 1), q.sim, q.dye);
    run.current.ready = false;
  }, [size, quality, solver]);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.moved = true;
    };
    const onLeave = () => {
      pointer.seen = false;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onMove);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  useFrame((_, delta) => {
    const tuning = useBizarreTuning.getState();
    const state = useBizarre.getState();
    const { dots, clusters, trail } = tuning;
    const u = material.uniforms;
    const animate = !state.freeze && !state.reducedMotion;
    const r = run.current;
    // Figé ou mouvement réduit : état de repos (t = 0), celui de la maquette
    r.time = animate ? r.time + Math.min(delta, 0.1) : 0;
    const t = r.time;

    const width = size.width;
    const height = size.height;
    (u.uView.value as THREE.Vector2).set(width, height);
    u.uPitch.value = dots.pitch;
    (u.uGridOffset.value as THREE.Vector2).set(dots.offsetX, dots.offsetY);
    u.uBaseRadius.value = dots.baseRadius;
    srgb(PAGE_BG, u.uPaper.value as THREE.Vector3);
    srgb(dots.baseColor, u.uBase.value as THREE.Vector3);
    srgb(dots.inkColor, u.uInk.value as THREE.Vector3);
    u.uShowDots.value = isPartVisible(state.focus, 'fond') ? 1 : 0;

    // Amas : centres selon la composition, taille selon le plus petit rapport à la maquette
    const sx = width / REF.width;
    const sy = height / REF.height;
    const scale = THREE.MathUtils.clamp(Math.min(sx, sy), clusters.minScale, 1.6) * clusters.size;
    const cache = anchorCache.current;
    const key = `${width}x${height}x${scale}`;
    if (cache.key !== key) {
      cache.key = key;
      cache.anchors = clusterAnchors(heroLayout(width, height), width, height, scale);
    }
    const anchors = cache.anchors;
    const driftW = (Math.PI * 2) / Math.max(clusters.driftPeriod, 0.1);
    const breathW = (Math.PI * 2) / Math.max(clusters.breathPeriod, 0.1);
    HALFTONE_MAPS.forEach((_, i) => {
      const phase = i * 2.3 + 0.4;
      // Décalages nuls à t = 0 : sin(wt + phi) - sin(phi)
      const dx = (Math.sin(driftW * t + phase) - Math.sin(phase)) * clusters.drift;
      const dy = (Math.sin(driftW * 0.77 * t + phase * 1.7) - Math.sin(phase * 1.7)) * clusters.drift * 0.7;
      const breath = 1 + (Math.sin(breathW * t + phase * 0.6) - Math.sin(phase * 0.6)) * clusters.breath;
      (u.uCluster.value as THREE.Vector4[])[i].set(anchors[i].x + dx, anchors[i].y + dy, scale * breath, i * 1.7);
    });
    u.uDotScale.value = clusters.dotScale;
    u.uShimmer.value = clusters.shimmer;
    u.uTime.value = t / Math.max(clusters.shimmerPeriod, 0.1);

    // Traînée : le pointeur dépose densité et courant le long de son trajet
    const fluidOn = trail.enabled && BZ_QUALITY[state.quality].fluid && animate;
    if (!fluidOn) {
      u.uFluidOn.value = 0;
      pointer.seen = false;
      r.ready = false;
      return;
    }
    if (!r.ready) {
      r.ready = true;
      solver.precompile(gl);
      solver.clear(gl);
      r.idle = Infinity;
    }
    const dt = Math.min(delta, 1 / 30);
    if (pointer.moved) {
      pointer.moved = false;
      if (pointer.seen && dt > 0) {
        const mx = pointer.x - r.lastX;
        const my = pointer.y - r.lastY;
        const length = Math.hypot(mx, my);
        if (length > 0.5 && length < Math.max(width, height) * 0.4) {
          const steps = Math.max(1, Math.ceil(length / SPLAT_SPACING));
          const aspect = width / Math.max(height, 1);
          // Rayon de la touche en px (e^-1), pour répartir courant et densité le long du trajet
          const radiusPx = Math.sqrt((trail.radius / 100) * Math.max(aspect, 1)) * height;
          const share = length / steps / (1.77 * Math.max(radiusPx, 1));
          const vx = mx / width / dt / solver.simTexel.x;
          const vy = -my / height / dt / solver.simTexel.y;
          force.set(vx * trail.force * share, vy * trail.force * share);
          const amount = (trail.emit * length) / steps / 100;
          for (let k = 1; k <= steps; k++) {
            const f = k / steps;
            point.set((r.lastX + mx * f) / width, 1 - (r.lastY + my * f) / height);
            solver.splat(gl, point, force, NO_DYE, amount, trail.radius);
          }
          r.idle = 0;
        }
      }
      pointer.seen = true;
      r.lastX = pointer.x;
      r.lastY = pointer.y;
    }
    r.idle += dt;
    if (r.idle < trail.idle) {
      solver.step(gl, {
        dt,
        curl: trail.curl,
        iterations: BZ_QUALITY[state.quality].iterations,
        velocityDissipation: trail.velocityDissipation,
        dyeDissipation: trail.dissipation,
        dyeMode: 'offset',
      });
    }
    u.uFluid.value = solver.dye.read.texture;
    u.uFluidOn.value = r.idle < Infinity ? 1 : 0;
    u.uStir.value = trail.stir;
    u.uTrailGain.value = trail.gain;
    u.uTrailMax.value = trail.maxRadius;
    u.uTrailInk.value = trail.ink;
    u.uTrailBreakup.value = trail.breakup;
  }, -2);

  return (
    <mesh renderOrder={-1000} frustumCulled={false} material={material}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
