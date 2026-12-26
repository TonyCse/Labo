'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { LuminanceMaterial, MipmapBlurPass } from 'postprocessing';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { colorRuntime } from '../colors';
import { BALLOON_LIP } from '../balloon/geometry';
import { balloonPalette } from '../balloon/palette';
import { balloonView, walkPose } from '../balloon/view';
import { BZ_QUALITY, CAMERA } from '../config';
import { isPartVisible } from '../params';
import { exitShape, paperWalk, portalRuntime, portalShape } from '../portal';
import { RECIPE_STAGE, useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { framedTuning, NECK_GAP, neckPose, smoothstep, tunnelView, type TunnelPose, type TunnelTuning } from '../tunnel/path';
import { TunnelWorld } from '../tunnel/TunnelWorld';
import { attachTunnelWords, hideTunnelWords, placeTunnelWords } from '../tunnel/words';
import { backgroundUniforms, FULLSCREEN_VS } from './backgroundGlsl';
import { finalWord } from './finalWord';
import { PORTAL_FS } from './portalShader';
import { sceneStage } from './SceneReady';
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
// La galaxie reste vue dans le ballon (2026-12-26, demandé : « voir le contenu de la galaxie jusqu'à la
// fermeture complète du ballon ») : dès le relais, le tunnel étalonné est aussi rendu dans une image à l'échelle
// de l'écran (`graded`, `balloonView.galaxy`), lue par le shader du ballon là où l'on voit son intérieur ; col
// franchi, la caméra du tunnel est calée sur celle du ballon (`galaxyPose` : même pose au col, recul à l'échelle
// du col), jusqu'à ce que les étoiles du ballon prennent le relais (nœud fermé).

const WHITE = new THREE.Color(1, 1, 1);
/** Voile de la membrane sur le ciel du tunnel (part du latex) : léger, la galaxie reste vue au travers. */
const SKIN = 0.45;
/** Anneaux effacés de `[0]` écran avant la fin du tunnel à `[1]` écran après (le demi-tour part à 0,19). */
const RINGS_GONE = [0.75, 0.12] as const;

/** Étalonnage de la galaxie (uniforms du portail), comme dans le trou du R. */
function applyGrade(u: Record<string, THREE.IUniform>, t: TunnelTuning, W: number, H: number, time: number) {
  u.uBloom.value = t.bloom;
  u.uExposure.value = t.exposure;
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
  u.uGrainFrame.value = Math.floor(time * t.grainRate);
}

const anchor = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const neckAt: TunnelPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const mapped: TunnelPose = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
const turn = new THREE.Quaternion();
const since = new THREE.Quaternion();
const anchorInverse = new THREE.Quaternion();
const IDENTITY = new THREE.Quaternion();
const ball = new THREE.Vector3();
/**
 * Galaxie vue dans le ballon, col franchi : part des rotations de la caméra du ballon reprise par celle du tunnel
 * (en entier, elle pivote de 90° autour du ballon et regarde ailleurs dans l'espace : le trou noir sortait du
 * ballon ; un peu : la parallaxe reste) ; rayon du ballon à l'écran (part de la hauteur) sous lequel la galaxie
 * rétrécit avec lui (champ élargi, centré sur lui : elle est dedans).
 */
const GALAXY_TURN = 0.12;
const GALAXY_FIT = 0.95;

/**
 * Caméra du tunnel calée sur celle du ballon, col franchi : au col, la pose de la caméra du tunnel reculée
 * jusqu'au col (`neckPose`) ; ensuite, ses rotations et son recul, à l'échelle (la lèvre du ballon est la
 * lumière du bout, à `NECK_GAP` derrière elle) : le tunnel est dans le ballon, vu par son ouverture puis au
 * travers du latex.
 */
function galaxyPose(t: TunnelTuning, walkAtNeck: number, out: TunnelPose) {
  const camera = balloonView.camera;
  walkPose(walkAtNeck, balloonView.target.y, balloonView.distance, anchor.position, anchor.quaternion);
  neckPose(t, neckAt);
  const scale = NECK_GAP / Math.max(anchor.position.y - BALLOON_LIP.y, 0.05);
  const inverse = anchorInverse.copy(anchor.quaternion).invert();
  turn.copy(neckAt.quaternion).multiply(inverse);
  // Rotation de la caméra du ballon depuis le col (repère du monde), reprise en partie
  since.copy(camera.quaternion).multiply(inverse);
  since.slerpQuaternions(IDENTITY, since, GALAXY_TURN);
  out.position.copy(camera.position).sub(anchor.position).applyQuaternion(turn).multiplyScalar(scale).add(neckAt.position);
  out.quaternion.copy(turn).multiply(since).multiply(anchor.quaternion);
  return out;
}

/** Centre du ballon courant à l'écran (px CSS) et part du champ qu'y garde la galaxie (1 : telle quelle). */
function galaxyFrame(W: number, H: number, out: { x: number; y: number; k: number }) {
  const camera = balloonView.camera;
  ball.set(0, balloonView.body.center, 0);
  const d = Math.max(ball.distanceTo(camera.position), 1e-3);
  ball.project(camera);
  out.x = (ball.x * 0.5 + 0.5) * W;
  out.y = (0.5 - ball.y * 0.5) * H;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const r = balloonView.body.radius;
  const radiusPx = (r / Math.sqrt(Math.max(d * d - r * r, 1e-6)) / tan) * (H / 2);
  out.k = Math.min(1, Math.max(0.15, radiusPx / (GALAXY_FIT * H)));
  // Ballon plus grand que l'écran (col franchi) : point de fuite au centre, comme dans le tunnel (le centre du
  // ballon projeté en est à 5 px, la caméra du ballon étant à 0,7° de l'axe : la galaxie sautait d'autant)
  const settled = 1 - smoothstep(out.k, 0.8, 1);
  out.x = W / 2 + (out.x - W / 2) * settled;
  out.y = H / 2 + (out.y - H / 2) * settled;
  return out;
}
const framing = { x: 0, y: 0, k: 1 };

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

/** Ce que MipmapBlurPass ne déclare pas : ses deux matériaux, sa scène et sa caméra plein écran. */
type BlurInternals = {
  scene: THREE.Scene;
  camera: THREE.Camera;
  fullscreenMaterial: THREE.Material | null;
  downsamplingMaterial: THREE.Material;
  upsamplingMaterial: THREE.Material;
};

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
    // Galaxie étalonnée (sRGB, à l'échelle de l'écran) : lue par le ballon là où l'on voit son intérieur
    const graded = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false });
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
    const gradeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    gradeQuad.frustumCulled = false;
    const grade = { scene: new THREE.Scene().add(gradeQuad), camera: new THREE.Camera(), quad: gradeQuad };
    return { world, target, bloom, blank, material, graded, grade, formula: new THREE.Color(), membrane: new THREE.Color(), deep: new THREE.Color() };
  }, [gl]);

  /** Galaxie étalonnée dans `graded` (trou couvrant, opaque) ; `link` : rendu à vide (programme lié). */
  const renderGraded = (link = false) => {
    const { material, graded, grade } = parts;
    const u = material.uniforms;
    const keep = [u.uCover.value, u.uAlpha.value, u.uFade.value];
    u.uCover.value = 1;
    u.uAlpha.value = 1;
    u.uFade.value = 0;
    if (link) grade.quad.geometry.setDrawRange(0, 0);
    const previous = gl.getRenderTarget();
    gl.setRenderTarget(graded);
    gl.render(grade.scene, grade.camera);
    gl.setRenderTarget(previous);
    if (link) grade.quad.geometry.setDrawRange(0, Infinity);
    [u.uCover.value, u.uAlpha.value, u.uFade.value] = keep;
  };
  useEffect(
    () => () => {
      parts.world.dispose();
      parts.target.dispose();
      parts.bloom.bright.dispose();
      parts.bloom.brightPass.material.dispose();
      (parts.bloom.brightPass.scene.children[0] as THREE.Mesh).geometry.dispose();
      parts.bloom.blur.dispose();
      parts.blank.dispose();
      parts.graded.dispose();
      parts.grade.quad.geometry.dispose();
      parts.material.dispose();
    },
    [parts],
  );

  // Image publiée depuis un effet (StrictMode appelle le calcul de `parts` deux fois : la cible publiée doit être
  // celle qu'on rend)
  useEffect(() => {
    balloonView.galaxy.texture = parts.graded.texture;
    return () => {
      if (balloonView.galaxy.texture === parts.graded.texture) balloonView.galaxy.texture = null;
    };
  }, [parts]);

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
      parts.graded.setSize(rw, rh);
      const bw = Math.max(1, Math.round(rw / 2));
      const bh = Math.max(1, Math.round(rh / 2));
      bloom.bright.setSize(bw, bh);
      bloom.blur.setSize(bw, bh);
    }
    bloom.brightPass.material.threshold = t.bloomThreshold;
    bloom.brightPass.material.smoothing = t.bloomSmoothing;
    bloom.blur.radius = t.bloomRadius;

    // Programmes du tunnel compilés pour la cible linéaire (sinon refaits au premier rendu), une fois
    // l'accueil arrivé et le reste de la scène compilé (avant, ils retardaient l'arrivée), ou dès la formule
    // s'il ne l'est pas encore (appareil lent : sinon le zoom attendait le portail) ; puis un rendu à vide
    // (tampons envoyés, programmes liés) : la première image du zoom ne saute pas
    if (prepared.current === 'no' && (sceneStage.later || (bz.ready && bz.word >= RECIPE_STAGE))) {
      prepared.current = 'compiling';
      const previous = gl.getRenderTarget();
      gl.setRenderTarget(target);
      const jobs = [gl.compileAsync(world.scene, world.camera)];
      // Passes de l'image (parties vives, flou en mips, étalonnage dans `graded`) : cibles linéaires, mêmes
      // programmes pour toutes ; sinon compilées au rendu à vide, sur le fil principal (80 ms à la première
      // visite, sur l'accueil déjà paru)
      gl.setRenderTarget(parts.graded);
      jobs.push(gl.compileAsync(parts.grade.scene, parts.grade.camera));
      jobs.push(gl.compileAsync(bloom.brightPass.scene, bloom.brightPass.camera));
      const pass = bloom.blur as unknown as BlurInternals;
      const keep = pass.fullscreenMaterial;
      for (const m of [pass.downsamplingMaterial, pass.upsamplingMaterial]) {
        pass.fullscreenMaterial = m;
        jobs.push(gl.compileAsync(pass.scene, pass.camera));
      }
      if (keep) pass.fullscreenMaterial = keep;
      gl.setRenderTarget(previous);
      Promise.all(jobs.map((job) => job.catch(() => undefined))).then(() => {
        if (prepared.current === 'compiling') prepared.current = 'warm';
      });
    } else if (prepared.current === 'warm') {
      prepared.current = 'done';
      world.warm(gl, target);
      renderBloom(gl, target, bloom);
      renderGraded(true);
    } else if (prepared.current === 'done') {
      // Croiseur du demi-tour : chargé après le reste du tunnel, préparé image par image
      world.prepareShip(gl, target, true);
    }

    const counter = finalWord.counter;
    const zoom = portalRuntime.zoom;
    // Col franchi : le ballon, dehors, prend le relais (le tunnel n'est plus dessiné)
    portalRuntime.ready = !!counter && !!finalWord.sdf && !!finalWord.hole && prepared.current === 'done';
    const active = visiblePart && zoom > 0 && !portalRuntime.paper && portalRuntime.ready;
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
    const neck = Math.max(depth, t.lightAt - NECK_GAP);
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
        // Voile léger, retiré pendant le relais : dans le ballon, le vrai latex le remplace
        skin: ex.latex * SKIN * (1 - portalRuntime.handoff),
        light: true,
        pose: null,
        // Plus de cercles blancs au bout du tunnel : effacés sur la fin du trajet, avant le demi-tour
        ringsGone: smoothstep(portalRuntime.tunnel + portalRuntime.exit, span - RINGS_GONE[0], span + RINGS_GONE[1]),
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
    // Relais : le tunnel, posé par-dessus le ballon vu de dedans, s'y fond (fondu enchaîné, sans éclair)
    u.uAlpha.value = 1 - portalRuntime.handoff;
    quad.renderOrder = portalRuntime.handoff > 0 ? 7.6 : 5.8;
    applyGrade(u, t, W, H, world.time);
    // Le ballon vu de dedans, sous le tunnel qui s'y fond, montre la même galaxie (même image, à la même place)
    if (portalRuntime.handoff > 0 && !reduced) renderGraded();
  }, -1);

  // Col franchi : la galaxie dans le ballon, caméra du tunnel calée sur celle du ballon (après le ballon, qui pose
  // sa caméra et la part de la galaxie à la priorité -1)
  useFrame((state, delta) => {
    const { world, target, bloom, material } = parts;
    const t = framed.current.tuning;
    const bz = useBizarre.getState();
    if (!t || !visiblePart || !portalRuntime.paper || !balloonView.live || balloonView.galaxy.share <= 0.001 || bz.reducedMotion || prepared.current !== 'done') return;
    const { portal: p, balloon } = useBizarreTuning.getState();
    const { space } = useBizarreTuning.getState();
    const W = state.size.width;
    const H = state.size.height;
    parts.formula.set(colorRuntime.mid).lerp(WHITE, 0.25);
    const palette = balloonPalette(balloon);
    parts.membrane.set(palette.membrane);
    parts.deep.set(palette.deep);
    const fit = galaxyFrame(W, H, framing);
    world.update(
      {
        goal: t.lightAt - NECK_GAP,
        // Regard au pointeur gardé (même état amorti que dans le tunnel : pas de saut au col franchi)
        pointerX: pointer.x,
        pointerY: pointer.y,
        delta,
        still: bz.freeze,
        width: W,
        height: H,
        pixelRatio: target.width / Math.max(W, 1),
        vanishX: fit.x,
        vanishY: fit.y,
        rings: 1,
        stars: 1,
        arrival: 1,
        formula: parts.formula,
        rose: 1,
        latex: 1,
        membrane: parts.membrane,
        deep: parts.deep,
        neckOpen: balloon.neckOpen,
        neckLip: balloon.neckLip,
        pleats: balloon.pleats,
        back: Math.PI,
        look: 1,
        skin: 0,
        light: false,
        pose: galaxyPose(t, paperWalk(p), mapped),
        ringsGone: 1,
        fov: THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(CAMERA.fov) / 2) / fit.k)),
      },
      t,
      space,
    );
    const previous = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.render(world.scene, world.camera);
    gl.setRenderTarget(previous);
    renderBloom(gl, target, bloom);
    applyGrade(material.uniforms, t, W, H, world.time);
    renderGraded();
  }, -0.9);

  return (
    <mesh ref={mesh} material={parts.material} renderOrder={5.8} frustumCulled={false} visible={false}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}
