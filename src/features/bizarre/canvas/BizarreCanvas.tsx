'use client';

import { Canvas } from '@react-three/fiber';
import { CAMERA, PAGE_BG } from '../config';
import { BizarreWord } from './BizarreWord';
import { DotField } from './DotField';
import { GlassButton } from './GlassButton';

// Canvas unique de /bizarre (fixe, sous le DOM). `flat` : pas de tone mapping, le blanc #FEFEFE et
// le noir du mot sortent exacts.

export default function BizarreCanvas() {
  return (
    <div className="bz-canvas" aria-hidden="true">
      <Canvas
        flat
        dpr={[1, 2]}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        camera={{ fov: CAMERA.fov, near: 0.1, far: 100, position: [0, 0, CAMERA.z] }}
      >
        <color attach="background" args={[PAGE_BG]} />
        <DotField />
        <GlassButton />
        <BizarreWord />
      </Canvas>
    </div>
  );
}
