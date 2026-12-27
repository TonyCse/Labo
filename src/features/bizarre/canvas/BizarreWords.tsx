import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { MANIFESTO_WORDS, WORD } from '../config';
import { heroLayout } from '../layout';
import { isPartVisible } from '../params';
import { measureScroll, scrollRuntime } from '../scroll';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { backgroundUniforms, WORD_TONE_GLSL } from './backgroundGlsl';
import { worldPerPixel } from './viewMap';
import { wordRuntime } from './wordRuntime';
import { drawWordAtlas, type WordAtlas } from './wordTexture';

// Mots géants, BIZARRE puis le manifeste : plans texturés derrière la fiole (dans la scène, donc vus
// au travers du verre), une case de l'atlas chacun (régénéré au redimensionnement, net à toutes les
// tailles). Placés selon le défilement (`scrollRuntime`) ; les deux à l'écran sont publiés pour la
// fiole (`wordRuntime.slots`).

const TEXTS = [WORD.text, ...MANIFESTO_WORDS.map((w) => w.text)];

const WORD_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Comme un MeshBasicMaterial texture : texel (sRGB decode par le GPU), puis sortie sRGB ; en mode sombre,
// le degrade refait du papier sombre a l'encre claire (wordTone, en sRGB)
const WORD_FS = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uUv;
uniform vec3 uPaper;
uniform float uThemeDark;
uniform vec3 uWordInk;
varying vec2 vUv;
${WORD_TONE_GLSL}
vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}
void main() {
  vec4 t = texture2D(uMap, uUv.xy + vUv * uUv.zw);
  if (uThemeDark > 0.0) t.rgb = toLinear(wordTone(toSrgb(t.rgb)));
  gl_FragColor = t;
  #include <colorspace_fragment>
}`;

export function BizarreWords() {
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const gl = useThree((s) => s.gl);
  const visible = useBizarre((s) => isPartVisible(s.focus, 'typo'));
  const maxWidth = useBizarreTuning((s) => s.manifesto.maxWidth);
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const atlas = useRef<WordAtlas | null>(null);
  const [fontReady, setFontReady] = useState(false);

  const { texture, materials } = useMemo(() => {
    const texture = new THREE.CanvasTexture(document.createElement('canvas'));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    const materials = TEXTS.map(
      () =>
        new THREE.ShaderMaterial({
          vertexShader: WORD_VS,
          fragmentShader: WORD_FS,
          uniforms: {
            uMap: { value: texture },
            uUv: { value: new THREE.Vector4(0, 0, 1, 1) },
            // Mode sombre : objets partagés du fond (écrits par DotField)
            uPaper: backgroundUniforms.uPaper,
            uThemeDark: backgroundUniforms.uThemeDark,
            uWordInk: backgroundUniforms.uWordInk,
          },
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        }),
    );
    return { texture, materials };
  }, []);
  useEffect(
    () => () => {
      texture.dispose();
      for (const material of materials) material.dispose();
    },
    [texture, materials],
  );

  useEffect(() => {
    let alive = true;
    document.fonts
      .load(`${WORD.weight} 100px ${WORD.family}`, TEXTS.join(''))
      .catch(() => [])
      .then(() => {
        if (alive) setFontReady(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!fontReady) return;
    measureScroll();
    const layout = heroLayout(size.width, scrollRuntime.compose || size.height);
    const result = drawWordAtlas(
      texture.image as HTMLCanvasElement,
      TEXTS,
      layout,
      size.width,
      maxWidth,
      Math.min(dpr, WORD.maxDpr),
      gl.capabilities.maxTextureSize,
    );
    // Taille du canvas changée : la texture GPU (stockage immuable) doit être recréée ; envoyée
    // tout de suite (sinon à la première image où elle sert)
    texture.dispose();
    texture.needsUpdate = true;
    gl.initTexture(texture);
    result.words.forEach((w, i) => (materials[i].uniforms.uUv.value as THREE.Vector4).set(w.uv.x, w.uv.y, w.uv.w, w.uv.h));
    atlas.current = result;
    wordRuntime.texture = texture;
  }, [fontReady, size, dpr, maxWidth, texture, materials, gl]);

  useEffect(
    () => () => {
      wordRuntime.texture = null;
      for (const s of wordRuntime.slots) s.on = false;
    },
    [],
  );

  useFrame(() => {
    const a = atlas.current;
    const k = worldPerPixel(size.height, WORD.depth);
    let used = 0;
    for (const s of wordRuntime.slots) s.on = false;
    TEXTS.forEach((_, i) => {
      const mesh = meshes.current[i];
      if (!mesh) return;
      const place = a?.words[i];
      const word = scrollRuntime.words[i];
      const shown = !!place && visible && fontReady && word.visible;
      mesh.visible = shown;
      if (!place || !shown) return;
      const top = place.top + word.shift;
      mesh.scale.set(place.width * k, place.height * k, 1);
      mesh.position.set((place.left + place.width / 2 - size.width / 2) * k, (size.height / 2 - (top + place.height / 2)) * k, WORD.depth);
      // Les deux premiers mots à l'écran, relus par la fiole
      if (used < wordRuntime.slots.length) {
        const s = wordRuntime.slots[used++];
        s.on = true;
        s.rect.left = place.left;
        s.rect.top = top;
        s.rect.width = place.width;
        s.rect.height = place.height;
        Object.assign(s.uv, place.uv);
      }
    });
  }, -1.8);

  return (
    <>
      {TEXTS.map((text, i) => (
        <mesh
          key={text}
          ref={(mesh) => {
            meshes.current[i] = mesh;
          }}
          material={materials[i]}
          visible={false}
          renderOrder={-1}
        >
          <planeGeometry args={[1, 1]} />
        </mesh>
      ))}
    </>
  );
}
