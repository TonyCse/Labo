'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { LuminanceMaterial, MipmapBlurPass } from 'postprocessing';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { colorRuntime } from '../colors';
import { balloonPalette } from '../balloon/palette';
import { BZ_QUALITY } from '../config';
import { isPartVisible } from '../params';
import { exitShape, portalRuntime, portalShape } from '../portal';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { framedTuning, smoothstep, tunnelView, type TunnelTuning } from '../tunnel/path';
import { TunnelWorld } from '../tunnel/TunnelWorld';
import { attachTunnelWords, hideTunnelWords, placeTunnelWords } from '../tunnel/words';
import { backgroundUniforms, FULLSCREEN_VS } from './backgroundGlsl';
import { finalWord } from './finalWord';
import { PORTAL_FS } from './portalShader';
import { srgb } from './srgb';

// Fin de /bizarre, après le mot liquide : la caméra plonge dans le trou du R (`portal.ts`). Le zoom est
// celui de la caméra : tous les calques plein écran lisent la scène en `uZoom` (fond, liquide, portail),
// la caméra 3D (éclats) rend le sous-rectangle correspondant (`setViewOffset`). Grossissement final : le
// cercle inscrit dans le trou couvre l'écran. Dans le trou, le tunnel (`tunnel/TunnelWorld.ts`, sa propre
// scène et sa caméra, rendus dans une cible linéaire HDR), point de fuite au centre du trou, avec le bloom
// de l'accueil (seuil de luminance puis flou en mips de postprocessing, comme son BloomEffect) ; sa caméra
// s'avance pendant le zoom puis le défilement la mène dans le tunnel. Mouvement réduit : pas de zoom, le
// trou s'ouvre puis le tunnel paraît en fondu, immobile. Sortie (`exitShape`) : la galaxie rosit (teinte de la
// formule), la caméra pivote vers d'où elle vient (le chemin de l'aller), puis membrane de latex et recul vers
// le col (la lumière du bout) ; au relais, le tunnel passe par-dessus le ballon vu de dedans (`Balloon.tsx`)
// et s'y fond ; col franchi (`paper`), il n'est plus dessiné : la caméra du ballon recule à travers le col.

const WHITE = new THREE.Color(1, 1, 1);

type Bloom = {
  bright: THREE.WebGLRenderTarget;
  brightPass: { scene: THREE.Scene; camera: THREE.Camera; material: LuminanceMaterial };
  blur: MipmapBlurPass;
};

/** Bloom du tunnel : parties vives de sa cible (demi-résolution), floutées en mips (lues par le portail). */
function renderBloom(gl: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, { bright, brightPass, blur }: Bloom) {
  const previous = gl.getRenderTarget();
  brightPass.material.inputBuffer = target.texture;
  gl.setRenderTarget(bright);
  gl.render(brightPass.scene, brightPass.camera);
  blur.render(gl, bright, null);
  gl.setRenderTarget(previous);
}

/** Pointeur en -1 → 1 (regard de la caméra du tunnel), relevé sur window (le DOM passe par-dessus). */
const pointer = { x: 0, y: 0 };

export function Portal() {
  const gl = useThree((s) => s.gl);
  const visiblePart = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const mesh = useRef<THREE.Mesh>(null);
  const prepared = useRef<'no' | 'compiling' | 'warm' | 'done'>('no');
  const framed = useRef<{ raw: TunnelTuning | null; key: string; tuning: TunnelTuning | null }>({ raw: null, key: '', tuning: null });

  const parts = useMemo(() => {
    const world = new TunnelWorld();
    // Tunnel en HDR linéaire ; bloom : parties vives à demi-résolution, puis flou en mips
    const hdr = { type: THREE.HalfFloatType, depthBuffer: false, stencilBuffer: false } as const;
    // Profondeur : les objets de l'espace cachent anneaux et poussière
    const target = new THREE.WebGLRenderTarget(1, 1, { ...hdr, depthBuffer: true });
    const bright = new THREE.WebGLRenderTarget(1, 1, hdr);
    const brightMaterial = new LuminanceMaterial(true);
    const brightQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), brightMaterial);
    brightQuad.frustumCulled = false;
    const brightPass = { scene: new THREE.Scene().add(brightQuad), camera: new THREE.Camera(), material: brightMaterial };
    const blur = new MipmapBlurPass();
    blur.initialize(gl, false, THREE.HalfFloatType);
    const bloom: Bloom = { bright, brightPass, blur };
    const blank = new THREE.DataTexture(new Uint8Array(1), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    blank.needsUpdate = true;
    const material = new THREE.ShaderMaterial({
      vertexShader: FULLSCREEN_VS,
      fragmentShader: PORTAL_FS,
      uniforms: {
        ...backgroundUniforms,
        uTunnel: { value: target.texture },
        uBloomMap: { value: blur.texture },
        uSdf: { value: blank as THREE.Texture },
        uSdfSize: { value: finalWord.size },
        uSdfRect: { value: finalWord.rect },
        uHole: { value: blank as THREE.Texture },
        uCounter: { value: new THREE.Vector3(0, 0, 1) },
        uCircle: { value: 0 },
        uOpen: { value: 0 },
        uCover: { value: 0 },
        uFade: { value: 0 },
        uAlpha: { value: 1 },
        uRagged: { value: 0.1 },
        uRim: { value: 1 },
        uShade: { value: 0.5 },
        uBloom: { value: 1 },
        uExposure: { value: 1 },
        uBalance: { value: new THREE.Vector3(1, 1, 1) },
        uFilmic: { value: 0.85 },
        uContrast: { value: 1 },
        uSaturation: { value: 1 },
        uLift: { value: 0 },
        uShadowTint: { value: new THREE.Vector3() },
        uShadowAmount: { value: 0 },
        uHighlightTint: { value: new THREE.Vector3() },
        uHighlightAmount: { value: 0 },
        uAberration: { value: new THREE.Vector2() },
        uAberrationStart: { value: 0.42 },
        uGrain: { value: 0 },
        uGrainFrame: { value: 0 },
        uInkLinear: { value: new THREE.Vector3(0.05, 0.05, 0.06) },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthTest: false,
      depthWrite: false,
    });
    return { world, target, bloom, blank, material, formula: new THREE.Color(), membrane: new THREE.Color(), deep: new THREE.Color() };
  }, [gl]);
  useEffect(
    () => () => {
      parts.world.dispose();
      parts.target.dispose();
      parts.bloom.bright.dispose();
      parts.bloom.brightPass.material.dispose();
      (parts.bloom.brightPass.scene.children[0] as THREE.Mesh).geometry.dispose();
      parts.bloom.blur.dispose();
      parts.blank.dispose();
      parts.material.dispose();
    },
    [parts],
  );

  useEffect(() => attachTunnelWords(), []);
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      pointer.x = (event.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      pointer.y = 1 - (event.clientY / Math.max(window.innerHeight, 1)) * 2;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, []);

  useFrame((state, delta) => {
    const quad = mesh.current;
    if (!quad) return;
    const { world, target, bloom, material } = parts;
    const { portal: p, tunnel: raw, space, balloon } = useBizarreTuning.getState();
    const bz = useBizarre.getState();
    const q = BZ_QUALITY[bz.quality];
    const W = state.size.width;
    const H = state.size.height;
    const camera = state.camera as THREE.PerspectiveCamera;
    const zoomU = backgroundUniforms.uZoom.value;

    // Réglages cadrés pour le format (portrait : hélice resserrée), géométries et cible à jour
    const key = `${W}x${H}`;
    if (framed.current.raw !== raw || framed.current.key !== key) framed.current = { raw, key, tuning: framedTuning(raw, W, H) };
    const t = framed.current.tuning as TunnelTuning;
    // Décor du demi-tour posé autour de la caméra au bout du tunnel (profondeur atteinte à la fin du défilement)
    world.build(t, { stars: q.stars, nearStars: q.nearStars, dust: q.dust, asteroids: q.asteroids, holeSteps: q.holeSteps }, W / Math.max(H, 1), space, p.tunnelSpan * t.travel);
    const pr = Math.min(state.viewport.dpr, q.tunnelDpr);
    const rw = Math.max(1, Math.round(W * pr));
    const rh = Math.max(1, Math.round(H * pr));
    if (target.width !== rw || target.height !== rh) {
      target.setSize(rw, rh);
      const bw = Math.max(1, Math.round(rw / 2));
      const bh = Math.max(1, Math.round(rh / 2));
      bloom.bright.setSize(bw, bh);
      bloom.blur.setSize(bw, bh);
    }
    bloom.brightPass.material.threshold = t.bloomThreshold;
    bloom.brightPass.material.smoothing = t.bloomSmoothing;
    bloom.blur.radius = t.bloomRadius;

    // Programmes du tunnel compilés pour la cible linéaire (sinon refaits au premier rendu), dès l'arrivée ;
    // puis un rendu à vide (tampons envoyés, programmes liés) : la première image du zoom ne saute pas
    if (prepared.current === 'no') {
      prepared.current = 'compiling';
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(target);
      gl.compileAsync(world.scene, world.camera)
        .catch(() => undefined)
        .then(() => {
          if (prepared.current === 'compiling') prepared.current = 'warm';
        });
      gl.setRenderTarget(previous);
    } else if (prepared.current === 'warm') {
      prepared.current = 'done';
      world.warm(gl, target);
      renderBloom(gl, target, bloom);
    }

    const counter = finalWord.counter;
    const zoom = portalRuntime.zoom;
    // Col franchi : le ballon, dehors, prend le relais (le tunnel n'est plus dessiné)
    const active = visiblePart && zoom > 0 && !portalRuntime.paper && !!counter && !!finalWord.sdf && !!finalWord.hole && prepared.current === 'done';
    quad.visible = active;
    if (!active || !counter) {
      if (zoomU.x !== 0 || zoomU.y !== 0 || zoomU.z !== 1) zoomU.set(0, 0, 1);
      if (camera.view?.enabled) camera.clearViewOffset();
      hideTunnelWords();
      tunnelView.primed = false;
      return;
    }

    const reduced = bz.reducedMotion;
    const still = bz.freeze || reduced;
    const shape = portalShape(zoom, p);
    // Zoom : le cercle inscrit dans le trou finit par couvrir l'écran ; le trou gagne le centre
    const end = reduced ? 1 : Math.max(1, (1.06 * Math.hypot(W / 2, H / 2)) / Math.max(counter.radius * 0.96, 1));
    const scale = Math.exp(Math.log(end) * shape.scale);
    const ox = reduced ? counter.x : THREE.MathUtils.lerp(counter.x, W / 2, shape.center);
    const oy = reduced ? counter.y : THREE.MathUtils.lerp(counter.y, H / 2, shape.center);
    const x0 = counter.x - ox / scale;
    const y0 = counter.y - oy / scale;
    zoomU.set(x0, y0, 1 / scale);
    if (Math.abs(x0) > 1e-3 || Math.abs(y0) > 1e-3 || scale !== 1) camera.setViewOffset(W, H, x0, y0, W / scale, H / scale);
    else if (camera.view?.enabled) camera.clearViewOffset();

    // Tunnel : la caméra s'avance vers l'entrée pendant le zoom, puis le défilement la mène au bout ; à la
    // sortie, elle pivote vers d'où elle vient et recule vers le col (la lumière du bout, derrière elle)
    // jusqu'à son ouverture
    const span = Math.max(p.tunnelSpan, 0.1);
    const arrival = smoothstep(portalRuntime.tunnel, span - 1.5, span - 0.1);
    const ex = exitShape(portalRuntime.exit, p);
    const depth = portalRuntime.tunnel * t.travel;
    const neck = Math.max(depth, t.lightAt - 0.55);
    const goal = reduced ? 0 : portalRuntime.exit > 0 ? depth + (neck - depth) * ex.rush : portalRuntime.tunnel > 0 ? depth : -p.approach * shape.approach;
    parts.formula.set(colorRuntime.mid).lerp(WHITE, 0.25);
    // Teintes du ballon : celles de la formule enregistrée (rose sans pastille)
    const palette = balloonPalette(balloon);
    parts.membrane.set(palette.membrane);
    parts.deep.set(palette.deep);
    world.update(
      {
        goal,
        pointerX: pointer.x,
        pointerY: pointer.y,
        delta,
        still,
        width: W,
        height: H,
        pixelRatio: rw / Math.max(W, 1),
        vanishX: reduced ? W / 2 : ox,
        vanishY: reduced ? H / 2 : oy,
        rings: reduced ? 1 : shape.rings,
        stars: reduced ? 1 : shape.stars,
        arrival,
        formula: parts.formula,
        rose: ex.rose,
        latex: ex.latex,
        membrane: parts.membrane,
        deep: parts.deep,
        neckOpen: balloon.neckOpen,
        neckLip: balloon.neckLip,
        pleats: balloon.pleats,
        back: reduced ? 0 : Math.PI * ex.pivot,
        look: reduced ? 0 : ex.pivot,
      },
      t,
      space,
    );
    const previous = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.render(world.scene, world.camera);
    gl.setRenderTarget(previous);
    renderBloom(gl, target, bloom);
    placeTunnelWords(world.camera, W, H, reduced || !portalRuntime.cover ? 0 : 1, t);

    const u = material.uniforms;
    u.uSdf.value = finalWord.sdf;
    u.uHole.value = finalWord.hole;
    (u.uCounter.value as THREE.Vector3).set(counter.x, counter.y, counter.radius);
    u.uCircle.value = finalWord.circle ? 1 : 0;
    u.uOpen.value = shape.open;
    u.uCover.value = portalRuntime.cover && !reduced ? 1 : 0;
    u.uFade.value = reduced ? smoothstep(zoom, 0.35, 0.95) : 0;
    u.uRagged.value = p.ragged;
    u.uRim.value = p.rim;
    u.uShade.value = p.shade;
    u.uBloom.value = t.bloom;
    u.uExposure.value = t.exposure;
    // Relais : le tunnel, posé par-dessus le ballon vu de dedans, s'y fond (fondu enchaîné, sans éclair)
    u.uAlpha.value = 1 - portalRuntime.handoff;
    quad.renderOrder = portalRuntime.handoff > 0 ? 7.6 : 5.8;
    // Balance des blancs de l'accueil : température (bleu ↔ ambre), teinte (vert ↔ magenta), gains linéaires
    const warm = t.temperature * 0.12;
    const tint = t.tint * 0.08;
    (u.uBalance.value as THREE.Vector3).set(1 + warm + tint * 0.5, 1 - tint, 1 - warm + tint * 0.5);
    u.uFilmic.value = t.filmic;
    u.uContrast.value = t.contrast;
    u.uSaturation.value = t.saturation;
    u.uLift.value = t.lift;
    srgb(t.shadows, u.uShadowTint.value as THREE.Vector3);
    u.uShadowAmount.value = t.shadowAmount;
    srgb(t.highlights, u.uHighlightTint.value as THREE.Vector3);
    u.uHighlightAmount.value = t.highlightAmount;
    (u.uAberration.value as THREE.Vector2).set(t.aberration, t.aberration * (W / Math.max(H, 1)));
    u.uAberrationStart.value = t.aberrationStart;
    u.uGrain.value = t.grain;
    u.uGrainFrame.value = Math.floor(world.time * t.grainRate);
  }, -1);

  return (
    <mesh ref={mesh} material={parts.material} renderOrder={5.8} frustumCulled={false} visible={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
