import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { PALETTE } from '@/config/experience';
import { useTuning } from '@/store/useTuning';
import { createOuterShellGeometry } from './flask.geometry';
import { flaskRuntime } from './flaskRuntime';
import { flagGlassPass } from './glassPass';

// Tube néon du mode sombre : coque extérieure gonflée le long des normales, fresnel additif,
// dégradé diagonal cyan (bas gauche) → magenta (haut droite) comme sur la planche 1.
// Les faces arrière ne sont vues qu'à travers le verre (réfractées) : effet de profondeur.

const VERTEX = /* glsl */ `
uniform float uOffset;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  vec3 p = position + normal * uOffset;
  vLocal = p;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * world;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uCyan;
uniform vec3 uMagenta;
uniform float uPower;
uniform float uIntensity;
uniform float uNeon;
uniform float uGlassPass;
varying vec3 vNormalW;
varying vec3 vWorld;
varying vec3 vLocal;
void main() {
  if (uGlassPass > 0.5 && gl_FrontFacing) discard;
  vec3 V = normalize(cameraPosition - vWorld);
  float edge = 1.0 - abs(dot(normalize(vNormalW), V));
  float halo = pow(edge, uPower);
  float core = smoothstep(0.84, 0.985, edge);
  float t = clamp(dot(vLocal.xy - vec2(0.0, 0.388), vec2(0.70710678)) * 0.75 + 0.5, 0.0, 1.0);
  vec3 col = mix(uCyan, uMagenta, smoothstep(0.15, 0.85, t));
  float k = (halo * 0.5 + core * 1.25) * uIntensity * uNeon;
  if (!gl_FrontFacing) k *= 0.5;
  gl_FragColor = vec4(col * k, 1.0);
  #include <colorspace_fragment>
}`;

export function NeonRim() {
  const geometry = useMemo(() => createOuterShellGeometry(160), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const mesh = useRef<THREE.Mesh>(null);
  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCyan: { value: new THREE.Color(PALETTE.neonCyan) },
      uMagenta: { value: new THREE.Color(PALETTE.neonMagenta) },
      uOffset: { value: 0.012 },
      uPower: { value: 2.2 },
      uIntensity: { value: 2.6 },
      uNeon: { value: 0 },
      uGlassPass: { value: 0 },
    },
  }));

  useFrame(() => {
    const tuning = useTuning.getState().neon;
    uniforms.uOffset.value = tuning.offset;
    uniforms.uPower.value = tuning.power;
    uniforms.uIntensity.value = tuning.intensity;
    uniforms.uNeon.value = flaskRuntime.neon;
    // Éteint en mode clair : aucun coût de remplissage
    if (mesh.current) mesh.current.visible = flaskRuntime.neon > 0.001;
  }, -1);

  return (
    <mesh ref={mesh} geometry={geometry} renderOrder={5} visible={false} onBeforeRender={flagGlassPass} material={material} />
  );
}
