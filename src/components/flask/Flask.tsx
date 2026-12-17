import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { shakeCamera } from '@/components/canvas/fxRuntime';
import { flaskScreen, viewRuntime } from '@/components/canvas/viewRuntime';
import { MANIFESTO_SPAN } from '@/components/words/wordTimeline';
import { mix, organicNoise } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { cursorRuntime, useCursor } from '@/store/useCursor';
import { isOverheating, useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { Bubbles } from './Bubbles';
import { FLASK } from './flask.constants';
import { createOuterShellGeometry } from './flask.geometry';
import { FlaskGlass } from './FlaskGlass';
import { IngredientDrops } from './IngredientDrops';
import { pressFlask } from './flaskActions';
import { createFlaskBody, flaskPose, kickFlaskBody, resetFlaskBody, stepFlaskBody, type FlaskPoseInput } from './flaskPhysics';
import { flaskRuntime } from './flaskRuntime';
import { GlassTraces } from './GlassTraces';
import { GRADUATION_SCALE, Graduations } from './Graduations';
import { LipDrops } from './LipDrops';
import { Liquid } from './Liquid';
import { flaskCavity, levelForVolume, segmentArea, volumeBelow } from './liquidVolume';
import { NeonRim } from './NeonRim';
import { Vapor } from './Vapor';

/** Centre de la boîte englobante (repère fiole) : on le place à l'origine du monde. */
const BBOX_CENTER_Y = (FLASK.topY + FLASK.bottomY) / 2;
const EMPTY_LEVEL = -FLASK.ball.innerRadius * 0.93;


const projected = new THREE.Vector3();
/** Projette un point monde en px CSS (origine en haut à gauche). */
function toScreen(point: THREE.Vector3, camera: THREE.Camera, width: number, height: number) {
  projected.copy(point).project(camera);
  return { x: ((projected.x + 1) / 2) * width, y: ((1 - projected.y) / 2) * height };
}

/** Clic sur un élément d'interface posé par-dessus le canvas : la fiole l'ignore. */
function targetsInterface(event: ThreeEvent<MouseEvent>) {
  const target = event.nativeEvent.target;
  return target instanceof Element && target.closest('a, button, input, select, textarea, [data-ui]') !== null;
}

/** Horloge (ms) hors du rendu React (règle `react-hooks/purity`). */
const clock = () => performance.now();

const smoothstep = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);

/** La fiole se saisit au labo (accueil, manifeste, recette), entière, hors mouvement réduit et versement. */
function grabAllowed() {
  const { phase, reducedMotion } = useLab.getState();
  return (
    !reducedMotion &&
    flaskRuntime.intro >= 0.999 &&
    !flaskRuntime.broken &&
    (phase === 'hero' || phase === 'manifesto' || phase === 'recipe') &&
    !document.documentElement.dataset.pouring
  );
}

/** Appui en cours (clic, saisie) et détection des allers-retours rapides (« Secouer »). */
interface Press {
  active: boolean;
  id: number;
  x0: number;
  y0: number;
  t0: number;
  moved: boolean;
  lastX: number;
  lastY: number;
  lastT: number;
  dir: number;
  reversals: number[];
  shakeAt: number;
}

const SHAKE_WINDOW = 700;
const SHAKE_COOLDOWN = 900;

const base = new THREE.Vector3();
const baseEuler = new THREE.Euler();
const baseQuat = new THREE.Quaternion();
const poseInput: FlaskPoseInput = { base, baseRotation: baseQuat, leash: 0.4, time: 0 };
const raycaster = new THREE.Raycaster();
const hit = new THREE.Vector3();
const neckDir = new THREE.Vector3();
const inverse = new THREE.Quaternion();

/** Marge au-dessus du cadre : la fiole attend entièrement hors champ avant de tomber (unités de la scène). */
const FALL_MARGIN = 0.3;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const keepDrawn = (object: THREE.Object3D) => {
  object.frustumCulled = false;
};

/**
 * Entrée en scène, une fois le modèle chargé et les shaders compilés : la fiole, déjà pleine, est lâchée
 * au-dessus de l'écran (chute et rebonds pilotés par Flask à chaque image). Mouvement réduit : posée d'emblée.
 */
function useIntro() {
  useEffect(() => {
    const start = () => {
      flaskRuntime.introFill = 1;
      if (useLab.getState().reducedMotion) {
        flaskRuntime.intro = 1;
        flaskRuntime.fall.active = false;
        flaskRuntime.fall.height = 0;
        useLab.setState({ introDone: true });
        return;
      }
      const fall = flaskRuntime.fall;
      fall.active = true;
      fall.wait = useTuning.getState().intro.delay;
      fall.velocity = 0;
      fall.landed = false;
    };
    if (useLab.getState().ready) start();
    return useLab.subscribe(
      (s) => s.ready,
      (ready) => {
        if (ready) start();
      },
    );
  }, []);
}

export function Flask() {
  const motion = useRef<THREE.Group>(null);
  const proxy = useMemo(() => createOuterShellGeometry(32), []);
  useEffect(() => () => proxy.dispose(), [proxy]);

  const sim = useRef({
    time: 0,
    look: new THREE.Vector2(),
    prevPosition: new THREE.Vector3(),
    prevVelocity: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    acceleration: new THREE.Vector3(),
    smoothAcc: new THREE.Vector3(),
    eye: new THREE.Vector3(),
    /** Écoulement : axe de la fiole, bas de la lèvre, point de départ du filet (monde). */
    axis: new THREE.Vector3(0, 1, 0),
    down: new THREE.Vector3(),
    lip: new THREE.Vector3(),
    lipLow: new THREE.Vector3(),
    origin: new THREE.Vector3(),
    prevOrigin: new THREE.Vector3(),
    originReady: false,
    lipVelocity: new THREE.Vector3(),
    /** Cible du parcours (un changement rend le liquide répandu) et temps passé redressée. */
    storyLevel: 0,
    storyColor: '',
    refillNow: false,
    dry: 0,
    prevRoll: 0,
    prevRollVelocity: 0,
    scroll: 0,
    initialized: false,
  });

  // Corps rigide de la fiole (étape E) et appui en cours
  const body = useMemo(() => createFlaskBody(), []);
  const plane = useMemo(() => new THREE.Plane(), []);
  const press = useRef<Press>({
    active: false,
    id: -1,
    x0: 0,
    y0: 0,
    t0: 0,
    moved: false,
    lastX: 0,
    lastY: 0,
    lastT: 0,
    dir: 0,
    reversals: [],
    shakeAt: -Infinity,
  });

  useIntro();

  // Hook de dev (comme window.__lab) : état de la fiole et de son corps rigide
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    const w = window as unknown as {
      __flask?: { runtime: typeof flaskRuntime; body: typeof body; screen: typeof flaskScreen };
    };
    w.__flask = { runtime: flaskRuntime, body, screen: flaskScreen };
    return () => {
      delete w.__flask;
    };
  }, [body]);

  // Lâcher : la fiole repart seule (culbuto) ; le curseur rouvre la main
  const release = useMemo(
    () => () => {
      const p = press.current;
      p.reversals.length = 0;
      p.dir = 0;
      if (!body.grab.active) return;
      body.grab.active = false;
      flaskRuntime.grabbed = false;
      cursorRuntime.shaking = false;
      if (useCursor.getState().grip === 'flask') useCursor.getState().setGrip(null);
      delete document.documentElement.dataset.grabbing;
    },
    [body],
  );

  // Appui : suivi du pointeur (allers-retours), relâchement (un appui bref sans glisser = clic)
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      const p = press.current;
      if (!p.active || event.pointerId !== p.id) return;
      if (Math.hypot(event.clientX - p.x0, event.clientY - p.y0) > 6) p.moved = true;
      const dt = (event.timeStamp - p.lastT) / 1000;
      if (dt < 0.004) return;
      const vx = (event.clientX - p.lastX) / dt;
      const vy = (event.clientY - p.lastY) / dt;
      if (body.grab.active && Math.hypot(vx, vy) > useTuning.getState().physics.shakeSpeed) {
        const dir = Math.abs(vx) > Math.abs(vy) ? Math.sign(vx) : 2 * Math.sign(vy);
        if (p.dir !== 0 && dir === -p.dir) p.reversals.push(event.timeStamp);
        p.dir = dir;
      }
      p.lastX = event.clientX;
      p.lastY = event.clientY;
      p.lastT = event.timeStamp;
    };
    const onUp = (event: PointerEvent) => {
      const p = press.current;
      if (!p.active || event.pointerId !== p.id) return;
      p.active = false;
      const click = event.type === 'pointerup' && !p.moved && event.timeStamp - p.t0 < 450;
      release();
      // Clic : secoue la fiole, ou déclenche T1 quand elle surchauffe
      if (click) pressFlask();
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      release();
    };
  }, [body, release]);

  // Impulsions (clic, passage d'un mot) et gerbes de bulles : lecture transiente du store
  useEffect(() => {
    const offImpulse = useLab.subscribe(
      (s) => s.wobbleImpulse,
      () => {
        const strength = useLab.getState().impulseStrength;
        const { wobble, physics } = useTuning.getState();
        const angle = Math.random() * Math.PI * 2;
        flaskRuntime.tiltVelocity.x += Math.cos(angle) * wobble.clickImpulse * strength;
        flaskRuntime.tiltVelocity.y += Math.sin(angle) * wobble.clickImpulse * strength * 0.6;
        // La secousse passe par le corps rigide : même culbuto qu'à la main
        kickFlaskBody(body, physics.impulse * strength);
      },
    );
    const offBurst = useLab.subscribe(
      (s) => s.bubbleBurst,
      () => {
        flaskRuntime.burst = Math.min(1, flaskRuntime.burst + 0.85);
      },
    );
    // Recette validée : la fiole entre en ébullition quelques secondes
    const offReaction = useLab.subscribe(
      (s) => s.recipeColor,
      (color) => {
        if (color && !useLab.getState().reducedMotion) flaskRuntime.reaction = 1;
      },
    );
    return () => {
      offImpulse();
      offBurst();
      offReaction();
    };
  }, [body]);

  useFrame((state, delta) => {
    const group = motion.current;
    if (!group) return;
    const dt = Math.min(delta, 1 / 30);
    const s = sim.current;
    const lab = useLab.getState();
    const tuning = useTuning.getState();
    const f = tuning.float;
    const w = tuning.wobble;
    const moving = lab.reducedMotion ? 0 : 1;
    s.time += dt;

    // Surchauffe : recette complète (en attente de T1), ou approche de l'éclatement au défilement
    const heat = Math.max(isOverheating() ? 1 : 0, flaskRuntime.heat) * moving;
    flaskRuntime.overheat = THREE.MathUtils.damp(flaskRuntime.overheat, heat, heat > flaskRuntime.overheat ? 1.6 : 2.5, dt);
    const overheat = flaskRuntime.overheat;

    // Ébullition (survol, réaction de fin de recette, surchauffe) lissée, gerbe de bulles qui retombe
    flaskRuntime.reaction = Math.max(0, flaskRuntime.reaction - dt * 0.28);
    const boilTarget = Math.max(lab.hovered || flaskRuntime.grabbed ? 1 : 0, Math.min(flaskRuntime.reaction * 1.6, 1), overheat);
    flaskRuntime.boil = THREE.MathUtils.damp(flaskRuntime.boil, boilTarget, boilTarget > flaskRuntime.boil ? 2.4 : 1.3, dt);
    flaskRuntime.burst = Math.max(0, flaskRuntime.burst - dt * 0.8);
    flaskRuntime.splash = Math.max(0, flaskRuntime.splash - dt * 1.6);
    // Eau claire (recette vidée) ↔ couleur pleine
    flaskRuntime.water = THREE.MathUtils.damp(flaskRuntime.water, lab.water, 2.2, dt);

    // Flottaison : bruit organique, orientation vers le pointeur, inclinaison au survol
    const t = s.time;
    const bob = f.bobAmplitude * organicNoise(t * f.bobSpeed, 1) * moving;
    const drift = f.bobAmplitude * 0.4 * organicNoise(t * f.bobSpeed * 0.6, 7) * moving;
    const sway = f.swayAmplitude * organicNoise(t * f.swaySpeed, 2) * moving;
    s.look.x = THREE.MathUtils.damp(s.look.x, state.pointer.x * moving, 3, dt);
    s.look.y = THREE.MathUtils.damp(s.look.y, state.pointer.y * moving, 3, dt);
    const look = f.lookAtPointer + f.hoverLean * flaskRuntime.boil;

    // Défilement : la fiole bascule légèrement avec la vitesse, le liquide en garde l'inertie
    const scrollLean = THREE.MathUtils.clamp(scrollRuntime.velocity / 60, -1, 1) * moving;
    const previousScroll = s.scroll;
    s.scroll = THREE.MathUtils.damp(s.scroll, scrollLean, 5, dt);
    flaskRuntime.tiltVelocity.y += (s.scroll - previousScroll) * 1.6;

    // Entrée en scène : elle attend au-dessus du cadre, puis tombe (gravité) et rebondit à sa place
    const fall = flaskRuntime.fall;
    if (flaskRuntime.intro < 1 && moving) {
      // Dessinée même hors champ : son premier rendu (variantes de shaders du pilote, ≈ 300 ms) se fait
      // pendant que le canvas est encore caché, pas quand elle entre dans le cadre
      group.traverse(keepDrawn);
      const it = tuning.intro;
      const top = viewRuntime.targetY + viewRuntime.distance * viewRuntime.tanHalfFov;
      if (!fall.active || fall.wait > 0) {
        fall.from = Math.max(top + BBOX_CENTER_Y - FLASK.bottomY + FALL_MARGIN, 0.5);
        fall.height = fall.from;
        if (fall.active) {
          fall.wait -= dt;
          // Lâchée penchée : le culbuto la redresse en tombant, avec dépassement
          if (fall.wait <= 0) {
            body.rotation.setFromAxisAngle(Z_AXIS, (Math.random() < 0.5 ? -1 : 1) * it.tilt);
            body.angular.set(0, 0, 0);
          }
        }
      } else {
        fall.velocity -= it.gravity * dt;
        fall.height += fall.velocity * dt;
        if (fall.height <= 0) {
          fall.height = 0;
          const speed = -fall.velocity;
          if (speed > it.settle) {
            // Impact : le liquide ballotte, la fiole vacille ; au premier, bouillonnement et secousse
            const k = Math.min(speed / Math.sqrt(2 * it.gravity * fall.from), 1);
            const angle = Math.random() * Math.PI * 2;
            flaskRuntime.splash = Math.max(flaskRuntime.splash, k);
            flaskRuntime.tiltVelocity.x += Math.cos(angle) * w.clickImpulse * it.slosh * k;
            flaskRuntime.tiltVelocity.y += Math.sin(angle) * w.clickImpulse * it.slosh * k * 0.6;
            kickFlaskBody(body, tuning.physics.impulse * k);
            if (!fall.landed) {
              fall.landed = true;
              lab.burst();
              shakeCamera(it.shake * k, 0.45);
            }
            fall.velocity = speed * it.bounce;
          } else {
            fall.velocity = 0;
            fall.active = false;
            fall.landed = true;
          }
        }
      }
      // Progression : part de la hauteur parcourue (ombre au sol) ; 1 une fois posée
      if (fall.active) flaskRuntime.intro = Math.min(1 - fall.height / fall.from, 0.999);
      else if (fall.landed) {
        flaskRuntime.intro = 1;
        useLab.setState({ introDone: true });
      }
    }
    const drop = moving ? fall.height : 0;
    // Brisée (T1) : éclats et gerbe prennent le relais ; elle se reconstitue en remontant
    group.visible = !flaskRuntime.broken;
    // Surchauffe : tremblement nerveux, de plus en plus fort
    const tremble = tuning.shatter.tremble * overheat * overheat;
    const shiverX = (Math.sin(t * 83) + Math.sin(t * 131 + 1.7) * 0.6) * tremble;
    const shiverY = (Math.sin(t * 97 + 0.4) + Math.sin(t * 149 + 2.3) * 0.5) * tremble;
    // Pose de flottaison, puis le corps rigide par-dessus (saisie, ressorts, culbuto)
    // Penchée pour verser, elle se soulève : le pivot bas ne fait plus plonger le col vers le sol
    const pourLift = tuning.physics.pourLift * smoothstep(0.7, 1.5, body.tilt);
    base.set(drift + shiverX, bob + drop + shiverY + pourLift, 0);
    baseEuler.set(
      -s.look.y * look * 0.45 + s.scroll * 0.14,
      s.look.x * look,
      sway - s.look.x * look * 0.4 + Math.sin(t * 71 + 0.9) * tremble * 1.6,
    );
    baseQuat.setFromEuler(baseEuler);
    const physics = tuning.physics;
    poseInput.time = t;
    // Laisse : part de la hauteur d'écran au plan de la fiole
    poseInput.leash = physics.leash * 2 * viewRuntime.distance * viewRuntime.tanHalfFov;
    if (body.grab.active && !grabAllowed()) {
      release();
      press.current.moved = true;
    }
    if (!moving || flaskRuntime.broken) {
      resetFlaskBody(body);
    } else {
      if (body.grab.active && group.parent) {
        // Point visé : le pointeur sur le plan face caméra passant par le point saisi
        raycaster.setFromCamera(state.pointer, state.camera);
        if (raycaster.ray.intersectPlane(plane, hit)) body.grab.target.copy(group.parent.worldToLocal(hit));
      }
      stepFlaskBody(body, dt, poseInput, physics);
    }
    flaskPose(body, poseInput, physics.pivot, group.position, group.quaternion);
    group.updateMatrixWorld();

    // Secouer en tenant : allers-retours rapides du pointeur (formule suivante à l'accueil)
    const p = press.current;
    const now = clock();
    while (p.reversals.length && now - p.reversals[0] > SHAKE_WINDOW) p.reversals.shift();
    const shaking = body.grab.active && p.reversals.length >= 2;
    if (shaking && !cursorRuntime.shaking && now - p.shakeAt > SHAKE_COOLDOWN) {
      p.shakeAt = now;
      if (lab.phase === 'hero') lab.shakeFlask();
      else lab.burst();
    }
    cursorRuntime.shaking = shaking;

    // « Presque tomber » : au point de bascule, le liquide part vers le col, des gouttes perlent à la lèvre
    const wasTeetering = flaskRuntime.teeter >= 0.5;
    flaskRuntime.teeter = body.teeter;
    if (!wasTeetering && body.teeter >= 0.5) {
      neckDir.set(0, 1, 0).applyQuaternion(group.quaternion);
      flaskRuntime.tiltVelocity.x += neckDir.x * physics.surge;
      flaskRuntime.tiltVelocity.y += neckDir.z * physics.surge;
    }
    // Goutte à la lèvre : le liquide l'affleure, ou vient d'y couler (l'écoulement lui-même : PourStream)
    const pour = flaskRuntime.pour;
    const dripTarget = pour.rate === 0 && body.tilt > 0.5 && (pour.head > -0.03 || pour.wet > 0.05) ? 1 : 0;
    flaskRuntime.drip = THREE.MathUtils.damp(flaskRuntime.drip, dripTarget, dripTarget ? 5 : 3.2, dt);
    flaskRuntime.dripDown.set(0, -1, 0).applyQuaternion(inverse.copy(group.quaternion).invert());
    flaskRuntime.matrix.copy(group.matrixWorld);
    flaskRuntime.ballCenter.setFromMatrixPosition(group.matrixWorld);
    flaskRuntime.lift = group.position.y;

    // Projection écran (zone de dépôt et cible des ingrédients de la recette)
    const { camera, size } = state;
    const ball = toScreen(flaskRuntime.ballCenter, camera, size.width, size.height);
    projected.set(FLASK.ball.outerRadius, 0, 0).applyMatrix4(group.matrixWorld);
    const edge = toScreen(projected, camera, size.width, size.height);
    projected.set(0, FLASK.topY, 0).applyMatrix4(group.matrixWorld);
    const mouth = toScreen(projected, camera, size.width, size.height);
    projected.set(FLASK.lip.outerRadius, FLASK.topY, 0).applyMatrix4(group.matrixWorld);
    const lip = toScreen(projected, camera, size.width, size.height);
    flaskScreen.x = ball.x;
    flaskScreen.y = ball.y;
    flaskScreen.radius = Math.hypot(edge.x - ball.x, edge.y - ball.y);
    flaskScreen.mouthX = mouth.x;
    flaskScreen.mouthY = mouth.y;
    flaskScreen.mouthHalfWidth = Math.hypot(lip.x - mouth.x, lip.y - mouth.y);
    flaskScreen.valid = true;

    // Niveau : vide pendant l'entrée en scène, puis remplissage jusqu'au niveau du parcours. Jauge B :
    // à l'accueil et au manifeste, le liquide monte d'une graduation par dixième du manifeste
    const gauge = tuning.gauge.mode === 'B' && (lab.phase === 'hero' || lab.phase === 'manifesto');
    const progress = THREE.MathUtils.clamp(scrollRuntime.manifesto / MANIFESTO_SPAN, 0, 1);
    const scale = GRADUATION_SCALE;
    const level = gauge ? scale.min + scale.pitch * scale.marks * progress : lab.fillLevel;
    const fillTarget = mix(EMPTY_LEVEL, level, flaskRuntime.introFill);
    // Pleine dès la chute (pas de remplissage à vue pendant qu'elle tombe)
    flaskRuntime.fill = flaskRuntime.intro < 1 ? fillTarget : THREE.MathUtils.damp(flaskRuntime.fill, fillTarget, 2.2, dt);
    // Volume : celui du niveau du parcours (fiole droite), moins le liquide répandu. Une nouvelle cible
    // (formule, mot, recette), ou la fiole redressée un moment, le rendent
    const pourTuning = tuning.pour;
    if (lab.fillLevel !== s.storyLevel || lab.targetColor !== s.storyColor) {
      s.storyLevel = lab.fillLevel;
      s.storyColor = lab.targetColor;
      s.refillNow = flaskRuntime.spilled > 0;
    }
    s.dry = body.tilt < 0.35 && !body.grab.active && pour.rate === 0 ? s.dry + dt : 0;
    if (s.refillNow || s.dry > pourTuning.refillDelay || !moving || flaskRuntime.broken) {
      flaskRuntime.spilled = THREE.MathUtils.damp(flaskRuntime.spilled, 0, s.refillNow ? 2.2 : pourTuning.refill, dt);
      if (flaskRuntime.spilled < 1e-5) {
        flaskRuntime.spilled = 0;
        s.refillNow = false;
      }
    }
    const cavity = flaskCavity(tuning.liquid.radiusRatio);
    const volume = Math.max(volumeBelow(cavity, flaskRuntime.fill, 1, 0) - flaskRuntime.spilled, 0);
    flaskRuntime.volume = volume;
    // Penchée, la surface (horizontale) se place là où ce volume tient, col compris
    const axis = s.axis.setFromMatrixColumn(group.matrixWorld, 1).normalize();
    const cos = axis.y;
    const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const surfaceLevel = levelForVolume(cavity, volume, cos, sin);
    flaskRuntime.surfaceY = flaskRuntime.ballCenter.y + surfaceLevel;

    // Ballottement : ressort amorti piloté par l'accélération du ballon et le roulis
    const position = flaskRuntime.ballCenter;
    if (!s.initialized) {
      s.prevPosition.copy(position);
      s.prevVelocity.set(0, 0, 0);
      s.prevRoll = group.rotation.z;
      s.initialized = true;
    }
    s.velocity.subVectors(position, s.prevPosition).divideScalar(dt);
    s.acceleration.subVectors(s.velocity, s.prevVelocity).divideScalar(dt);
    s.prevPosition.copy(position);
    s.prevVelocity.copy(s.velocity);
    s.smoothAcc.lerp(s.acceleration, 1 - Math.exp(-dt * 10));
    const rollVelocity = (group.rotation.z - s.prevRoll) / dt;
    const rollAcc = (rollVelocity - s.prevRollVelocity) / dt;
    s.prevRoll = group.rotation.z;
    s.prevRollVelocity = rollVelocity;

    const omega = Math.PI * 2 * w.frequency;
    const targetX = -s.smoothAcc.x * w.accelerationGain + rollAcc * w.accelerationGain * 0.08;
    const targetZ = -s.smoothAcc.z * w.accelerationGain;
    const tilt = flaskRuntime.tilt;
    const tv = flaskRuntime.tiltVelocity;
    tv.x += (-omega * omega * (tilt.x - targetX) - 2 * w.damping * omega * tv.x) * dt;
    tv.y += (-omega * omega * (tilt.y - targetZ) - 2 * w.damping * omega * tv.y) * dt;
    tilt.x += tv.x * dt;
    tilt.y += tv.y * dt;
    // Au point de bascule, la surface peut se cabrer davantage (le liquide court vers le col)
    const maxTilt = w.maxTilt * (1 + flaskRuntime.teeter * 1.4);
    if (tilt.length() > maxTilt) tilt.setLength(maxTilt);
    // Surface vue par la tranche : sa pente le long du regard (horizontal) est remplacée par celle qui met l'œil
    // dans son plan (un peu dessous : `underView`) ; la pente de côté (ballottement visible) reste
    const eye = state.camera.getWorldPosition(s.eye);
    const ex = eye.x - position.x;
    const ez = eye.z - position.z;
    const reach = Math.hypot(ex, ez);
    flaskRuntime.surfaceTilt.copy(tilt);
    if (reach > 1e-3) {
      const along = (eye.y - flaskRuntime.surfaceY - (tilt.x * ex + tilt.y * ez)) / reach + tuning.liquid.underView;
      const k = (along * tuning.liquid.edgeOn) / reach;
      let sx = ex * k;
      let sz = ez * k;
      // Penchée, cette pente s'efface le long du col : le liquide y obéit à la gravité (il en coule)
      const horizontal = Math.hypot(axis.x, axis.z);
      if (horizontal > 1e-3) {
        const nx = axis.x / horizontal;
        const nz = axis.z / horizontal;
        const part = smoothstep(0.15, 0.5, horizontal) * (sx * nx + sz * nz);
        sx -= part * nx;
        sz -= part * nz;
      }
      flaskRuntime.surfaceTilt.x += sx;
      flaskRuntime.surfaceTilt.y += sz;
    }
    // Très penchée, la surface se calme : dans le col étroit, la houle ferait des dents
    const calm = 1 - 0.7 * smoothstep(0.6, 1.3, body.tilt);
    flaskRuntime.ripple =
      (w.ripple +
        w.boilRipple * flaskRuntime.boil +
        0.012 * Math.min(tv.length(), 1) +
        0.006 * flaskRuntime.burst +
        0.018 * flaskRuntime.splash) *
      calm;
    flaskRuntime.swell = w.swell * (1 + flaskRuntime.boil * 0.6 + flaskRuntime.splash * 0.8) * calm;
    flaskRuntime.profile = flaskRuntime.swell * tuning.liquid.profile * tuning.liquid.edgeOn;

    // Écoulement : la surface visible (ballottement compris) dépasse le bas de l'ouverture du col
    let rate = 0;
    pour.head = -1;
    if (sin > 0.05) {
      // Bas de l'ouverture : centre de la lèvre + rayon du col vers le bas, perpendiculairement à l'axe
      s.down.set(0, -1, 0).addScaledVector(axis, cos).divideScalar(sin);
      s.lip.copy(position).addScaledVector(axis, cavity.neckEnd);
      s.lipLow.copy(s.lip).addScaledVector(s.down, cavity.neck);
      const st = flaskRuntime.surfaceTilt;
      const planeY = (x: number, z: number) => flaskRuntime.surfaceY + (x - position.x) * st.x + (z - position.z) * st.y;
      const head = planeY(s.lipLow.x, s.lipLow.z) - s.lipLow.y;
      pour.head = head;
      if (head > 0 && volume > 1e-6 && moving && !flaskRuntime.broken) {
        // Section immergée de l'ouverture (disque incliné), vitesse de sortie (Torricelli, mi-hauteur) ; jamais
        // plus que ce qui dépasse la lèvre
        const opening = segmentArea((planeY(s.lip.x, s.lip.z) - s.lip.y) / sin, cavity.neck);
        const speed = Math.sqrt(pourTuning.gravity * head) + 0.05;
        const excess = volume - volumeBelow(cavity, surfaceLevel - head, cos, sin);
        const spill = Math.min(pourTuning.discharge * opening * speed * dt, Math.max(excess, 0));
        flaskRuntime.spilled += spill;
        rate = spill / dt;
        pour.area = pourTuning.discharge * opening;
        pour.speed = speed;
      }
      // Départ du filet : bord extérieur le plus bas de la lèvre ; il sort dans l'axe et s'enroule vers le bas
      s.origin.copy(position).addScaledVector(axis, FLASK.topY).addScaledVector(s.down, FLASK.lip.outerRadius * 0.92);
      pour.direction.copy(axis).addScaledVector(s.down, 0.6).normalize();
    } else {
      s.origin.copy(position).addScaledVector(axis, FLASK.topY);
    }
    if (!s.originReady) {
      s.prevOrigin.copy(s.origin);
      s.originReady = true;
    }
    // Vitesse de la lèvre (la fiole qu'on agite entraîne le filet)
    s.lipVelocity.subVectors(s.origin, s.prevOrigin).divideScalar(dt);
    pour.velocity.lerp(s.lipVelocity, 1 - Math.exp(-dt * 6));
    s.prevOrigin.copy(s.origin);
    pour.origin.copy(s.origin);
    pour.rate = rate;
    pour.wet = rate > 0 ? 1 : Math.max(0, pour.wet - dt / 2.5);
  }, -5);

  // Survol (raycast) : ébullition, et le curseur annonce le geste (« Secouer », « Activer »)
  const onPointerOver = (event: ThreeEvent<PointerEvent>) => {
    if (event.pointerType === 'touch') return;
    event.stopPropagation();
    useLab.getState().setHovered(true);
    useCursor.getState().setTarget('flask');
  };
  const onPointerOut = () => {
    useLab.getState().setHovered(false);
    if (useCursor.getState().target === 'flask') useCursor.getState().setTarget(null);
  };
  // Appui : la souris saisit la fiole au point touché (le col la fait basculer, le ballon la déplace) ;
  // au toucher, l'appui ne sert qu'au tap (le glissé fait défiler)
  const onPointerDown = (event: ThreeEvent<PointerEvent>) => {
    const native = event.nativeEvent;
    if (targetsInterface(event) || native.button !== 0) return;
    event.stopPropagation();
    const p = press.current;
    p.active = true;
    p.id = native.pointerId;
    p.x0 = p.lastX = native.clientX;
    p.y0 = p.lastY = native.clientY;
    p.t0 = p.lastT = native.timeStamp;
    p.moved = false;
    p.reversals.length = 0;
    p.dir = 0;
    const group = motion.current;
    if (native.pointerType === 'touch' || !group?.parent || !grabAllowed()) return;
    body.grab.local.copy(event.point);
    group.worldToLocal(body.grab.local);
    body.grab.neck = smoothstep(FLASK.neck.junctionY - 0.02, FLASK.neck.junctionY + 0.25, body.grab.local.y);
    plane.setFromNormalAndCoplanarPoint(event.camera.getWorldDirection(hit).negate(), event.point);
    body.grab.target.copy(group.parent.worldToLocal(event.point.clone()));
    body.grab.active = true;
    flaskRuntime.grabbed = true;
    useCursor.getState().setGrip('flask');
    document.documentElement.dataset.grabbing = 'true';
    window.getSelection()?.removeAllRanges();
  };

  return (
    <group position={[0, -BBOX_CENTER_Y, 0]}>
      <group ref={motion}>
        <FlaskGlass />
        <Liquid />
        <Bubbles />
        <IngredientDrops />
        <NeonRim />
        <Graduations />
        <GlassTraces />
        <Vapor />
        <LipDrops />
        {/* Zone de survol et de saisie : coque simplifiée, jamais dessinée */}
        <mesh geometry={proxy} onPointerOver={onPointerOver} onPointerOut={onPointerOut} onPointerDown={onPointerDown}>
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
    </group>
  );
}
