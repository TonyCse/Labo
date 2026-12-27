'use client';

import { PerformanceMonitor } from '@react-three/drei';
import { addEffect, Canvas } from '@react-three/fiber';
import { Suspense, useEffect } from 'react';
import { lowerTier } from '@/lib/quality';
import { BZ_QUALITY, CAMERA, PAGE_BG } from '../config';
import { BizarreFlask } from '../flask/BizarreFlask';
import { FlaskBubbles } from '../flask/FlaskBubbles';
import { FlaskGround } from '../flask/FlaskGround';
import { stepScroll } from '../scroll';
import { useBizarre } from '../store';
import { Balloon } from './Balloon';
import { Astre } from './Astre';
import { BizarreWords } from './BizarreWords';
import { BurstScene } from './BurstScene';
import { Cards } from './Cards';
import { DotField } from './DotField';
import { GlassButton } from './GlassButton';
import { GlassLayer } from './glassLayer/GlassLayer';
import { Portal } from './Portal';
import { LaterStage, ReadyStage, SceneReady } from './SceneReady';

// Canvas unique de /bizarre (fixe, sous le DOM). `flat` : pas de tone mapping, le blanc #FEFEFE et
// le noir du mot sortent exacts. Le rendu passe par GlassLayer (priorité 1) : la scène droit à l'écran,
// ou, quand des gouttes de verre la réfractent (formule), dans une cible puis à l'écran avec le verre.

/**
 * Images trop lentes (plus de 3 mesures sur 4 sous 40 i/s, sur 2,5 s) : qualité baissée d'un cran,
 * jamais remontée (pas d'oscillation). Mesuré une fois la scène prête seulement : le chargement et la
 * pause de compilation compteraient comme des images lentes.
 */
function onDecline() {
  const { quality } = useBizarre.getState();
  if (quality !== 'low') useBizarre.setState({ quality: lowerTier(quality) });
}

export default function BizarreCanvas() {
  const quality = useBizarre((s) => s.quality);
  const ready = useBizarre((s) => s.ready);
  // Défilement calculé avant les useFrame de l'image (même pas que la boucle du DOM : en phase)
  useEffect(() => addEffect(stepScroll), []);
  return (
    <div className="bz-canvas" aria-hidden="true">
      <Canvas
        flat
        dpr={BZ_QUALITY[quality].dpr}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        camera={{ fov: CAMERA.fov, near: 0.1, far: 100, position: [0, 0, CAMERA.z] }}
      >
        <color attach="background" args={[PAGE_BG]} />
        {ready && <PerformanceMonitor onDecline={onDecline} flipflops={2} />}
        <ReadyStage>
          <DotField />
          <GlassButton />
          <Astre />
          <BizarreWords />
          <FlaskGround />
          {/* Reste de la page : compilé après l'arrivée de l'accueil (même ordre de montage qu'avant) */}
          <LaterStage>
            <BurstScene />
            <Portal />
            <Balloon />
            <Cards />
          </LaterStage>
          <Suspense fallback={null}>
            <BizarreFlask />
            <FlaskBubbles />
            <SceneReady />
          </Suspense>
        </ReadyStage>
        <GlassLayer />
      </Canvas>
    </div>
  );
}
