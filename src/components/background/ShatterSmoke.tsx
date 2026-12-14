import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { fxRuntime } from '@/components/canvas/fxRuntime';
import { flaskScreen } from '@/components/canvas/viewRuntime';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { tunnelRuntime } from '@/components/tunnel/tunnelRuntime';
import {
  smokeCoverFactor,
  smokeDarkFactor,
  smokeHoleFactor,
  smokeThinFactor,
  smoothstep,
  T1_END,
} from '@/components/tunnel/tunnelTimeline';
import { PALETTE, QUALITY_PRESETS } from '@/config/experience';
import { mix } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { FluidSolver } from './fluid';
import { NOISE_GLSL } from './shaders/noise';

// Transition T1, second temps : la fumée. À l'éclatement, une fumée blanc-gris teintée par la formule
// jaillit de la fiole (simulation de fluide), posée juste derrière elle : les éclats qui volent vers
// la caméra passent devant. Au défilement, elle noircit et gonfle jusqu'à couvrir tout l'écran (front
// bruité : couverture garantie) en avançant vers la caméra, la nuit se pose dessous, elle s'amincit par
// endroits (les étoiles s'allument), puis un trou tourbillonnant s'ouvre depuis le centre sur le
// tunnel. Plan plein écran. Mouvement réduit : simple voile noir en fondu.

const SMOKE_VS = /* glsl */ `
uniform float uDepth;
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  // Plan pose en profondeur (NDC) : les eclats qui volent vers la camera passent devant la fumee
  gl_Position = vec4(position.xy, uDepth, 1.0);
}`;

const SMOKE_FS = /* glsl */ `
uniform sampler2D uDye;
uniform vec2 uDyeTexel;
uniform vec2 uCenter;
uniform float uAspect;
uniform float uTime;
uniform float uCoverage;
uniform float uDark;
uniform float uCover;
uniform float uThin;
uniform float uHole;
uniform float uReach;
uniform float uSpin;
uniform float uZoom;
uniform float uRim;
uniform float uVeil;
uniform vec3 uLight;
uniform vec3 uShade;
uniform vec3 uNight;
uniform vec3 uRimColor;
varying vec2 vUv;
${NOISE_GLSL}

// Densite et teinte adoucies (9 prises) : volutes moelleuses, bords vaporeux, pas de grain de grille
vec4 softDye(vec2 uv, vec2 o) {
  vec4 c = texture2D(uDye, uv) * 0.2;
  c += (texture2D(uDye, uv + vec2(o.x, 0.0)) + texture2D(uDye, uv - vec2(o.x, 0.0))) * 0.12;
  c += (texture2D(uDye, uv + vec2(0.0, o.y)) + texture2D(uDye, uv - vec2(0.0, o.y))) * 0.12;
  c += (texture2D(uDye, uv + o * 0.7) + texture2D(uDye, uv - o * 0.7)) * 0.08;
  c += (texture2D(uDye, uv + vec2(o.x, -o.y) * 0.7) + texture2D(uDye, uv - vec2(o.x, -o.y) * 0.7)) * 0.08;
  return max(c, vec4(0.0));
}

void main() {
  if (uVeil >= 0.0) {
    // Mouvement reduit : voile noir uniforme
    if (uVeil < 0.002) discard;
    gl_FragColor = vec4(uNight * uVeil, uVeil);
    #include <colorspace_fragment>
    return;
  }
  vec2 p = (vUv - uCenter) * vec2(uAspect, 1.0);
  float d = length(p);
  // Tourbillon autour du trou : rotation plus forte pres du centre
  float swirl = uSpin / (0.3 + d * 2.0);
  float cs = cos(swirl);
  float sn = sin(swirl);
  vec2 q = vec2(cs * p.x - sn * p.y, sn * p.x + cs * p.y);
  // On traverse la fumee : elle grossit autour du trou
  q /= 1.0 + uZoom;
  vec2 uv = uCenter + q / vec2(uAspect, 1.0);

  vec4 dye = softDye(uv, uDyeTexel * 3.5);
  float density = dye.a;
  vec3 dyeCol = dye.rgb / max(density, 0.0001);
  float puff = 1.0 - exp(-density * uCoverage);
  // Lumiere douce venue du haut : gradient de densite pris large
  vec2 o = uDyeTexel * 7.0;
  float gx = softDye(uv + vec2(o.x, 0.0), o).a - softDye(uv - vec2(o.x, 0.0), o).a;
  float gy = softDye(uv + vec2(0.0, o.y), o).a - softDye(uv - vec2(0.0, o.y), o).a;
  float lit = clamp(0.5 + (gy * 0.8 - gx * 0.35) * 0.6, 0.0, 1.0);

  // Volutes de fond (bruit fractal qui derive et tourne avec le tourbillon)
  float billow = fbm(vec3(q * 2.6, uTime * 0.12)) * 0.5 + 0.5;

  // Front qui gonfle depuis la fiole jusqu'aux coins : seuil bruite, couverture garantie
  float front = uCover * uReach - d + (billow - 0.5) * 0.4;
  float cover = smoothstep(-0.06, 0.1, front);

  // Fumee claire : blanc-gris teinte par la formule, plus grise ou elle est epaisse (ombre propre)
  float thick = smoothstep(0.3, 2.4, density);
  vec3 lightSmoke = mix(uLight, dyeCol, 0.5);
  lightSmoke = mix(lightSmoke, uShade, thick * 0.65) * (0.9 + 0.18 * lit);
  // Dans le front, sans teinture : brume grise qui moutonne
  lightSmoke = mix(mix(uLight, uShade, 0.35 + 0.4 * billow), lightSmoke, puff);
  // Fumee noire : charbon, a peine plus clair sur les bords des volutes
  vec3 darkSmoke = uNight + vec3(0.010, 0.010, 0.013) * (billow * 0.8 + lit * 0.6) * (1.0 - thick * 0.5);
  vec3 col = mix(lightSmoke, darkSmoke, uDark);

  // Claire, elle reste translucide (bords vaporeux) ; noire, elle bouche la vue
  float alpha = max(puff * mix(0.72, 1.0, uDark), cover);
  // Dans le noir, la fumee s'amincit par endroits : les etoiles percent
  alpha *= 1.0 - uThin * (1.0 - smoothstep(0.25, 0.62, billow)) * 0.6;

  // Trou tourbillonnant : bord dechire, lisiere discretement eclairee
  float hn = fbm(vec3(q * 4.0, uTime * 0.25));
  float edge = d - uHole * uReach + hn * 0.14 * min(uHole * 5.0, 1.0);
  float keep = uHole > 0.0 ? smoothstep(-0.02, 0.08, edge) : 1.0;
  float rim = uHole > 0.0 ? exp(-edge * edge / 0.002) * uRim * (0.5 + 0.5 * billow) * smoothstep(0.0, 0.2, uHole) * (1.0 - uHole) : 0.0;
  alpha *= keep;
  if (alpha < 0.002 && rim < 0.002) discard;
  // Melange premultiplie (couleur x alpha), lisiere ajoutee en lumiere
  gl_FragColor = vec4(col * alpha + uRimColor * rim * alpha, alpha);
  #include <colorspace_fragment>
}`;

interface Splat {
  at: number;
  point: THREE.Vector2;
  force: THREE.Vector2;
  color: THREE.Color;
  amount: number;
  radius: number;
}

/**
 * Bouffées de la fumée, depuis la fiole : éclatement radial, coquille qui s'élargit, panaches qui
 * montent, puis remous tournants (tous dans le même sens : la fumée se met à tourbillonner).
 */
function planSmoke(center: THREE.Vector2, aspect: number, force: number, radius: number, swirl: number, light: THREE.Color, tint: THREE.Color, tintAmount: number): Splat[] {
  const random = Math.random;
  const splats: Splat[] = [];
  const shade = () => light.clone().lerp(tint, tintAmount * (0.4 + random() * 0.9)).multiplyScalar(0.85 + random() * 0.25);
  const around = (angle: number, distance: number) =>
    new THREE.Vector2(center.x + (Math.cos(angle) * distance) / aspect, center.y + Math.sin(angle) * distance);
  for (let k = 0; k < 16; k++) {
    const angle = (k / 16) * Math.PI * 2 + (random() - 0.5) * 0.3;
    splats.push({
      at: random() * 0.06,
      point: around(angle, 0.02),
      force: new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(force * (0.9 + random() * 0.5)),
      color: shade(),
      amount: 0.9,
      radius: radius * 0.8,
    });
  }
  for (let k = 0; k < 12; k++) {
    const angle = random() * Math.PI * 2;
    splats.push({
      at: 0.05 + random() * 0.25,
      point: around(angle, 0.06 + random() * 0.06),
      force: new THREE.Vector2(Math.cos(angle), Math.sin(angle)).multiplyScalar(force * 0.6),
      color: shade(),
      amount: 0.7,
      radius,
    });
  }
  for (let k = 0; k < 30; k++) {
    splats.push({
      at: 0.2 + random() * 2.8,
      point: around(random() * Math.PI * 2, random() * 0.08),
      force: new THREE.Vector2((random() - 0.5) * 0.6, 1).multiplyScalar(force * 0.45),
      color: shade(),
      amount: 0.45,
      radius: radius * 1.1,
    });
  }
  for (let k = 0; k < 16; k++) {
    const angle = random() * Math.PI * 2;
    splats.push({
      at: 0.5 + random() * 3.5,
      point: around(angle, 0.12 + random() * 0.28),
      force: new THREE.Vector2(-Math.sin(angle), Math.cos(angle)).multiplyScalar(force * swirl),
      color: shade(),
      amount: 0.25,
      radius: radius * 1.4,
    });
  }
  return splats.sort((a, b) => a.at - b.at);
}

const scratch = {
  tint: new THREE.Color(),
  rim: new THREE.Color(0.72, 0.8, 1),
  depth: new THREE.Vector3(),
};

export function ShatterSmoke() {
  const gl = useThree((s) => s.gl);
  const size = useThree((s) => s.size);
  const quality = useLab((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const solver = useMemo(() => new FluidSolver(), []);
  useEffect(() => () => solver.dispose(), [solver]);
  // Programmes des passes compilés à la première frame (hors du double montage de StrictMode)
  const precompiled = useRef(false);
  const mesh = useRef<THREE.Mesh>(null);
  const state = useRef({ armed: false, elapsed: 0, spin: 0, splats: [] as Splat[], next: 0 });

  const { material, uniforms } = useShaderMaterial(() => ({
    vertexShader: SMOKE_VS,
    fragmentShader: SMOKE_FS,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    // Couleur prémultipliée (rgb × alpha) : la scène est atténuée par l'alpha de la fumée
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      uDye: { value: null as THREE.Texture | null },
      uDyeTexel: { value: new THREE.Vector2() },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uAspect: { value: 1 },
      uTime: { value: 0 },
      uCoverage: { value: 3 },
      uDark: { value: 0 },
      uCover: { value: 0 },
      uThin: { value: 0 },
      uHole: { value: 0 },
      uReach: { value: 1 },
      uSpin: { value: 0 },
      uZoom: { value: 0 },
      uRim: { value: 1 },
      uVeil: { value: -1 },
      uDepth: { value: 0 },
      uLight: { value: new THREE.Color() },
      uShade: { value: new THREE.Color() },
      uNight: { value: new THREE.Color(PALETTE.night) },
      uRimColor: { value: new THREE.Color() },
    },
  }));

  useEffect(() => {
    solver.resize(size.width / Math.max(size.height, 1), preset.fluidSim, preset.fluidDye);
    if (state.current.armed) solver.clear(gl);
  }, [solver, gl, size, preset]);

  useFrame((frame, delta) => {
    if (!precompiled.current) {
      precompiled.current = true;
      solver.precompile(gl);
    }
    const m = mesh.current;
    if (!m) return;
    const s = state.current;
    const p = scrollRuntime.tunnel;
    const reduced = useLab.getState().reducedMotion;
    const tuning = useTuning.getState().shatter;
    const dt = Math.min(delta, 1 / 30);
    const inside = flaskRuntime.broken && p < T1_END;
    const smokeArea = reduced ? p > 0.05 && p < T1_END : inside;
    m.visible = smokeArea;
    if (!smokeArea) {
      s.armed = false;
      tunnelRuntime.smokeCover = 0;
      fxRuntime.smoke = 0;
      return;
    }

    const cover = smokeCoverFactor(p);
    const hole = smokeHoleFactor(p);
    // Les pilules des mots attendent que le trou les ait atteintes (près des bords)
    tunnelRuntime.smokeCover = cover * (1 - smoothstep(hole, 0.55, 0.95));
    // L'occlusion ambiante lit la profondeur de la scène derrière la fumée : on l'éteint sous elle
    fxRuntime.smoke = Math.max(cover, smokeDarkFactor(p)) * (1 - hole);

    if (reduced) {
      uniforms.uVeil.value = cover * (1 - smoothstep(p, 1.3, 2.0));
      return;
    }
    uniforms.uVeil.value = -1;

    const width = frame.size.width;
    const height = Math.max(frame.size.height, 1);
    const aspect = width / height;
    const cx = flaskScreen.valid ? flaskScreen.x / width : 0.5;
    const cy = flaskScreen.valid ? 1 - flaskScreen.y / height : 0.5;
    const tint = scratch.tint.copy(flaskRuntime.color);
    const light = (uniforms.uLight.value as THREE.Color).set(tuning.smokeLight);
    (uniforms.uShade.value as THREE.Color).set(tuning.smokeShade);

    if (!s.armed) {
      s.armed = true;
      s.elapsed = 0;
      s.next = 0;
      solver.clear(gl);
      s.splats = planSmoke(
        new THREE.Vector2(cx, cy),
        solver.aspect,
        tuning.smokeForce,
        tuning.smokeRadius,
        tuning.swirl,
        light,
        tint,
        tuning.tint,
      );
    }
    s.elapsed += dt;
    while (s.next < s.splats.length && s.splats[s.next].at <= s.elapsed) {
      const splat = s.splats[s.next++];
      solver.splat(gl, splat.point, splat.force, splat.color, splat.amount, splat.radius);
    }
    solver.step(gl, {
      dt,
      curl: tuning.smokeCurl,
      iterations: preset.fluidIterations,
      velocityDissipation: tuning.velocityDissipation,
      dyeDissipation: tuning.dyeDissipation,
    });

    const dark = smokeDarkFactor(p);
    // Tourbillon : l'angle s'intègre image par image (vitesse qui croît avec le noir)
    s.spin += dt * 0.22 * dark;
    uniforms.uDye.value = solver.dye.read.texture;
    (uniforms.uDyeTexel.value as THREE.Vector2).copy(solver.dyeTexel);
    (uniforms.uCenter.value as THREE.Vector2).set(cx, cy);
    uniforms.uAspect.value = aspect;
    uniforms.uTime.value = s.elapsed;
    uniforms.uCoverage.value = tuning.coverage;
    uniforms.uDark.value = dark;
    uniforms.uCover.value = cover;
    uniforms.uThin.value = smokeThinFactor(p) * (1 - hole);
    uniforms.uHole.value = hole;
    uniforms.uSpin.value = s.spin + tuning.spin * hole;
    uniforms.uZoom.value = tuning.zoom * hole * hole;
    uniforms.uRim.value = tuning.rim;
    // Lisière : lumière froide du tunnel, à peine teintée par la formule
    (uniforms.uRimColor.value as THREE.Color).copy(scratch.rim).lerp(flaskRuntime.colorLight, 0.25);
    // Profondeur : juste derrière la fiole, puis la fumée avance jusqu'à la caméra en couvrant l'écran
    const camera = frame.camera;
    scratch.depth.copy(flaskRuntime.ballCenter).sub(camera.position).normalize().multiplyScalar(0.18).add(flaskRuntime.ballCenter);
    const behind = scratch.depth.project(camera).z;
    uniforms.uDepth.value = mix(Math.min(behind, 0.9999), -0.9999, smoothstep(cover, 0.35, 0.85));
    // Rayon qui atteint le coin le plus lointain, marge du bord bruité comprise
    uniforms.uReach.value =
      Math.max(Math.hypot(cx * aspect, cy), Math.hypot((1 - cx) * aspect, cy), Math.hypot(cx * aspect, 1 - cy), Math.hypot((1 - cx) * aspect, 1 - cy)) +
      0.25;
  }, -3);

  return (
    <mesh ref={mesh} material={material} renderOrder={1500} frustumCulled={false} visible={false} userData={{ precompile: true }}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
