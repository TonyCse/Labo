'use client';

import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { INGREDIENTS } from '../config';
import { isPartVisible } from '../params';
import { pillRuntime } from '../pills';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { applyGlassTuning, bandColor, createGlassMaterial, GLASS_LIGHT } from './glassMaterial';
import { srgb } from './srgb';

// Pastilles de la formule en Liquid Glass (verre du bouton, rondes) : un quad par pastille, calque
// prémultiplié (devant la fiole, celle qu'on tient devant les autres), teinte de sa couleur, ombre de
// couleur posée dessous (lueur, contact, caustique : comme le sol de la fiole), filet fin sous le bord,
// halo discret. Position, échelle, états lus dans `pillRuntime` (écrit par le pas du défilement, avant
// les useFrame).

const toward = new THREE.Vector2();
const tone = new THREE.Vector3();
const WHITE = new THREE.Vector3(1, 1, 1);

export function GlassPills() {
  const meshes = useRef<(THREE.Mesh | null)[]>([]);
  const materials = useMemo(() => INGREDIENTS.map(() => createGlassMaterial(true)), []);
  useEffect(() => () => materials.forEach((material) => material.dispose()), [materials]);
  const lights = useMemo(() => INGREDIENTS.map(() => GLASS_LIGHT.clone()), []);

  useFrame(() => {
    const state = useBizarre.getState();
    const tuning = useBizarreTuning.getState();
    const t = tuning.button;
    const rt = tuning.recipe;
    const shown = isPartVisible(state.focus, 'bouton');
    const { pointer } = pillRuntime;
    pillRuntime.pills.forEach((p, i) => {
      const mesh = meshes.current[i];
      if (!mesh) return;
      const visible = shown && p.state !== 'in' && p.alpha > 0.001 && pillRuntime.size > 0;
      mesh.visible = visible;
      if (!visible) return;
      const item = INGREDIENTS[i];
      const u = materials[i].uniforms;
      const radius = (pillRuntime.size / 2) * p.drawScale;
      const hx = radius * p.squashX;
      const hy = radius * p.squashY;
      const held = THREE.MathUtils.clamp(p.held.x, 0, 1.2);
      // Quad : la pastille, son ombre (plus loin quand on la tient) et son halo
      const margin = Math.max(70, radius * (rt.glowY + 1.6 * rt.glowHeight * (1 + 0.4 * held)) - radius + 24) + rt.heldShadow * 2;
      (u.uQuad.value as THREE.Vector4).set(p.drawX - hx - margin, p.drawY - hy - margin, 2 * hx + 2 * margin, 2 * hy + 2 * margin);
      (u.uCenter.value as THREE.Vector2).set(p.drawX, p.drawY);
      (u.uHalf.value as THREE.Vector2).set(hx, hy);
      u.uBevel.value = Math.min(rt.bevel * radius, radius);
      applyGlassTuning(u, t);

      // Teinte et halo de sa couleur (réglages du verre du coloris le plus proche)
      srgb(item.tones.accent, u.uAccent.value as THREE.Vector3);
      bandColor(item.tones.accent, item.tones.light, item.glass.bandMix, item.glass.bandLift, u.uBandColor.value as THREE.Vector3);
      u.uTint.value = t.tint * item.glass.tint;
      u.uEdgeTint.value = t.edgeTint * item.glass.tint;
      u.uShade.value = item.glass.shade;
      u.uGlowWhite.value = item.glass.glowWhite;
      // Halo discret (ravivé au-dessus de la fiole), filet fin sous le bord bas
      u.uHalo.value = t.halo * rt.halo * (1 + 1.2 * p.over.x);
      u.uBand.value = rt.band;
      u.uBandWidth.value = rt.bandWidth;

      // Ombre neutre légère ; tenue : plus loin et plus floue (elle quitte la page)
      u.uShadow.value = t.shadow * rt.shadow * (1 - 0.3 * held);
      u.uShadowBlur.value = radius * 0.3 * (1 + 0.8 * held);
      u.uShadowOffset.value = radius * 0.16 + rt.heldShadow * held;

      // Ombre de couleur posée dessous : lueur mix(moyen, clair), contact du ton sombre, caustique claire ;
      // tenue : elle s'éloigne, s'étale et pâlit, le contact s'efface
      const ground = p.ground;
      srgb(item.tones.mid, u.uGlowColor.value as THREE.Vector3).lerp(srgb(item.tones.light, tone), rt.glowLight);
      srgb(item.tones.dark, u.uContactColor.value as THREE.Vector3);
      srgb(item.tones.light, u.uCausticColor.value as THREE.Vector3).lerp(WHITE, 0.45);
      u.uGlow.value = rt.glow * ground * (1 - 0.45 * held) * (1 + 0.25 * p.over.x);
      u.uContact.value = rt.contact * ground * (1 - 0.85 * Math.min(held, 1));
      u.uCaustic.value = rt.caustic * ground * (1 - 0.5 * Math.min(held, 1));
      (u.uGlowPos.value as THREE.Vector2).set(rt.glowX * radius, rt.glowY * radius + rt.heldShadow * held);
      (u.uGlowSize.value as THREE.Vector2).set(rt.glowWidth * radius * (1 + 0.3 * held), rt.glowHeight * radius * (1 + 0.4 * held));

      // Lumière tournée vers le pointeur au survol
      const hover = THREE.MathUtils.clamp(p.hover.x, 0, 1.2);
      const light = lights[i].copy(GLASS_LIGHT);
      if (hover > 0.001) {
        const rx = THREE.MathUtils.clamp((pointer.x - p.drawX) / Math.max(radius, 1), -1.5, 1.5);
        const ry = THREE.MathUtils.clamp((pointer.y - p.drawY) / Math.max(radius, 1), -1.5, 1.5) - 0.9;
        light.lerp(toward.set(rx, ry).normalize(), THREE.MathUtils.clamp(hover, 0, 1)).normalize();
      }
      (u.uLight.value as THREE.Vector2).copy(light);
      (u.uPointer.value as THREE.Vector2).set(pointer.x, pointer.y);
      u.uHover.value = hover;
      u.uFocus.value = p.focus;
      u.uFade.value = p.alpha;
      mesh.renderOrder = p.state === 'drag' ? 21 : 20;
    });
  }, -1);

  return (
    <>
      {materials.map((material, i) => (
        <mesh
          key={INGREDIENTS[i].id}
          ref={(mesh) => {
            meshes.current[i] = mesh;
          }}
          renderOrder={20}
          frustumCulled={false}
          material={material}
        >
          <planeGeometry args={[1, 1]} />
        </mesh>
      ))}
    </>
  );
}
