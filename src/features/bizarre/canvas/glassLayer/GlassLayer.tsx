'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { BZ_QUALITY } from '../../config';
import { flaskShape } from '../../flask/silhouette';
import { clearGlassShapes, GLASS_MAX, glassBounds, glassLayer, SHAPE_TEXELS } from '../../glassLayer';
import { writePillShapes } from '../../pillGlass';
import { useBizarre } from '../../store';
import { patchBizarreTuning, useBizarreTuning } from '../../tuning';
import { srgb } from '../srgb';
import { DROPLET_FS, DROPLET_VS } from './dropletShader';
import { createSceneTarget, sizeSceneTarget } from './sceneTarget';

// Calque de verre de /bizarre : prend le rendu en main (priorité 1, comme un composer). Sans forme à
// dessiner, la scène va droit à l'écran, exactement comme le rendu de R3F (accueil : image inchangée).
// Avec des formes (pastilles de la formule), la scène est rendue dans une cible (sceneTarget : mêmes
// programmes, même image), puis une passe plein écran la recopie et y pose le verre, qui la réfracte.
// Vues de débogage : touche D en ?debug (`droplets.debugView`).

const FOCUS_INK = '#0e0e12';
const DEBUG_VIEWS = 5;

/** Une forme dans la texture de données : `SHAPE_TEXELS` texels RGBA (ordre lu par dropletShader). */
function packShape(data: Float32Array, i: number) {
  const s = glassLayer.shapes[i];
  let o = i * SHAPE_TEXELS * 4;
  const put = (a: number, b: number, c: number, e: number) => {
    data[o] = a;
    data[o + 1] = b;
    data[o + 2] = c;
    data[o + 3] = e;
    o += 4;
  };
  put(s.x, s.y, s.hx, s.hy);
  put(s.corner, s.power, s.angle, s.stretch);
  put(s.group, s.alpha, s.hover, s.focus);
  put(s.lightX, s.lightY, s.tintAmount, s.shadow);
  put(s.tint[0], s.tint[1], s.tint[2], s.halo);
  put(s.accent[0], s.accent[1], s.accent[2], s.bandAmount);
  put(s.band[0], s.band[1], s.band[2], s.shadowBlur);
  put(s.glow[0], s.glow[1], s.glow[2], s.glowAmount);
  put(s.contact[0], s.contact[1], s.contact[2], s.contactAmount);
  put(s.caustic[0], s.caustic[1], s.caustic[2], s.causticAmount);
  put(s.glowX, s.glowY, s.glowW, s.glowH);
  put(s.shadowOffset, s.flask, s.mix, s.seed);
  put(s.mixColor[0], s.mixColor[1], s.mixColor[2], s.enter);
}

export function GlassLayer() {
  const gl = useThree((s) => s.gl);
  const parts = useMemo(() => {
    const samples = gl.getContextAttributes()?.antialias ? 4 : 0;
    const target = createSceneTarget(samples);
    const data = new Float32Array(GLASS_MAX * SHAPE_TEXELS * 4);
    const shapes = new THREE.DataTexture(data, SHAPE_TEXELS, GLASS_MAX, THREE.RGBAFormat, THREE.FloatType);
    shapes.minFilter = THREE.NearestFilter;
    shapes.magFilter = THREE.NearestFilter;
    shapes.generateMipmaps = false;
    shapes.needsUpdate = true;
    const material = new THREE.ShaderMaterial({
      vertexShader: DROPLET_VS,
      fragmentShader: DROPLET_FS,
      uniforms: {
        uScene: { value: target.texture },
        uShapes: { value: shapes },
        uCount: { value: 0 },
        uView: { value: new THREE.Vector2(1, 1) },
        uBox: { value: new THREE.Vector4() },
        uFuse: { value: 40 },
        uIor: { value: 1.5 },
        uThickness: { value: 44 },
        uBevel: { value: 30 },
        uSlab: { value: 0 },
        uRefraction: { value: 1.2 },
        uNoInvert: { value: 1 },
        uDispersion: { value: 0 },
        uTaps: { value: 10 },
        uBlur: { value: 0.5 },
        uSaturation: { value: 1 },
        uBrightness: { value: 1 },
        uRimWidth: { value: 1.3 },
        uRim: { value: 0 },
        uRimOpposite: { value: 0 },
        uSpecular: { value: 0 },
        uFresnel: { value: 0.04 },
        uReflect: { value: 0 },
        uHoverRim: { value: 0 },
        uOutline: { value: 0 },
        uOutlineSpread: { value: 2 },
        uTime: { value: 0 },
        uMixSpread: { value: 0 },
        uMixBoost: { value: 0 },
        uMarble: { value: 0 },
        uMarbleScale: { value: 0.55 },
        uFlaskOn: { value: 0 },
        uFlaskBall: { value: new THREE.Vector3() },
        uFlaskNeck: { value: new THREE.Vector4() },
        uFlaskLip: { value: new THREE.Vector4() },
        uFlaskRadii: { value: new THREE.Vector3() },
        uFlaskFuse: { value: 46 },
        uHaloSpread: { value: 18 },
        uBandWidth: { value: 1.6 },
        uFocusGap: { value: 5 },
        uFocusWidth: { value: 2 },
        uFocusColor: { value: srgb(FOCUS_INK, new THREE.Vector3()) },
        uPointer: { value: new THREE.Vector2(-1e4, -1e4) },
        uDebug: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
    });
    // Triangle plein écran
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    const scene = new THREE.Scene();
    scene.add(mesh);
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return { target, data, shapes, material, geometry, scene, camera };
  }, [gl]);

  useEffect(
    () => () => {
      parts.target.dispose();
      parts.shapes.dispose();
      parts.material.dispose();
      parts.geometry.dispose();
    },
    [parts],
  );

  // Arrivée : cible allouée et passe compilée d'avance (pas d'à-coup à la première pastille), à la
  // première image après `ready`, jamais dans un effet de montage (StrictMode libérerait le matériau
  // pendant la compilation : rafale de « glGetProgramiv: Program object expected »)
  const warm = useMemo(() => ({ done: false }), []);

  // ?debug : D fait défiler les vues (rendu, distance, normales, déplacement, hauteur et ombre)
  const debug = useBizarre((s) => s.debug);
  useEffect(() => {
    if (!debug) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'd' && event.key !== 'D') return;
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select, [contenteditable]')) return;
      const view = useBizarreTuning.getState().droplets.debugView;
      patchBizarreTuning('droplets', { debugView: (Math.round(view) + 1) % DEBUG_VIEWS });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [debug]);

  const box = useMemo(() => ({ left: 0, top: 0, right: 0, bottom: 0 }), []);
  const bufferSize = useMemo(() => new THREE.Vector2(), []);

  useFrame((state) => {
    const { scene, camera, size } = state;
    const renderer = state.gl;
    if (!warm.done && useBizarre.getState().ready) {
      warm.done = true;
      renderer.getDrawingBufferSize(bufferSize);
      sizeSceneTarget(renderer, parts.target, bufferSize.x, bufferSize.y);
      renderer.compile(parts.scene, parts.camera);
    }
    clearGlassShapes();
    writePillShapes();
    const tuning = useBizarreTuning.getState();
    const d = tuning.droplets;
    const r = tuning.recipe;
    const margin = Math.max(d.fuse, 5 * r.haloSpread, 12) + 8;
    if (!glassBounds(margin, box)) {
      renderer.render(scene, camera);
      return;
    }

    // Scène dans la cible (même image qu'à l'écran)
    const { target, data, shapes, material } = parts;
    renderer.getDrawingBufferSize(bufferSize);
    sizeSceneTarget(renderer, target, bufferSize.x, bufferSize.y);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);

    const count = glassLayer.count;
    for (let i = 0; i < count; i++) packShape(data, i);
    shapes.needsUpdate = true;

    const u = material.uniforms;
    u.uCount.value = count;
    (u.uView.value as THREE.Vector2).set(size.width, size.height);
    (u.uBox.value as THREE.Vector4).set(box.left, box.top, box.right, box.bottom);
    u.uFuse.value = d.fuse;
    u.uIor.value = d.ior;
    u.uThickness.value = d.thickness;
    u.uBevel.value = Math.max(d.bevel, 1);
    u.uSlab.value = d.slab;
    u.uRefraction.value = d.refraction;
    u.uNoInvert.value = d.noInvert;
    u.uDispersion.value = d.dispersion;
    u.uTaps.value = BZ_QUALITY[useBizarre.getState().quality].glassTaps;
    u.uBlur.value = d.blur;
    u.uSaturation.value = d.saturation;
    u.uBrightness.value = d.brightness;
    u.uRimWidth.value = d.rimWidth;
    u.uRim.value = d.rim;
    u.uRimOpposite.value = d.rimOpposite;
    u.uSpecular.value = d.specular;
    u.uFresnel.value = d.fresnel;
    u.uReflect.value = d.reflect;
    u.uHoverRim.value = d.hoverRim;
    u.uOutline.value = d.outline;
    u.uOutlineSpread.value = Math.max(d.outlineSpread, 0.1);
    u.uTime.value = glassLayer.time;
    u.uMixSpread.value = Math.max(d.mixSpread, 0);
    u.uMixBoost.value = Math.max(d.mixBoost, 0);
    u.uMarble.value = Math.max(d.marble, 0);
    u.uMarbleScale.value = Math.max(d.marbleScale, 0.05);
    // Silhouette de la fiole (fusion de la goutte qu'on tient)
    const f = flaskShape;
    u.uFlaskOn.value = f.on ? 1 : 0;
    (u.uFlaskBall.value as THREE.Vector3).set(f.x, f.y, f.r);
    (u.uFlaskNeck.value as THREE.Vector4).set(f.neckAx, f.neckAy, f.neckBx, f.neckBy);
    (u.uFlaskLip.value as THREE.Vector4).set(f.lipAx, f.lipAy, f.lipBx, f.lipBy);
    (u.uFlaskRadii.value as THREE.Vector3).set(f.neckR, f.lipR, Math.max(f.join, 1));
    u.uFlaskFuse.value = Math.max(d.flaskFuse, 1);
    u.uHaloSpread.value = r.haloSpread;
    u.uBandWidth.value = r.bandWidth;
    u.uFocusGap.value = tuning.button.focusGap;
    u.uFocusWidth.value = tuning.button.focusWidth;
    (u.uPointer.value as THREE.Vector2).set(glassLayer.pointer.x, glassLayer.pointer.y);
    u.uDebug.value = Math.round(d.debugView);

    // Recopie de la scène et verre, à l'écran
    renderer.render(parts.scene, parts.camera);
  }, 1);

  return null;
}
