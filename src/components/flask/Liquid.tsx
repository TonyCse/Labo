import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { useTuning } from '@/store/useTuning';
import { FLASK } from './flask.constants';
import { createLiquidGeometry } from './flask.geometry';
import { flaskRuntime } from './flaskRuntime';
import { LIQUID_CSM_FRAGMENT, LIQUID_CSM_VERTEX, LIQUID_FRAGMENT, LIQUID_VERTEX } from './shaders/liquid';

/** Hauteur max du volume (le niveau pourra monter dans le col à la scène 3). */
const LIQUID_TOP_Y = FLASK.neck.baseY + 0.3;

export function createLiquidUniforms() {
  return {
    uTime: { value: 0 },
    uSurfaceY: { value: flaskRuntime.surfaceY },
    uCenter: { value: new THREE.Vector3() },
    uTilt: { value: new THREE.Vector2() },
    uRipple: { value: 0 },
    uColor: { value: new THREE.Color() },
    uDeep: { value: new THREE.Color() },
    uLight: { value: new THREE.Color() },
    uRadius: { value: FLASK.ball.innerRadius as number },
    uOpacity: { value: 0.9 },
    uFresnelPower: { value: 2.4 },
    uMeniscusWidth: { value: 0.022 },
    uMeniscusIntensity: { value: 0.75 },
    uNoiseScale: { value: 3.2 },
    uNoiseStrength: { value: 0.08 },
    uTheme: { value: 0 },
  };
}

export type LiquidUniforms = ReturnType<typeof createLiquidUniforms>;

/** Recopie l'état runtime (surface, couleurs, thème) dans les uniforms du liquide. */
export function syncLiquidUniforms(u: LiquidUniforms, time: number) {
  const tuning = useTuning.getState().liquid;
  u.uTime.value = time;
  u.uSurfaceY.value = flaskRuntime.surfaceY;
  u.uCenter.value.copy(flaskRuntime.ballCenter);
  u.uTilt.value.copy(flaskRuntime.tilt);
  u.uRipple.value = flaskRuntime.ripple;
  u.uColor.value.copy(flaskRuntime.color);
  u.uDeep.value.copy(flaskRuntime.colorDeep);
  u.uLight.value.copy(flaskRuntime.colorLight);
  u.uRadius.value = FLASK.ball.innerRadius * tuning.radiusRatio;
  // Un mot traverse le ballon : le liquide s'éclaircit pour le laisser deviner ; eau claire translucide
  const { words, recipe } = useTuning.getState();
  const reveal = 1 - flaskRuntime.wordOverlap * words.liquidReveal;
  const water = 1 - flaskRuntime.water * (1 - recipe.waterOpacity);
  u.uOpacity.value = tuning.opacity * reveal * water;
  u.uFresnelPower.value = tuning.fresnelPower;
  u.uMeniscusWidth.value = tuning.meniscusWidth;
  u.uMeniscusIntensity.value = tuning.meniscusIntensity;
  u.uNoiseScale.value = tuning.noiseScale;
  u.uNoiseStrength.value = tuning.noiseStrength;
  u.uTheme.value = flaskRuntime.theme;
}

function ShaderLiquid({ geometry, uniforms }: { geometry: THREE.BufferGeometry; uniforms: LiquidUniforms }) {
  // Deux matériaux, un seul objet uniforms partagé (créés ici pour garder la même référence)
  const [back, front] = useMemo(
    () =>
      [THREE.BackSide, THREE.FrontSide].map(
        (side) =>
          new THREE.ShaderMaterial({
            vertexShader: LIQUID_VERTEX,
            fragmentShader: LIQUID_FRAGMENT,
            uniforms,
            side,
            transparent: true,
            depthWrite: false,
          }),
      ),
    [uniforms],
  );
  useEffect(
    () => () => {
      back.dispose();
      front.dispose();
    },
    [back, front],
  );
  return (
    <>
      {/* Passe 1 : faces arrière (fond + couvercle) */}
      <mesh geometry={geometry} material={back} renderOrder={1} />
      {/* Passe 2 : faces avant (paroi proche, ménisque) */}
      <mesh geometry={geometry} material={front} renderOrder={3} />
    </>
  );
}

/** Variante B (debug) : matériau physique de three étendu par CSM, transmission comprise. */
function PhysicalLiquid({ geometry, uniforms }: { geometry: THREE.BufferGeometry; uniforms: LiquidUniforms }) {
  const material = useMemo(
    () =>
      new CustomShaderMaterial({
        baseMaterial: THREE.MeshPhysicalMaterial,
        vertexShader: LIQUID_CSM_VERTEX,
        fragmentShader: LIQUID_CSM_FRAGMENT,
        uniforms,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        roughness: 0.12,
        metalness: 0,
        transmission: 0.55,
        thickness: 0.9,
        ior: 1.34,
        clearcoat: 0.4,
      }),
    [uniforms],
  );
  useEffect(() => () => material.dispose(), [material]);
  return <mesh geometry={geometry} material={material} renderOrder={2} />;
}

export function Liquid() {
  const variant = useTuning((s) => s.liquid.variant);
  const radiusRatio = useTuning((s) => s.liquid.radiusRatio);
  const fitSphere = useTuning((s) => s.debug.fitSphere);

  const geometry = useMemo(
    () => createLiquidGeometry({ margin: (1 - radiusRatio) * FLASK.ball.innerRadius, topY: LIQUID_TOP_Y }),
    [radiusRatio],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);

  const uniforms = useMemo(() => createLiquidUniforms(), []);
  useFrame((state) => syncLiquidUniforms(uniforms, state.clock.elapsedTime), -1);

  return (
    <>
      {variant === 'shader' ? (
        <ShaderLiquid geometry={geometry} uniforms={uniforms} />
      ) : (
        <PhysicalLiquid geometry={geometry} uniforms={uniforms} />
      )}
      {fitSphere && (
        <mesh renderOrder={10}>
          <sphereGeometry args={[FLASK.ball.innerRadius, 48, 24]} />
          <meshBasicMaterial color="#ff00aa" wireframe transparent opacity={0.5} depthTest={false} />
        </mesh>
      )}
    </>
  );
}
