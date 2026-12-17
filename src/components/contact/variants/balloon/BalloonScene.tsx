import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { requestShockwave, shakeCamera } from '@/components/canvas/fxRuntime';
import { stageProgress } from '../../stageScroll';
import { viewRuntime } from '@/components/canvas/viewRuntime';
import { flaskRuntime } from '@/components/flask/flaskRuntime';
import { universeRuntime } from '@/components/universe/universeRuntime';
import { QUALITY_PRESETS } from '@/config/experience';
import { rgbToThree, towards } from '@/lib/colors';
import { easeInOutCubic, mix, organicNoise, seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useCursor } from '@/store/useCursor';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { playPop, playPuff, playSqueak } from '../../sound';
import { announcePop, balloonColor, balloonRuntime, resetBalloonState, SPLASH_RAYS, splashRays } from './balloonState';
import { StringSim } from './BalloonString';
import {
  BALLOON_KNOT_Y,
  createBalloonGeometry,
  createKnotGeometry,
  createPushpinGeometries,
  createShadowGeometry,
  createShredGeometry,
} from './geometry';
import { PopBurst } from './PopBurst';
import { LATEX_FRAGMENT, LATEX_VERTEX, PIN_SHADOW_FS, PIN_SHADOW_VS } from './shaders';

// Scène du ballon (partie 3D). T2 : au bout du tunnel, la lumière rose se condense en petit ballon
// dégonflé ; la punaise est déjà plantée en haut. Au défilement (plage libre), le ballon gonfle par
// paliers (jiggle) ; le latex s'amincit et laisse deviner les cartes dont il est rempli. Il s'envole
// vers la punaise, s'y creuse, frémit… et éclate au seuil (T3) : déchirure partie de la pointe
// (~120 ms), lambeaux, gouttes, onde de choc, secousse, éclair, et les cartes jaillissent
// (`universeRuntime.popped`). En remontant avant le seuil, il se reforme et les cartes y retournent.

type Phase = 'idle' | 'live' | 'popped';
type Hover = 'none' | 'body' | 'string';

const smooth = (t: number) => t * t * (3 - 2 * t);
const smoothstep = (x: number, a: number, b: number) => smooth(THREE.MathUtils.clamp((x - a) / (b - a), 0, 1));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t: number) => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2);

/** Déchirure du latex (s) : elle part de la punaise et fait le tour du ballon. */
const TEAR_DURATION = 0.12;
/** Après l'explosion, la scène (punaise, lambeaux) s'efface derrière les cartes (s). */
const AFTER_POP = 2.6;
/** Cartes devinées dans le ballon (le mot CONTACT). */
const SILHOUETTES = 7;

/** Clic ou survol sur un élément d'interface posé par-dessus le canvas : la scène l'ignore. */
function overInterface(target: EventTarget | null) {
  return target instanceof Element && target.closest('a, button, input, select, textarea, label, [data-ui]') !== null;
}

/** Fenêtre reflétée dans le vernis du latex : en haut à gauche, vers la caméra (repère vue). */
const WINDOW_DIR = new THREE.Vector3(-0.62, 0.7, 0.36).normalize();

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
    uPale: { value: 0 },
    uTransmission: { value: 0.7 },
    uThickness: { value: 0.12 },
    uRoughness: { value: 0.16 },
    uRoughNoise: { value: 0.14 },
    uWindow: { value: 1.5 },
    uWindowDir: { value: WINDOW_DIR },
    uRim: { value: 0.7 },
    uSelfLight: { value: 0.3 },
    uGlow: { value: 0 },
    uAlpha: { value: 1 },
    uTheme: { value: 0 },
    uTear: { value: 0 },
    uSilhouette: { value: 0 },
    uCards: { value: Array.from({ length: SILHOUETTES }, () => new THREE.Vector4()) },
    uCardHalf: { value: new THREE.Vector2(0.16, 0.23) },
  };
}

type LatexUniforms = ReturnType<typeof createLatexUniforms>;

/**
 * Latex physique : vernis net (clearcoat), rugosité bruitée, sheen, transmission rose (l'atténuation
 * teinte la lumière qui traverse ; épaisseur et part transmise varient dans le shader). Double face :
 * la paroi du fond, rendue dans l'image transmise, se devine à travers celle de devant.
 */
function createLatex(uniforms: LatexUniforms) {
  return new CustomShaderMaterial({
    baseMaterial: THREE.MeshPhysicalMaterial,
    vertexShader: LATEX_VERTEX,
    fragmentShader: LATEX_FRAGMENT,
    uniforms,
    transparent: true,
    side: THREE.DoubleSide,
    roughness: 0.16,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    sheen: 0.55,
    sheenRoughness: 0.4,
    sheenColor: new THREE.Color('#ffd6ea'),
    transmission: 1,
    thickness: 0.12,
    ior: 1.18,
    attenuationColor: new THREE.Color('#FF3D96'),
    attenuationDistance: 0.55,
    specularIntensity: 1,
    envMapIntensity: 1,
  });
}

/** Couleurs dérivées du rose (ou de la formule) : latex, latex mince, nœud, gouttes, lambeaux. */
function applyColors(
  color: string,
  latex: LatexUniforms,
  knot: THREE.MeshPhysicalMaterial,
  drops: THREE.MeshPhysicalMaterial,
  shreds: THREE.MeshStandardMaterial,
) {
  latex.uColor.value.set(color);
  // Latex aminci : rose très clair (il teinte aussi la lumière transmise, cf. three)
  rgbToThree(towards(color, '#ffffff', 0.62), latex.uThin.value);
  knot.color.set(color).multiplyScalar(useTuning.getState().balloon.knotShade);
  knot.sheenColor.set(color).lerp(WHITE, 0.6);
  drops.color.set(color);
  drops.emissive.set(color).multiplyScalar(0.28);
  shreds.color.set(color);
  shreds.emissive.set(color).multiplyScalar(0.22);
}

const WHITE = new THREE.Color('#ffffff');
/** Ficelle : satin rose en clair, plus pâle la nuit. */
const STRING_DARK = new THREE.Color('#f6c3dc');
const stringColor = new THREE.Color();

const world = new THREE.Vector3();
const projected = new THREE.Vector3();
const knot = new THREE.Vector3();
const hand = new THREE.Vector3();
const ndc = new THREE.Vector3();
const ray = new THREE.Ray();

export default function BalloonScene() {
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
  const pinShadow = useRef<THREE.Mesh>(null);
  const stringMesh = useRef<THREE.Mesh>(null);

  // Ressources three : créées une fois, libérées au démontage
  const assets = useMemo(() => {
    const latex = createLatexUniforms();
    const pinGeometries = createPushpinGeometries();
    // Métal poli, tourné (anisotropie le long des cercles du tour) ; le sheen rose figure le reflet du
    // ballon juste dessous
    const metal = new THREE.MeshPhysicalMaterial({
      color: '#ece3e8',
      metalness: 1,
      roughness: 0.15,
      anisotropy: 0.35,
      sheen: 0.7,
      sheenRoughness: 0.35,
      sheenColor: new THREE.Color('#ff8cc4'),
      envMapIntensity: 1.15,
    });
    return {
      balloonGeometry: createBalloonGeometry(),
      knotGeometry: createKnotGeometry(),
      shredGeometry: createShredGeometry(),
      shadowGeometry: createShadowGeometry(),
      pinBody: pinGeometries.body,
      pinNeedle: pinGeometries.needle,
      latex,
      balloonMaterial: createLatex(latex),
      knotMaterial: new THREE.MeshPhysicalMaterial({
        roughness: 0.22,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        sheen: 0.5,
        sheenRoughness: 0.4,
      }),
      pinMaterial: metal,
      needleMaterial: metal,
      shadowMaterial: new THREE.ShaderMaterial({
        vertexShader: PIN_SHADOW_VS,
        fragmentShader: PIN_SHADOW_FS,
        uniforms: { uOpacity: { value: 0.22 }, uSoft: { value: 0.07 } },
        transparent: true,
        depthWrite: false,
      }),
      stringMaterial: new THREE.MeshPhysicalMaterial({
        color: '#B9336F',
        roughness: 0.34,
        clearcoat: 0.4,
        clearcoatRoughness: 0.2,
        sheen: 1,
        sheenRoughness: 0.3,
        sheenColor: new THREE.Color('#ffd6ea'),
      }),
      dropMaterial: new THREE.MeshPhysicalMaterial({ roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05 }),
      shredMaterial: new THREE.MeshStandardMaterial({ roughness: 0.45, side: THREE.DoubleSide }),
    };
  }, []);
  useEffect(
    () => () => {
      assets.balloonGeometry.dispose();
      assets.knotGeometry.dispose();
      assets.shredGeometry.dispose();
      assets.shadowGeometry.dispose();
      assets.pinBody.dispose();
      assets.pinNeedle.dispose();
      assets.balloonMaterial.dispose();
      assets.knotMaterial.dispose();
      assets.pinMaterial.dispose();
      assets.shadowMaterial.dispose();
      assets.stringMaterial.dispose();
      assets.dropMaterial.dispose();
      assets.shredMaterial.dispose();
    },
    [assets],
  );

  const stringPoints = Math.round(useTuning((s) => s.balloon.stringPoints));
  const string = useMemo(() => new StringSim(Math.max(stringPoints, 4)), [stringPoints]);
  useEffect(() => () => string.dispose(), [string]);

  const burst = useMemo(
    () => new PopBurst(preset.balloonDrops, preset.balloonShreds, assets.shredGeometry, assets.dropMaterial, assets.shredMaterial),
    [preset.balloonDrops, preset.balloonShreds, assets],
  );
  useEffect(() => () => burst.dispose(), [burst]);

  // Couleur : rose (ou formule de la recette, option `useRecipeColor`)
  useEffect(() => {
    const apply = () =>
      applyColors(balloonColor(), assets.latex, assets.knotMaterial, assets.dropMaterial, assets.shredMaterial);
    apply();
    const offRecipe = useLab.subscribe((s) => s.recipeColor, apply);
    const offTuning = useTuning.subscribe((s, previous) => {
      const a = s.balloon;
      const b = previous.balloon;
      if (a.color !== b.color || a.useRecipeColor !== b.useRecipeColor || a.knotShade !== b.knotShade) apply();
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
    pos: new THREE.Vector2(0, -10),
    vel: new THREE.Vector2(),
    jiggle: 0,
    jiggleVel: 0,
    level: -1,
    puff: 0,
    lastP: 0,
    sizeR: 0,
    poppedAt: -1,
    /** Progression au moment de l'explosion : en remontant en deçà, le ballon se reforme. */
    popP: 1,
    reviveAt: -1,
    popInstant: false,
    stringFree: false,
    flash: 0,
    hover: 'none' as Hover,
    dragging: false,
    drag: new THREE.Vector2(),
    /** Point de la ficelle saisi (indice) ; la ficelle se tient là, pas forcément par le bout. */
    held: 0,
    hitIndex: 0,
    stringReady: false,
  });

  const setHover = (hover: Hover) => {
    const s = sim.current;
    if (s.hover === hover) return;
    s.hover = hover;
    // Le curseur annonce le geste : « Gonfler » sur le ballon, « Attraper » sur la ficelle
    const cursor = useCursor.getState();
    if (hover === 'none') {
      if (cursor.target === 'balloon' || cursor.target === 'string') cursor.setTarget(null);
    } else cursor.setTarget(hover === 'body' ? 'balloon' : 'string');
  };

  const reset = () => {
    const s = sim.current;
    s.phase = 'idle';
    s.introAt = -1;
    s.level = -1;
    s.puff = 0;
    s.jiggle = 0;
    s.jiggleVel = 0;
    s.poppedAt = -1;
    s.reviveAt = -1;
    s.stringFree = false;
    s.stringReady = false;
    s.dragging = false;
    s.flash = 0;
    universeRuntime.flash = 0;
    universeRuntime.popped = false;
    burst.stop();
    resetBalloonState();
    setHover('none');
  };

  /** On remonte avant l'explosion : le ballon se reforme (gonflé), les cartes y retournent. */
  const revive = (time: number) => {
    const s = sim.current;
    s.phase = 'live';
    s.poppedAt = -1;
    s.reviveAt = time;
    s.stringReady = false;
    s.flash = 0;
    universeRuntime.flash = 0;
    universeRuntime.popped = false;
    burst.stop();
    resetBalloonState();
  };

  // Démontage : rien ne reste (attributs, éclair)
  useEffect(
    () => () => {
      universeRuntime.flash = 0;
      universeRuntime.popped = false;
      resetBalloonState();
      const cursor = useCursor.getState();
      if (cursor.target === 'balloon' || cursor.target === 'string') cursor.setTarget(null);
      if (cursor.grip === 'string') cursor.setGrip(null);
    },
    [],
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
      useCursor.getState().setGrip('string');
    };
    const onUp = () => {
      if (!s.dragging) return;
      s.dragging = false;
      s.hover = 'none';
      useCursor.getState().setGrip(null);
      useCursor.getState().setTarget(null);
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
    const p = stageProgress.balloon.current;

    const dt = Math.min(delta, 1 / 30);
    s.time += dt;
    const time = s.time;
    // Retour dans le tunnel : tout se réinitialise (ballon dégonflé)
    if (universe < 0.3 && s.phase !== 'idle') reset();
    // En remontant avant l'explosion : le ballon se reforme
    if (s.phase === 'popped' && universe >= 0.3 && p < Math.min(s.popP, t.popAt) - 0.06) revive(time);
    // Après l'explosion, les cartes prennent la relève : la scène s'efface derrière elles
    g.visible = u.reveal > 0.002 && !(s.phase === 'popped' && time - s.poppedAt > AFTER_POP);
    if (!g.visible) {
      balloonRuntime.anchor.visible = false;
      return;
    }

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

    // Entrée : le ballon arrive (condensé de la lumière du tunnel, ou du bas) ; la punaise est déjà là
    if (s.phase === 'idle' && u.reveal > 0.5) {
      s.phase = 'live';
      s.introAt = time;
      s.viaTunnel = u.whiteout > 0.25 && !reduced;
      s.level = -1;
      s.lastP = p;
      s.stringReady = false;
      // Arrivée directe au-delà du seuil (lien, saut) : l'explosion est déjà passée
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
        const fromY = s.viaTunnel ? targetY + halfH * 0.05 : yLow - halfH * 1.05;
        bx = mix(0, bx, k);
        by = mix(fromY, by, k);
        if (s.viaTunnel) {
          // T2 : la lumière rose se condense (grande et lumineuse, elle se resserre en ballon)
          glow = (1 - k) * 1.4;
          introScale = mix(1.9, 1, k);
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

    // Reformé en remontant : il réapparaît d'un coup élastique
    if (s.reviveAt >= 0 && !reduced) introScale *= easeOutBack(THREE.MathUtils.clamp((time - s.reviveAt) / 0.4, 0, 1));
    const popped = s.phase === 'popped';
    const tear = popped && !s.popInstant ? (time - s.poppedAt) / TEAR_DURATION : 2;
    mesh.visible = !popped || tear < 1;
    assets.latex.uTear.value = popped ? THREE.MathUtils.clamp(tear, 0.001, 1) : 0;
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
      lu.uPale.value = t.pale;
      // En gonflant, le latex s'amincit : plus transparent (le shader dose transmission et épaisseur),
      // les cartes se devinent dedans
      lu.uTransmission.value = t.transmission;
      lu.uThickness.value = t.thickness;
      lu.uRoughness.value = t.roughness;
      lu.uRoughNoise.value = t.roughNoise;
      lu.uWindow.value = t.window;
      const latexMaterial = assets.balloonMaterial as unknown as THREE.MeshPhysicalMaterial;
      latexMaterial.ior = t.ior;
      latexMaterial.attenuationDistance = t.attenuation;
      latexMaterial.attenuationColor.set(t.attenuationColor);
      latexMaterial.sheen = t.sheen;
      latexMaterial.clearcoatRoughness = t.clearcoatRoughness;
      latexMaterial.clearcoat = t.clearcoat;
      // Reflets du studio dosés : avec l'environnement de la scène seul, three impose son intensité
      // (`scene.environmentIntensity`) et ignore celle du matériau ; d'où la cubemap posée sur le latex
      latexMaterial.envMap = state.scene.environment;
      latexMaterial.envMapIntensity = t.envReflect * state.scene.environmentIntensity;
      // Silhouettes discrètes : depuis que les reflets du studio sont dosés, le latex ne les voile plus autant
      lu.uSilhouette.value = reduced ? 0 : smoothstep(sizeK, 0.42, 0.95) * 0.5;
      const cardsInside = lu.uCards.value;
      for (let i = 0; i < SILHOUETTES; i++) {
        const seed = (i + 1) * 0.618;
        const angle = seed * 6.283 + time * 0.22 * (i % 2 === 0 ? 1 : -1);
        const radius = 0.12 + ((seed * 7.3) % 1) * 0.36;
        cardsInside[i].set(
          Math.cos(angle) * radius,
          0.06 + Math.sin(angle) * radius * 0.85,
          seed * 3.1 + time * 0.3 * (i % 3 === 0 ? -1 : 1),
          0.25 + 0.75 * Math.abs(Math.cos(time * 0.55 + seed * 6)),
        );
      }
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
        if (p >= t.popAt || pressed || settled) {
          // Saut (lien, clavier, mouvement réduit) : état éclaté posé d'emblée
          const instant = reduced || (jumped && !pressed);
          if (instant) pop(true);
          else pop(false, bx, by, sizeR);
        }
      }
    }
    s.lastP = p;

    // Punaise : déjà plantée en haut au centre (T2) ; vibre à l'explosion, puis s'efface derrière les cartes
    const pinGroup = pin.current;
    if (pinGroup) {
      const after = popped ? time - s.poppedAt : -1;
      const pinTilt = after > 0 && !s.popInstant ? 0.2 * Math.exp(-after * 5) * Math.sin(after * 38) : 0;
      const fade = after > 0 ? 1 - smoothstep(after, 1.2, 1.7) : 1;
      pinGroup.position.set(0, tipY, 0.02);
      pinGroup.scale.setScalar(pinLength * Math.max(fade, 0.0001));
      pinGroup.rotation.set(0, 0.6, pinTilt);
      const metal = assets.pinMaterial;
      metal.roughness = t.pinRoughness;
      metal.anisotropy = t.pinAnisotropy;
      metal.sheen = t.pinSheen;
      // Ombre portée discrète sur le mur : décalée vers le bas à droite (lumière en haut à gauche)
      const shadow = pinShadow.current;
      if (shadow) {
        const k = pinLength * Math.max(fade, 0.0001);
        shadow.position.set(k * 0.09, tipY - k * 0.1 + k * 0.525, -0.35);
        shadow.scale.set(k, k * 1.25, 1);
        shadow.rotation.set(0, 0, pinTilt * 0.6 - 0.05);
        assets.shadowMaterial.uniforms.uOpacity.value = t.pinShadow * fade * (1 - theme * 0.6);
      }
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
      string.updateGeometry(Math.max(halfH * t.stringWidth, 0.0015));
      strMesh.visible = !popped || (free && time - s.poppedAt < 1.6);
      assets.stringMaterial.color.copy(stringColor.set(t.stringColor)).lerp(STRING_DARK, theme);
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

    // Après l'explosion : l'éclair retombe
    s.flash = Math.max(0, s.flash - dt * 3.2);
    u.flash = s.flash;
    burst.update(dt, halfH * 2.2);

    /** Explosion (une seule fois) ; `instant` : état final posé d'emblée (saut, mouvement réduit). */
    function pop(instant: boolean, cx = 0, cy = targetY, radius = R) {
      s.phase = 'popped';
      s.poppedAt = time;
      s.popP = p;
      s.reviveAt = -1;
      s.popInstant = instant;
      // T3 : les cartes jaillissent du ballon
      universeRuntime.popped = true;
      Object.assign(universeRuntime.burst, { x: cx, y: cy, z: 0, radius, instant });
      s.dragging = false;
      setHover('none');
      world.set(cx, cy, 0).project(state.camera);
      announcePop({
        x: (world.x * 0.5 + 0.5) * state.size.width,
        y: (0.5 - world.y * 0.5) * state.size.height,
        r: radius * pxPerUnit,
        instant,
      });
      if (!instant) {
        burst.spawn(projected.set(cx, cy, 0), radius, splashRays(SPLASH_RAYS), t.dropSpeed, seededRandom(Math.floor(time * 1000)));
        requestShockwave(cx, cy, 0, t.shockAmplitude);
        shakeCamera(t.shake * halfH * 0.1);
        s.flash = t.flash;
        playPop();
      }
    }
  }, -1);

  return (
    <group ref={root} visible={false} userData={{ precompile: true }}>
      <mesh ref={balloon} geometry={assets.balloonGeometry} material={assets.balloonMaterial} renderOrder={-300} frustumCulled={false}>
        {/* Nœud et lèvre roulée : latex épais, opaque */}
        <mesh geometry={assets.knotGeometry} material={assets.knotMaterial} frustumCulled={false} />
      </mesh>
      <mesh ref={stringMesh} geometry={string.geometry} material={assets.stringMaterial} renderOrder={-310} frustumCulled={false} />
      <mesh ref={pinShadow} geometry={assets.shadowGeometry} material={assets.shadowMaterial} renderOrder={-320} frustumCulled={false} />
      <group ref={pin}>
        <mesh geometry={assets.pinBody} material={assets.pinMaterial} />
        <mesh geometry={assets.pinNeedle} material={assets.needleMaterial} />
      </group>
      <primitive object={burst.drops} />
      <primitive object={burst.shreds} />
    </group>
  );
}
