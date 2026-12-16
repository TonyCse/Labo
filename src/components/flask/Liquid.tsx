import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { useTuning } from '@/store/useTuning';
import { FLASK } from './flask.constants';
import { createLiquidGeometry } from './flask.geometry';
import { flaskRuntime } from './flaskRuntime';
import { LIP_INSET } from './liquidVolume';
import {
  LIQUID_ABSORB_FRAGMENT,
  LIQUID_CSM_FRAGMENT,
  LIQUID_CSM_VERTEX,
  LIQUID_LIGHT_FRAGMENT,
  LIQUID_VERTEX,
} from './shaders/liquid';

/** Hauteur max du volume : jusqu'à la lèvre (fiole penchée, le liquide gagne le col et en coule). */
const LIQUID_TOP_Y = FLASK.topY - 0.006;

export function createLiquidUniforms() {
  return {
    uTime: { value: 0 },
    uSurfaceY: { value: flaskRuntime.surfaceY },
    uCenter: { value: new THREE.Vector3() },
    uTilt: { value: new THREE.Vector2() },
    uRipple: { value: 0 },
    uSwell: { value: 0 },
    uProfile: { value: 0 },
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
    uDensity: { value: 1 },
    uRefThickness: { value: 0.6 },
    uAxis: { value: new THREE.Vector3(0, 1, 0) },
    uNeckRadius: { value: FLASK.neck.innerRadius as number },
    uNeckBase: { value: FLASK.neck.junctionY as number },
    uNeckTop: { value: FLASK.topY - LIP_INSET },
    uEnv: { value: null as THREE.Texture | null },
    uEnvIntensity: { value: 1 },
    uScatter: { value: 0.3 },
    uGlow: { value: 1.7 },
    uHeat: { value: 0 },
    uCaustics: { value: 0.3 },
    uFocus: { value: 0.2 },
    uSpecular: { value: 1 },
    uRim: { value: 0.6 },
    uBandShade: { value: 0.7 },
    uBandDepth: { value: 0.4 },
    uUnder: { value: 1 },
  };
}

export type LiquidUniforms = ReturnType<typeof createLiquidUniforms>;

/** Recopie l'état runtime (surface, couleurs, thème) dans les uniforms du liquide. */
export function syncLiquidUniforms(u: LiquidUniforms, time: number, environment: THREE.Texture | null) {
  const tuning = useTuning.getState().liquid;
  u.uTime.value = time;
  u.uSurfaceY.value = flaskRuntime.surfaceY;
  u.uCenter.value.copy(flaskRuntime.ballCenter);
  u.uTilt.value.copy(flaskRuntime.surfaceTilt);
  u.uRipple.value = flaskRuntime.ripple;
  u.uSwell.value = flaskRuntime.swell;
  u.uProfile.value = flaskRuntime.profile;
  u.uColor.value.copy(flaskRuntime.color);
  u.uDeep.value.copy(flaskRuntime.colorDeep);
  u.uLight.value.copy(flaskRuntime.colorLight);
  u.uRadius.value = FLASK.ball.innerRadius * tuning.radiusRatio;
  // Un mot traverse le ballon : le liquide s'éclaircit pour le laisser deviner ; eau claire translucide
  const { words, recipe } = useTuning.getState();
  const reveal = 1 - flaskRuntime.wordOverlap * words.liquidReveal;
  const water = 1 - flaskRuntime.water * (1 - recipe.waterOpacity);
  u.uOpacity.value = tuning.opacity * reveal * water;
  u.uDensity.value = tuning.density * reveal * water;
  u.uRefThickness.value = tuning.refThickness;
  u.uScatter.value = tuning.scatter;
  u.uEnvIntensity.value = tuning.envIntensity;
  u.uGlow.value = tuning.glow;
  u.uHeat.value = flaskRuntime.overheat * useTuning.getState().shatter.heatGlow;
  u.uCaustics.value = tuning.caustics * (1 - flaskRuntime.water * 0.6);
  u.uFocus.value = tuning.focus;
  u.uSpecular.value = tuning.specular;
  u.uRim.value = tuning.rim;
  u.uBandShade.value = tuning.bandShade;
  u.uBandDepth.value = tuning.bandDepth;
  u.uUnder.value = tuning.underGlint;
  u.uEnv.value = environment;
  // Axe du col (la fiole s'incline, la surface reste horizontale)
  u.uAxis.value.setFromMatrixColumn(flaskRuntime.matrix, 1).normalize();
  const margin = (1 - tuning.radiusRatio) * FLASK.ball.innerRadius;
  u.uNeckRadius.value = FLASK.neck.innerRadius - margin;
  u.uFresnelPower.value = tuning.fresnelPower;
  u.uMeniscusWidth.value = tuning.meniscusWidth;
  u.uMeniscusIntensity.value = tuning.meniscusIntensity;
  u.uNoiseScale.value = tuning.noiseScale;
  u.uNoiseStrength.value = tuning.noiseStrength;
  u.uTheme.value = flaskRuntime.theme;
}

function ShaderLiquid({ geometry, uniforms }: { geometry: THREE.BufferGeometry; uniforms: LiquidUniforms }) {
  // Deux passes sur les faces arrière, un seul objet uniforms partagé : absorption (fond × T) puis lumière
  const [absorb, light] = useMemo(() => {
    const common = { vertexShader: LIQUID_VERTEX, uniforms, side: THREE.BackSide, transparent: true, depthWrite: false };
    return [
      new THREE.ShaderMaterial({
        ...common,
        fragmentShader: LIQUID_ABSORB_FRAGMENT,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.ZeroFactor,
        blendDst: THREE.SrcColorFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      }),
      new THREE.ShaderMaterial({ ...common, fragmentShader: LIQUID_LIGHT_FRAGMENT, blending: THREE.AdditiveBlending }),
    ];
  }, [uniforms]);
  useEffect(
    () => () => {
      absorb.dispose();
      light.dispose();
    },
    [absorb, light],
  );
  return (
    <>
      <mesh geometry={geometry} material={absorb} renderOrder={1} />
      <mesh geometry={geometry} material={light} renderOrder={2} />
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
  useFrame((state) => syncLiquidUniforms(uniforms, state.clock.elapsedTime, state.scene.environment), -1);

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
