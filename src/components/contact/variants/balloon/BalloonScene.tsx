import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { requestShockwave, shakeCamera } from '@/components/canvas/fxRuntime';
import { useShaderMaterial } from '@/components/canvas/useShaderMaterial';
import { stageProgress } from '../../stageScroll';
import { viewRuntime } from '@/components/canvas/viewRuntime';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { PALETTE, QUALITY_PRESETS } from '@/config/experience';
import { rgbToThree, towards } from '@/lib/colors';
import { easeInOutCubic, mix, organicNoise, seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { useContactVariant } from '../../contactVariant';
import { playPop, playPuff, playSqueak, playToc, playWhee } from '../../sound';
import type { ContactVariantProps } from '../types';
import { announcePop, balloonColor, balloonRuntime, resetBalloonState, SPLASH_RAYS, splashRays } from './balloonState';
import { StringSim } from './BalloonString';
import { BALLOON_KNOT_Y, createBalloonGeometry, createPushpinGeometries, createShredGeometry } from './geometry';
import { PopBurst } from './PopBurst';
import { BACKDROP_FS, BACKDROP_VS, LATEX_FRAGMENT, LATEX_VERTEX } from './shaders';

// Variante « ballon » (partie 3D). Au bout du tunnel, la lumière vire au rose et devient un petit
// ballon ; une punaise tombe et se plante en haut. Au défilement (scène épinglée, plage libre),
// le ballon gonfle par paliers (jiggle), s'envole vers la punaise, s'y creuse, frémit… et éclate
// une seule fois au seuil : gouttes, lambeaux, onde de choc, secousse, éclair, fond rose. Le DOM
// pose la tache (Splats) et le formulaire apparaît en son centre.

type Phase = 'idle' | 'live' | 'popped';
type Hover = 'none' | 'body' | 'string';

const smooth = (t: number) => t * t * (3 - 2 * t);
const smoothstep = (x: number, a: number, b: number) => smooth(THREE.MathUtils.clamp((x - a) / (b - a), 0, 1));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

function bounceOut(t: number) {
  const n = 7.5625;
  const d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
}

/** Clic ou survol sur un élément d'interface posé par-dessus le canvas : la scène l'ignore. */
function overInterface(target: EventTarget | null) {
  return target instanceof Element && target.closest('a, button, input, select, textarea, label, [data-ui]') !== null;
}

function createLatexUniforms() {
  return {
    uTime: { value: 0 },
    uWobble: { value: 0 },
    uDent: { value: 0 },
    uDeflate: { value: 0 },
    uColor: { value: new THREE.Color() },
    uThin: { value: new THREE.Color() },
    uInflate: { value: 0 },
    uThinning: { value: 0.5 },
    uTranslucency: { value: 0.2 },
    uHighlight: { value: 1 },
    uRim: { value: 0.7 },
    uSelfLight: { value: 0.3 },
    uGlow: { value: 0 },
    uAlpha: { value: 1 },
    uTheme: { value: 0 },
  };
}

type LatexUniforms = ReturnType<typeof createLatexUniforms>;

function createLatex(uniforms: LatexUniforms) {
  return new CustomShaderMaterial({
    baseMaterial: THREE.MeshPhysicalMaterial,
    vertexShader: LATEX_VERTEX,
    fragmentShader: LATEX_FRAGMENT,
    uniforms,
    transparent: true,
    roughness: 0.3,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    sheen: 0.6,
    sheenRoughness: 0.45,
    sheenColor: new THREE.Color('#ffd0e6'),
    envMapIntensity: 0.9,
  });
}

/** Couleurs dérivées du rose (ou de la formule) : latex, latex mince, fond clair et sombre, gouttes. */
function applyColors(
  color: string,
  latex: LatexUniforms[],
  backdrop: { light: THREE.Color; dark: THREE.Color },
  drops: THREE.MeshPhysicalMaterial,
  shreds: THREE.MeshStandardMaterial,
) {
  latex.forEach((u) => {
    u.uColor.value.set(color);
    rgbToThree(towards(color, '#ffffff', 0.38), u.uThin.value);
  });
  // Fonds : mélange linéaire (en OKLCH, la teinte du blanc cassé tirerait le rose vers le beige)
  backdrop.light.set(color).lerp(PAPER, 0.68);
  backdrop.dark.set(color).lerp(NIGHT, 0.82);
  drops.color.set(color);
  drops.emissive.set(color).multiplyScalar(0.28);
  shreds.color.set(color);
  shreds.emissive.set(color).multiplyScalar(0.22);
}

const PAPER = new THREE.Color(PALETTE.paper);
const NIGHT = new THREE.Color(PALETTE.night);
const PIN_LIGHT = new THREE.Color('#1b2a55');
const PIN_DARK = new THREE.Color('#5d7fe0');
const STRING_LIGHT = new THREE.Color('#2a1720');
const STRING_DARK = new THREE.Color('#f3dce8');

const world = new THREE.Vector3();
const projected = new THREE.Vector3();
const knot = new THREE.Vector3();
const hand = new THREE.Vector3();
const ndc = new THREE.Vector3();
const ray = new THREE.Ray();

export default function BalloonScene({ events, revealForm, replayKey }: ContactVariantProps) {
  const quality = useLab((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const cameraRef = useRef(camera);
  const sizeRef = useRef(size);
  useEffect(() => {
    cameraRef.current = camera;
    sizeRef.current = size;
  }, [camera, size]);

  const root = useRef<THREE.Group>(null);
  const balloon = useRef<THREE.Mesh>(null);
  const pin = useRef<THREE.Group>(null);
  const stringMesh = useRef<THREE.Mesh>(null);
  const thanks = useRef<THREE.Mesh>(null);
  const thanksStringMesh = useRef<THREE.Mesh>(null);
  const backdrop = useRef<THREE.Mesh>(null);

  // Ressources three : créées une fois, libérées au démontage (changement de variante)
  const assets = useMemo(() => {
    const latex = createLatexUniforms();
    const thanksLatex = createLatexUniforms();
    const pinGeometries = createPushpinGeometries();
    return {
      balloonGeometry: createBalloonGeometry(),
      shredGeometry: createShredGeometry(),
      pinBody: pinGeometries.body,
      pinNeedle: pinGeometries.needle,
      latex,
      thanksLatex,
      balloonMaterial: createLatex(latex),
      thanksMaterial: createLatex(thanksLatex),
      pinMaterial: new THREE.MeshPhysicalMaterial({
        color: '#1b2a55',
        roughness: 0.32,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
      }),
      needleMaterial: new THREE.MeshStandardMaterial({ color: '#a7aebb', metalness: 1, roughness: 0.25 }),
      stringMaterial: new THREE.MeshBasicMaterial({ color: '#2a1720', toneMapped: false }),
      dropMaterial: new THREE.MeshPhysicalMaterial({ roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 }),
      shredMaterial: new THREE.MeshStandardMaterial({ roughness: 0.45, side: THREE.DoubleSide }),
      backdropLight: new THREE.Color(),
      backdropDark: new THREE.Color(),
    };
  }, []);
  useEffect(
    () => () => {
      assets.balloonGeometry.dispose();
      assets.shredGeometry.dispose();
      assets.pinBody.dispose();
      assets.pinNeedle.dispose();
      assets.balloonMaterial.dispose();
      assets.thanksMaterial.dispose();
      assets.pinMaterial.dispose();
      assets.needleMaterial.dispose();
      assets.stringMaterial.dispose();
      assets.dropMaterial.dispose();
      assets.shredMaterial.dispose();
    },
    [assets],
  );

  const stringPoints = Math.round(useTuning((s) => s.balloon.stringPoints));
  const string = useMemo(() => new StringSim(Math.max(stringPoints, 4)), [stringPoints]);
  useEffect(() => () => string.dispose(), [string]);
  const thanksString = useMemo(() => new StringSim(9), []);
  useEffect(() => () => thanksString.dispose(), [thanksString]);

  const burst = useMemo(
    () => new PopBurst(preset.balloonDrops, preset.balloonShreds, assets.shredGeometry, assets.dropMaterial, assets.shredMaterial),
    [preset.balloonDrops, preset.balloonShreds, assets],
  );
  useEffect(() => () => burst.dispose(), [burst]);

  const { material: backdropMaterial, uniforms: backdropUniforms } = useShaderMaterial(() => ({
    vertexShader: BACKDROP_VS,
    fragmentShader: BACKDROP_FS,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uColor: { value: new THREE.Color() },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
      uAspect: { value: 1 },
      uRadius: { value: 0 },
      uAlpha: { value: 0 },
      uTime: { value: 0 },
    },
  }));

  // Couleur : rose (ou formule de la recette, option `useRecipeColor`)
  useEffect(() => {
    const apply = () =>
      applyColors(
        balloonColor(),
        [assets.latex, assets.thanksLatex],
        { light: assets.backdropLight, dark: assets.backdropDark },
        assets.dropMaterial,
        assets.shredMaterial,
      );
    apply();
    const offRecipe = useLab.subscribe((s) => s.recipeColor, apply);
    const offTuning = useTuning.subscribe((s, previous) => {
      if (s.balloon.color !== previous.balloon.color || s.balloon.useRecipeColor !== previous.balloon.useRecipeColor) apply();
    });
    return () => {
      offRecipe();
      offTuning();
    };
  }, [assets]);

  /** État vivant de la scène (hors React). */
  const sim = useRef({
    time: 0,
    phase: 'idle' as Phase,
    introAt: -1,
    viaTunnel: false,
    tocDone: false,
    pos: new THREE.Vector2(0, -10),
    vel: new THREE.Vector2(),
    jiggle: 0,
    jiggleVel: 0,
    level: -1,
    puff: 0,
    lastP: 0,
    sizeR: 0,
    poppedAt: -1,
    popInstant: false,
    stringFree: false,
    flash: 0,
    hover: 'none' as Hover,
    dragging: false,
    drag: new THREE.Vector2(),
    /** Point de la ficelle saisi (indice) ; la ficelle se tient là, pas forcément par le bout. */
    held: 0,
    hitIndex: 0,
    thanksAt: -1,
    thanksFresh: false,
    revealTimer: 0,
    stringReady: false,
  });

  const setHover = (hover: Hover) => {
    const s = sim.current;
    if (s.hover === hover) return;
    s.hover = hover;
    const html = document.documentElement;
    if (hover === 'none') delete html.dataset.balloon;
    else html.dataset.balloon = hover;
  };

  const reset = () => {
    const s = sim.current;
    window.clearTimeout(s.revealTimer);
    s.phase = 'idle';
    s.introAt = -1;
    s.tocDone = false;
    s.level = -1;
    s.puff = 0;
    s.jiggle = 0;
    s.jiggleVel = 0;
    s.poppedAt = -1;
    s.stringFree = false;
    s.stringReady = false;
    s.dragging = false;
    s.flash = 0;
    s.thanksAt = -1;
    universeRuntime.flash = 0;
    burst.stop();
    resetBalloonState();
    setHover('none');
  };

  // « Rejouer » : retour au ballon dégonflé, l'intro se rejoue (depuis le bas)
  useEffect(() => {
    if (replayKey > 0) reset();
    // reset : fonction de la scène, stable dans les faits (refs)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayKey]);

  // Démontage : rien ne reste (minuteurs, attributs, éclair, tache)
  useEffect(
    () => () => {
      window.clearTimeout(sim.current.revealTimer);
      universeRuntime.flash = 0;
      resetBalloonState();
      delete document.documentElement.dataset.balloon;
    },
    [],
  );

  // Formulaire envoyé : un petit ballon neuf s'envole avec « Merci ! »
  useEffect(
    () =>
      events.subscribe((event) => {
        if (event.type !== 'submitSuccess') return;
        sim.current.thanksAt = sim.current.time;
        sim.current.thanksFresh = true;
        playWhee();
      }),
    [events],
  );

  /** Point du plan z = 0 sous le pointeur (px CSS). */
  const pointerToWorld = (clientX: number, clientY: number, target: THREE.Vector3) => {
    const cam = cameraRef.current;
    const { width, height } = sizeRef.current;
    ndc.set((clientX / width) * 2 - 1, 1 - (clientY / height) * 2, 0.5).unproject(cam);
    ray.origin.copy(cam.position);
    ray.direction.copy(ndc).sub(cam.position).normalize();
    const t = -ray.origin.z / ray.direction.z;
    return target.copy(ray.direction).multiplyScalar(t).add(ray.origin);
  };

  /** Le pointeur (px) touche-t-il le ballon, ou passe-t-il près de la ficelle ? */
  const hitTest = (x: number, y: number): Hover => {
    const s = sim.current;
    if (s.phase !== 'live') return 'none';
    const a = balloonRuntime.anchor;
    if (a.visible) {
      const dx = x - a.x;
      const dy = (y - a.y) * 0.92;
      if (dx * dx + dy * dy < a.r * a.r * 0.92) return 'body';
    }
    const points = balloonRuntime.string;
    for (let i = 0; i < balloonRuntime.stringCount - 1; i++) {
      const ax = points[i * 2];
      const ay = points[i * 2 + 1];
      const bx = points[i * 2 + 2];
      const by = points[i * 2 + 3];
      const vx = bx - ax;
      const vy = by - ay;
      const t = THREE.MathUtils.clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
      const px = ax + vx * t - x;
      const py = ay + vy * t - y;
      // Toute la ficelle sauf le nœud (souvent seule sa partie haute est à l'écran)
      if (i >= 1 && px * px + py * py < 22 * 22) {
        s.hitIndex = t < 0.5 ? i : i + 1;
        return 'string';
      }
    }
    return 'none';
  };

  // Interactions (écouteurs DOM : le canvas est sous la page) : survol, clic = « pouf », ficelle
  useEffect(() => {
    const s = sim.current;
    const onMove = (event: PointerEvent) => {
      if (s.dragging) {
        pointerToWorld(event.clientX, event.clientY, hand);
        s.drag.set(hand.x, hand.y);
        return;
      }
      if (event.pointerType === 'touch') return;
      setHover(overInterface(event.target) ? 'none' : hitTest(event.clientX, event.clientY));
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType === 'touch' || overInterface(event.target)) return;
      if (hitTest(event.clientX, event.clientY) !== 'string') return;
      event.preventDefault();
      s.dragging = true;
      s.held = s.hitIndex;
      pointerToWorld(event.clientX, event.clientY, hand);
      s.drag.set(hand.x, hand.y);
      document.documentElement.dataset.balloon = 'drag';
    };
    const onUp = () => {
      if (!s.dragging) return;
      s.dragging = false;
      s.hover = 'none';
      delete document.documentElement.dataset.balloon;
    };
    const onClick = (event: MouseEvent) => {
      if (overInterface(event.target) || hitTest(event.clientX, event.clientY) !== 'body') return;
      // « Pouf » : un palier de plus, avec jiggle
      const steps = Math.max(1, Math.round(useTuning.getState().balloon.steps));
      s.puff = Math.min(s.puff + 1, steps);
      s.jiggleVel += useTuning.getState().balloon.jiggleImpulse * 1.3;
      playPuff();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('click', onClick);
    };
    // pointerToWorld, hitTest, setHover : lisent des refs
  }, []);

  useFrame((state, delta) => {
    const g = root.current;
    const mesh = balloon.current;
    if (!g || !mesh) return;
    const s = sim.current;
    const t = useTuning.getState().balloon;
    const reduced = useLab.getState().reducedMotion;
    const u = universeRuntime;
    const universe = scrollRuntime.universe;
    const p = stageProgress.current;

    // Retour dans le tunnel : tout se réinitialise (ballon dégonflé)
    if (universe < 0.3 && s.phase !== 'idle') reset();
    g.visible = u.reveal > 0.002;
    if (!g.visible) {
      balloonRuntime.anchor.visible = false;
      return;
    }

    const dt = Math.min(delta, 1 / 30);
    s.time += dt;
    const time = s.time;
    const { aspect, portrait, tanHalfFov, distance, targetY } = viewRuntime;
    const halfH = distance * tanHalfFov;
    const halfW = halfH * aspect;
    const R = Math.min(t.radiusHeight * halfH, t.radiusWidth * halfW);
    const pinLength = Math.min(t.pinLength * halfH, 0.5 * halfW);
    const pinTop = targetY + halfH * 0.985;
    const tipY = pinTop - pinLength;
    const steps = Math.max(1, Math.round(t.steps));
    const theme = flaskRuntime.theme;
    const pxPerUnit = state.size.height / (2 * halfH);

    // Entrée : la punaise tombe, le ballon arrive (de la lumière du tunnel, ou du bas)
    if (s.phase === 'idle' && u.reveal > 0.5) {
      s.phase = 'live';
      s.introAt = time;
      s.viaTunnel = u.whiteout > 0.25 && !reduced;
      s.tocDone = reduced;
      s.level = -1;
      s.lastP = p;
      s.stringReady = false;
      // Arrivée directe au formulaire (menu, focus clavier) : l'explosion est déjà passée
      if (p >= t.popAt) pop(true);
    }

    // Chorégraphie au défilement : paliers de gonflage, envol, tension
    const inflateF = THREE.MathUtils.clamp(p / t.inflateEnd, 0, 1);
    const x = inflateF * steps;
    const stepIndex = Math.min(Math.floor(x + 1e-4), steps);
    const stepped = stepIndex >= steps ? steps : stepIndex + smoothstep(x - stepIndex, 0, 0.32);
    const level = Math.min(1, stepped / steps + (p < t.inflateEnd ? s.puff / steps : 0));
    const fly = smoothstep(p, t.inflateEnd, t.flyEnd);
    const tension = reduced ? 0 : smoothstep(p, t.flyEnd, t.popAt);
    const sizeK = reduced ? 1 : mix(mix(t.startSize, t.inflatedSize, level), 1, fly);
    const sizeR = sizeK * R;
    s.sizeR = sizeR;
    const yLow = targetY - halfH * mix(0.36, 0.14, portrait);
    const yMid = targetY - halfH * mix(0.16, 0.02, portrait);
    const yTouch = tipY - sizeR;
    // En gonflant, le ballon remonte assez pour garder son nœud à l'écran
    const restY = Math.max(mix(yLow, yMid, level), targetY - halfH * 0.8 + sizeR * 1.45);
    const homeY = reduced ? yTouch : mix(restY, yTouch, easeInOutCubic(fly)) + tension * t.dent * sizeR * 0.55;
    const sway = reduced ? 0 : organicNoise(time * 0.45, 3) * t.sway * halfW * (0.35 + fly) * (1 - tension * 0.8);

    // Jiggle à chaque palier franchi (en montant), couinement du latex
    if (s.phase === 'live' && !reduced) {
      const reached = Math.min(stepIndex + s.puff, steps);
      if (s.level >= 0 && reached > s.level) {
        s.jiggleVel += t.jiggleImpulse;
        playSqueak(0.8 + reached * 0.12);
      }
      s.level = reached;
    }
    s.jiggleVel += (-t.jiggleStiffness * s.jiggle - t.jiggleDamping * s.jiggleVel) * dt;
    s.jiggle += s.jiggleVel * dt;
    if (reduced) s.jiggle = 0;

    // Ballon : ressort vers sa place (ou vers la main qui tient la ficelle), entrée blendée
    const stringLength = t.stringLength * halfH;
    let targetX = sway;
    let targetY2 = homeY;
    if (s.dragging) {
      // Le ballon flotte au-dessus de la main, à la longueur de ficelle saisie
      const grabbed = (s.held / Math.max(string.count - 1, 1)) * stringLength;
      targetX = s.drag.x;
      targetY2 = s.drag.y + grabbed * 0.9 + sizeR * 1.36;
    }
    if (reduced) {
      s.pos.set(targetX, targetY2);
      s.vel.set(0, 0);
    } else {
      s.vel.x += ((targetX - s.pos.x) * t.follow - s.vel.x * t.followDamping) * dt;
      s.vel.y += ((targetY2 - s.pos.y) * t.follow - s.vel.y * t.followDamping) * dt;
      s.pos.addScaledVector(s.vel, dt);
    }
    let bx = s.pos.x;
    let by = s.pos.y;
    let glow = 0;
    let introScale = 1;
    if (s.introAt >= 0 && !reduced) {
      const k = easeOutCubic(THREE.MathUtils.clamp((time - s.introAt - 0.12) / 1.15, 0, 1));
      if (k < 1) {
        const fromY = s.viaTunnel ? targetY + halfH * 0.18 : yLow - halfH * 1.05;
        bx = mix(0, bx, k);
        by = mix(fromY, by, k);
        if (s.viaTunnel) {
          glow = 1 - k;
          introScale = mix(0.25, 1, k);
        }
        s.pos.set(bx, by);
        s.vel.set(0, 0);
        // Ficelle droite sous le ballon pendant l'arrivée (elle ne traîne pas depuis la lumière)
        s.stringReady = false;
      }
    }
    // Frémissement contre la pointe
    const shiver = tension * t.shiver * R;
    bx += Math.sin(time * 71) * shiver;
    by += Math.cos(time * 53) * shiver * 0.5;

    const popped = s.phase === 'popped';
    mesh.visible = !popped;
    if (!popped) {
      const deflate = reduced ? 0 : 1 - smoothstep(level + fly, 0, 0.55);
      const j = s.jiggle;
      const sx = sizeR * introScale * (1 + j * 0.11 - deflate * 0.12);
      const sy = sizeR * introScale * (1 - j * 0.09 + deflate * 0.1);
      mesh.position.set(bx, by, 0);
      mesh.scale.set(sx, sy, sx);
      const lean = reduced ? 0 : THREE.MathUtils.clamp(-s.vel.x / Math.max(R, 1e-3) * 0.12, -0.4, 0.4);
      mesh.rotation.set(0, 0, lean + (reduced ? 0 : organicNoise(time * 0.6, 9) * 0.05 * (1 - tension)));
      const lu = assets.latex;
      lu.uTime.value = reduced ? 0 : time;
      lu.uWobble.value = reduced ? 0 : Math.min(1, Math.abs(j) * 2.2 + tension * 0.35);
      lu.uDent.value = tension * t.dent;
      lu.uDeflate.value = deflate * 0.7;
      lu.uInflate.value = sizeK;
      lu.uThinning.value = t.thinning;
      lu.uTranslucency.value = t.translucency;
      lu.uHighlight.value = t.highlight;
      lu.uRim.value = t.rim;
      lu.uSelfLight.value = t.selfLight + theme * 0.25;
      lu.uGlow.value = glow;
      lu.uAlpha.value = 1;
      lu.uTheme.value = theme;

      // Explosion : seuil franchi au défilement, ou ballon amené contre la pointe à la main
      if (s.phase === 'live' && s.introAt >= 0 && time - s.introAt > 0.4) {
        const jumped = p - s.lastP > 0.12;
        const top = by + sizeR;
        const pressed = s.dragging && top > tipY - sizeR * 0.02 && Math.abs(bx) < sizeR * 0.45;
        // Mouvement réduit : ballon gonflé immobile, puis fondu vers l'état éclaté
        const settled = reduced && time - s.introAt > 1.6;
        // Formulaire révélé d'avance (focus clavier) : l'explosion est sautée
        const skipped = useContactVariant.getState().formRevealed;
        if (p >= t.popAt || pressed || settled || skipped) {
          // Saut (lien, clavier, mouvement réduit) : tache posée au centre, derrière le formulaire
          const instant = reduced || skipped || (jumped && !pressed);
          if (instant) pop(true);
          else pop(false, bx, by, sizeR);
        }
      }
    }
    s.lastP = p;

    // Punaise : chute, rebond (« toc »), vibration ; plantée en haut au centre
    const pinGroup = pin.current;
    if (pinGroup) {
      let pinY = tipY;
      let pinTilt = 0;
      if (s.introAt >= 0 && !reduced) {
        const k = THREE.MathUtils.clamp((time - s.introAt) / 0.62, 0, 1);
        pinY = tipY + (1 - bounceOut(k)) * halfH * 0.75;
        if (k >= 0.36 && !s.tocDone) {
          s.tocDone = true;
          playToc();
        }
        const after = time - s.introAt - 0.62;
        if (after > 0) pinTilt = 0.16 * Math.exp(-after * 6) * Math.sin(after * 34);
      }
      pinGroup.position.set(0, pinY, 0.02);
      pinGroup.scale.setScalar(pinLength);
      pinGroup.rotation.set(0, 0.6, pinTilt);
      assets.pinMaterial.color.copy(PIN_LIGHT).lerp(PIN_DARK, theme * 0.7);
    }

    // Ficelle : accrochée au nœud ; lâchée après l'explosion (elle tombe)
    const strMesh = stringMesh.current;
    if (strMesh) {
      if (!popped) mesh.updateMatrixWorld();
      knot.set(0, BALLOON_KNOT_Y, 0).applyMatrix4(mesh.matrixWorld);
      if (!s.stringReady) {
        string.reset(knot.x, knot.y, knot.z, stringLength * introScale);
        s.stringReady = true;
      }
      const holding = s.dragging ? hand.set(s.drag.x, s.drag.y, 0) : null;
      const free = popped && !s.popInstant;
      string.step(dt, popped ? null : knot, holding, {
        gravity: halfH * (free ? 2.6 : 1.6),
        damping: t.stringDamping,
        iterations: Math.round(t.stringIterations),
        wind: reduced ? 0 : halfH * 0.9,
        time,
        held: Math.min(Math.max(s.held, 1), string.count - 1),
      });
      string.updateGeometry(Math.max(halfH * 0.0045, 0.002));
      strMesh.visible = !popped || (free && time - s.poppedAt < 1.6);
      assets.stringMaterial.color.copy(STRING_LIGHT).lerp(STRING_DARK, theme);
      // Ficelle à l'écran (prise à la souris)
      const count = Math.min(string.count, 32);
      for (let i = 0; i < count; i++) {
        projected.set(string.points[i * 3], string.points[i * 3 + 1], string.points[i * 3 + 2]).project(state.camera);
        balloonRuntime.string[i * 2] = (projected.x * 0.5 + 0.5) * state.size.width;
        balloonRuntime.string[i * 2 + 1] = (0.5 - projected.y * 0.5) * state.size.height;
      }
      balloonRuntime.stringCount = popped ? 0 : count;
    }

    // Ballon à l'écran (note manuscrite, survol, clic)
    world.set(bx, by, 0).project(state.camera);
    const a = balloonRuntime.anchor;
    a.x = (world.x * 0.5 + 0.5) * state.size.width;
    a.y = (0.5 - world.y * 0.5) * state.size.height;
    a.r = sizeR * introScale * pxPerUnit;
    a.visible = !popped;
    world.set(0, tipY, 0).project(state.camera);
    balloonRuntime.pin.x = (world.x * 0.5 + 0.5) * state.size.width;
    balloonRuntime.pin.y = (0.5 - world.y * 0.5) * state.size.height;

    // Après l'explosion : fond rose qui se répand depuis le point d'impact, éclair qui retombe
    const bu = backdropUniforms;
    if (popped) {
      const age = time - s.poppedAt;
      const spread = s.popInstant ? 1 : easeOutCubic(THREE.MathUtils.clamp(age / 0.85, 0, 1));
      bu.uRadius.value = spread * 2.4;
      bu.uAlpha.value = s.popInstant ? Math.min(1, age / 0.6) * 0.92 : 0.92;
    } else {
      bu.uAlpha.value = 0;
    }
    bu.uAspect.value = aspect;
    bu.uTime.value = time;
    bu.uColor.value.copy(assets.backdropLight).lerp(assets.backdropDark, theme);
    if (backdrop.current) backdrop.current.visible = bu.uAlpha.value > 0.001;
    s.flash = Math.max(0, s.flash - dt * 3.2);
    u.flash = s.flash;
    burst.update(dt, halfH * 2.2);

    // Petit ballon de remerciement : s'envole sur le côté avec son étiquette « Merci ! »
    const tb = thanks.current;
    const tsMesh = thanksStringMesh.current;
    if (tb && tsMesh) {
      const age = s.thanksAt >= 0 ? time - s.thanksAt : -1;
      const flying = age >= 0 && age < 7;
      tb.visible = flying;
      tsMesh.visible = flying;
      balloonRuntime.tag.visible = flying;
      if (flying) {
        const small = Math.min(halfH * 0.13, halfW * 0.16);
        const side = -halfW * (portrait > 0.5 ? 0.55 : 0.74);
        const tx = side + organicNoise(age * 0.7, 21) * halfW * 0.06;
        const ty = targetY - halfH * 1.35 + age * halfH * 0.62 + Math.sin(age * 2.1) * small * 0.1;
        tb.position.set(tx, ty, 0.3);
        tb.scale.setScalar(small);
        tb.rotation.set(0, 0, Math.sin(age * 1.7) * 0.12);
        tb.updateMatrixWorld();
        knot.set(0, BALLOON_KNOT_Y, 0).applyMatrix4(tb.matrixWorld);
        if (s.thanksFresh) {
          s.thanksFresh = false;
          thanksString.reset(knot.x, knot.y, knot.z, halfH * 0.42);
        }
        thanksString.step(dt, knot, null, { gravity: halfH * 1.4, damping: 0.98, iterations: 8, wind: halfH * 0.7, time });
        thanksString.updateGeometry(Math.max(halfH * 0.0035, 0.0015));
        const tu = assets.thanksLatex;
        tu.uTime.value = time;
        tu.uWobble.value = 0.15;
        tu.uInflate.value = 1;
        tu.uThinning.value = t.thinning;
        tu.uTranslucency.value = t.translucency;
        tu.uHighlight.value = t.highlight;
        tu.uRim.value = t.rim;
        tu.uSelfLight.value = t.selfLight + theme * 0.25;
        tu.uAlpha.value = 1;
        thanksString.end(world).project(state.camera);
        balloonRuntime.tag.x = (world.x * 0.5 + 0.5) * state.size.width;
        balloonRuntime.tag.y = (0.5 - world.y * 0.5) * state.size.height;
        const k = (thanksString.count - 2) * 3;
        balloonRuntime.tag.angle = Math.atan2(
          thanksString.points[k + 3] - thanksString.points[k],
          -(thanksString.points[k + 4] - thanksString.points[k + 1]),
        );
      }
    }

    /** Explosion (une seule fois) ; `instant` : état final posé d'emblée (saut, mouvement réduit). */
    function pop(instant: boolean, cx = 0, cy = targetY, radius = R) {
      s.phase = 'popped';
      s.poppedAt = time;
      s.popInstant = instant;
      s.dragging = false;
      setHover('none');
      world.set(cx, cy, 0).project(state.camera);
      announcePop({
        x: (world.x * 0.5 + 0.5) * state.size.width,
        y: (0.5 - world.y * 0.5) * state.size.height,
        r: radius * pxPerUnit,
        instant,
      });
      backdropUniforms.uCenter.value.set(world.x * 0.5 + 0.5, world.y * 0.5 + 0.5);
      if (!instant) {
        burst.spawn(projected.set(cx, cy, 0), radius, splashRays(SPLASH_RAYS), t.dropSpeed, seededRandom(Math.floor(time * 1000)));
        requestShockwave(cx, cy, 0);
        shakeCamera(t.shake * halfH * 0.1);
        s.flash = t.flash;
        playPop();
      }
      window.clearTimeout(s.revealTimer);
      s.revealTimer = window.setTimeout(revealForm, instant ? 0 : t.formDelay * 1000);
    }
  }, -1);

  return (
    <group ref={root} visible={false} userData={{ precompile: true }}>
      {/* Fond rose (après l'explosion) : derrière tout le reste de la scène */}
      <mesh ref={backdrop} material={backdropMaterial} renderOrder={-950} frustumCulled={false} visible={false} userData={{ precompile: true }}>
        <planeGeometry args={[2, 2]} />
      </mesh>
      <mesh ref={balloon} geometry={assets.balloonGeometry} material={assets.balloonMaterial} renderOrder={-300} frustumCulled={false} />
      <mesh ref={stringMesh} geometry={string.geometry} material={assets.stringMaterial} renderOrder={-310} frustumCulled={false} />
      <group ref={pin}>
        <mesh geometry={assets.pinBody} material={assets.pinMaterial} />
        <mesh geometry={assets.pinNeedle} material={assets.needleMaterial} />
      </group>
      <primitive object={burst.drops} />
      <primitive object={burst.shreds} />
      <mesh ref={thanks} geometry={assets.balloonGeometry} material={assets.thanksMaterial} renderOrder={-300} frustumCulled={false} visible={false} userData={{ precompile: true }} />
      <mesh ref={thanksStringMesh} geometry={thanksString.geometry} material={assets.stringMaterial} frustumCulled={false} visible={false} userData={{ precompile: true }} />
    </group>
  );
}
