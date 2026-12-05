import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { PALETTE, QUALITY_PRESETS } from '@/config/experience';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { auroraShared } from './auroraShared';
import { AURORA_GLSL, AURORA_UNIFORMS_GLSL } from './shaders/aurora';

const FULLSCREEN_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const AURORA_FS = /* glsl */ `
${AURORA_UNIFORMS_GLSL}
varying vec2 vUv;
${AURORA_GLSL}
void main() {
  gl_FragColor = vec4(auroraColor(vUv), 1.0);
}`;

const BACKGROUND_FS = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(uMap, vUv).rgb, 1.0);
  #include <colorspace_fragment>
}`;

const color = (hex: string) => new THREE.Color(hex);

/**
 * Fond aurora : rendu chaque frame en basse résolution dans une render target,
 * puis affiché par un quad plein écran au fond de la scène (réfracté par le verre).
 */
export function Aurora() {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const quality = useLab((s) => s.quality);
  const scale = QUALITY_PRESETS[quality].auroraScale;

  const target = useMemo(
    () =>
      new THREE.WebGLRenderTarget(64, 64, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: false,
      }),
    [],
  );

  const pass = useMemo(() => {
    const material = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VS,
      fragmentShader: AURORA_FS,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uCycle: { value: 52 },
        uAspect: { value: 1 },
        uScale: { value: 1.35 },
        uWarp: { value: 0.85 },
        uWhiteness: { value: 0.84 },
        uIntensity: { value: 1 },
        uTheme: { value: 0 },
        uPointer: { value: new THREE.Vector2() },
        uPaper: { value: color(PALETTE.paper) },
        uNight: { value: color(PALETTE.night) },
        uLavender: { value: color(PALETTE.lavender) },
        uSky: { value: color(PALETTE.sky) },
        uPeach: { value: color(PALETTE.peach) },
        uMint: { value: color(PALETTE.mint) },
        uDeepViolet: { value: color(PALETTE.deepViolet) },
        uDeepTeal: { value: color(PALETTE.deepTeal) },
        uDeepMagenta: { value: color(PALETTE.deepMagenta) },
        uLiquid: { value: new THREE.Color() },
        uLiquidHalo: { value: 0.5 },
      },
    });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    return { material, scene, camera };
  }, []);

  const backgroundUniforms = useMemo(() => ({ uMap: { value: target.texture } }), [target]);

  useEffect(() => {
    const width = Math.max(64, Math.round(size.width * dpr * scale));
    const height = Math.max(64, Math.round(size.height * dpr * scale));
    target.setSize(width, height);
    pass.material.uniforms.uAspect.value = size.width / size.height;
  }, [size, dpr, scale, target, pass]);

  useEffect(
    () => () => {
      auroraShared.texture = null;
      target.dispose();
      pass.material.dispose();
    },
    [target, pass],
  );

  useFrame((state, delta) => {
    const tuning = useTuning.getState().aurora;
    const reduced = useLab.getState().reducedMotion;
    const u = pass.material.uniforms;
    u.uTime.value += reduced ? delta * 0.25 : delta;
    u.uCycle.value = tuning.cycle;
    u.uScale.value = tuning.scale;
    u.uWarp.value = tuning.warp;
    u.uWhiteness.value = tuning.whiteness;
    u.uIntensity.value = tuning.intensity;
    u.uLiquidHalo.value = tuning.liquidHalo;
    u.uTheme.value = flaskRuntime.theme;
    u.uLiquid.value.copy(flaskRuntime.colorPastel);
    // Parallaxe du plan le plus lointain
    const k = reduced ? 0 : tuning.pointerParallax;
    const pointer = u.uPointer.value as THREE.Vector2;
    pointer.x = THREE.MathUtils.damp(pointer.x, -state.pointer.x * k, 2, delta);
    pointer.y = THREE.MathUtils.damp(pointer.y, -state.pointer.y * k, 2, delta);

    const previous = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.render(pass.scene, pass.camera);
    gl.setRenderTarget(previous);
    auroraShared.texture = target.texture;
  }, -2);

  return (
    <mesh renderOrder={-1000} frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        vertexShader={FULLSCREEN_VS}
        fragmentShader={BACKGROUND_FS}
        uniforms={backgroundUniforms}
        depthTest={false}
        depthWrite={false}
        toneMapped={false}
      />
    </mesh>
  );
}
