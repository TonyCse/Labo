'use client';

import { PerformanceMonitor } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { lazy, Suspense } from 'react';
import * as THREE from 'three';
import { Aurora } from '@/components/background/Aurora';
import { CausticShadow } from '@/components/background/CausticShadow';
import { ShatterSmoke } from '@/components/background/ShatterSmoke';
import { Stars } from '@/components/background/Stars';
import { ManifestoWords } from '@/components/words/ManifestoWords';
import { ContactStage } from '@/components/contact/ContactStage';
import { Flask } from '@/components/flask/Flask';
import { Shatter } from '@/components/flask/Shatter';
import { PourStream } from '@/components/flask/PourStream';
import { GalaxySky } from '@/components/tunnel/GalaxySky';
import { GalaxyTunnel } from '@/components/tunnel/GalaxyTunnel';
import { preloadFlaskModel } from '@/components/flask/FlaskModel';
import { PALETTE, QUALITY_PRESETS } from '@/config/experience';
import { lowerTier } from '@/lib/quality';
import { useLab } from '@/store/useLab';
import { Controllers, LoadingBridge, SceneReady } from './Controllers';
import { Effects } from './Effects';
import { Stage } from './Stage';

const DebugPerf = lazy(() => import('./DebugPerf'));

preloadFlaskModel();

/** Baisse de qualité seulement (pas d'oscillation) quand le framerate s'effondre. */
function onDecline() {
  const { quality } = useLab.getState();
  if (quality !== 'low') useLab.setState({ quality: lowerTier(quality) });
}

/** Le canvas unique de l'expérience (client uniquement, chargé par next/dynamic). */
export default function Experience() {
  const quality = useLab((s) => s.quality);
  const debug = useLab((s) => s.debug);
  const preset = QUALITY_PRESETS[quality];

  return (
    <Canvas
      flat
      dpr={preset.dpr}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance', stencil: false }}
      camera={{ fov: 30, near: 0.1, far: 80, position: [0, 0, 6.6] }}
      eventSource={document.body}
      eventPrefix="client"
      onCreated={({ gl }) => gl.setClearColor(new THREE.Color(PALETTE.paper), 1)}
    >
      <PerformanceMonitor onDecline={onDecline} flipflops={2} />
      <Suspense fallback={null}>
        <Stage />
        <Aurora />
        <Stars />
        <ManifestoWords />
        <Flask />
        <Shatter />
        <PourStream />
        <CausticShadow />
        <GalaxySky />
        <GalaxyTunnel />
        <ShatterSmoke />
        <ContactStage />
        <Controllers />
        <SceneReady />
      </Suspense>
      <LoadingBridge />
      <Effects />
      {debug && (
        <Suspense fallback={null}>
          <DebugPerf />
        </Suspense>
      )}
    </Canvas>
  );
}
