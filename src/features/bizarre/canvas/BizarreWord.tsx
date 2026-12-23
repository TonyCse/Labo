import { useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { WORD } from '../config';
import { heroLayout } from '../layout';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { worldPerPixel } from './viewMap';
import { wordRuntime } from './wordRuntime';
import { drawWord } from './wordTexture';

// Mot géant BIZARRE : plan texturé derrière la fiole (dans la scène, donc réfracté par le verre).
// Texture régénérée au redimensionnement, net à toutes les tailles.

export function BizarreWord() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const visible = useBizarre((s) => isPartVisible(s.focus, 'typo'));
  const mesh = useRef<THREE.Mesh>(null);
  const [fontReady, setFontReady] = useState(false);

  const { texture, material } = useMemo(() => {
    const texture = new THREE.CanvasTexture(document.createElement('canvas'));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    return { texture, material };
  }, []);
  useEffect(
    () => () => {
      texture.dispose();
      material.dispose();
    },
    [texture, material],
  );

  useEffect(() => {
    let alive = true;
    document.fonts
      .load(`${WORD.weight} 100px ${WORD.family}`, WORD.text)
      .catch(() => [])
      .then(() => {
        if (alive) setFontReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const target = mesh.current;
    if (!fontReady || !target) return;
    const layout = heroLayout(size.width, size.height);
    const place = drawWord(texture.image as HTMLCanvasElement, layout, Math.min(dpr, WORD.maxDpr));
    // Taille du canvas changée : la texture GPU (stockage immuable) doit être recréée
    texture.dispose();
    texture.needsUpdate = true;
    wordRuntime.texture = texture;
    wordRuntime.rect = { ...place };
    const k = worldPerPixel(size.height, WORD.depth);
    target.scale.set(place.width * k, place.height * k, 1);
    target.position.set(
      (place.left + place.width / 2 - size.width / 2) * k,
      (size.height / 2 - (place.top + place.height / 2)) * k,
      WORD.depth,
    );
  }, [fontReady, size, dpr, texture]);

  useEffect(() => {
    wordRuntime.visible = visible && fontReady;
  }, [visible, fontReady]);
  useEffect(
    () => () => {
      wordRuntime.visible = false;
      wordRuntime.texture = null;
    },
    [],
  );

  return (
    <mesh ref={mesh} material={material} visible={visible && fontReady} renderOrder={-1}>
      <planeGeometry args={[1, 1]} />
    </mesh>
  );
}
