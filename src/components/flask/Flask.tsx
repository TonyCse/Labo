import { useFrame, type ThreeEvent } from '@react-three/fiber';
import gsap from 'gsap';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { flaskScreen } from '@/components/canvas/viewRuntime';
import { goToSection } from '@/components/sections/steps';
import { RECIPE_INGREDIENTS } from '@/config/experience';
import { mix, organicNoise } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { Bubbles } from './Bubbles';
import { FLASK } from './flask.constants';
import { createOuterShellGeometry } from './flask.geometry';
import { FlaskGlass } from './FlaskGlass';
import { IngredientDrops } from './IngredientDrops';
import { flaskRuntime } from './flaskRuntime';
import { GlassTraces } from './GlassTraces';
import { Graduations } from './Graduations';
import { Liquid } from './Liquid';
import { NeonRim } from './NeonRim';
import { Vapor } from './Vapor';

/** Centre de la boîte englobante (repère fiole) : on le place à l'origine du monde. */
const BBOX_CENTER_Y = (FLASK.topY + FLASK.bottomY) / 2;
const EMPTY_LEVEL = -FLASK.ball.innerRadius * 0.93;

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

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

/** Recette complète, pas encore lancée : la fiole surchauffe en attendant T1 (défilement ou clic). */
export function isOverheating() {
  const { phase, mixed, recipeColor } = useLab.getState();
  return phase === 'recipe' && recipeColor === null && mixed >= RECIPE_INGREDIENTS.length;
}

/** Entrée en scène, une fois le modèle chargé et les shaders compilés. */
function useIntro() {
  useEffect(() => {
    let timeline: gsap.core.Timeline | null = null;
    const start = () => {
      const { reducedMotion } = useLab.getState();
      const duration = useTuning.getState().intro.duration;
      if (reducedMotion) {
        flaskRuntime.intro = 1;
        flaskRuntime.introFill = 1;
        useLab.setState({ introDone: true });
        return;
      }
      timeline = gsap.timeline({ onComplete: () => useLab.setState({ introDone: true }) });
      timeline.to(flaskRuntime, { intro: 1, duration: duration * 0.55, ease: 'power3.out' }, 0);
      timeline.to(flaskRuntime, { introFill: 1, duration: duration * 0.6, ease: 'power2.inOut' }, duration * 0.3);
      timeline.call(() => useLab.getState().burst(), [], duration * 0.75);
    };
    if (useLab.getState().ready) start();
    const unsubscribe = useLab.subscribe(
      (s) => s.ready,
      (ready) => {
        if (ready) start();
      },
    );
    return () => {
      unsubscribe();
      timeline?.kill();
    };
  }, []);
}

export function Flask() {
  const motion = useRef<THREE.Group>(null);
  const proxy = useMemo(() => createOuterShellGeometry(32), []);
  useEffect(() => () => proxy.dispose(), [proxy]);

  const sim = useRef({
    time: 0,
    look: new THREE.Vector2(),
    kick: 0,
    kickVelocity: 0,
    prevPosition: new THREE.Vector3(),
    prevVelocity: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    acceleration: new THREE.Vector3(),
    smoothAcc: new THREE.Vector3(),
    prevRoll: 0,
    prevRollVelocity: 0,
    scroll: 0,
    initialized: false,
  });

  useIntro();

  // Impulsions (clic, passage d'un mot) et gerbes de bulles : lecture transiente du store
  useEffect(() => {
    const offImpulse = useLab.subscribe(
      (s) => s.wobbleImpulse,
      () => {
        const strength = useLab.getState().impulseStrength;
        const wobble = useTuning.getState().wobble;
        const angle = Math.random() * Math.PI * 2;
        flaskRuntime.tiltVelocity.x += Math.cos(angle) * wobble.clickImpulse * strength;
        flaskRuntime.tiltVelocity.y += Math.sin(angle) * wobble.clickImpulse * strength * 0.6;
        sim.current.kickVelocity += (Math.random() > 0.5 ? 1 : -1) * 2.4 * strength;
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
  }, []);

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
    const boilTarget = Math.max(lab.hovered ? 1 : 0, Math.min(flaskRuntime.reaction * 1.6, 1), overheat);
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

    // Secousse : oscillation amortie autour de l'axe z
    const kw = Math.PI * 2 * 1.7;
    s.kickVelocity += (-kw * kw * s.kick - 2 * 0.16 * kw * s.kickVelocity) * dt;
    s.kick += s.kickVelocity * dt;

    // Défilement : la fiole bascule légèrement avec la vitesse, le liquide en garde l'inertie
    const scrollLean = THREE.MathUtils.clamp(scrollRuntime.velocity / 60, -1, 1) * moving;
    const previousScroll = s.scroll;
    s.scroll = THREE.MathUtils.damp(s.scroll, scrollLean, 5, dt);
    flaskRuntime.tiltVelocity.y += (s.scroll - previousScroll) * 1.6;

    const intro = easeOutCubic(flaskRuntime.intro);
    // Brisée (T1) : éclats et gerbe prennent le relais ; elle se reconstitue en remontant
    group.visible = !flaskRuntime.broken;
    // Surchauffe : tremblement nerveux, de plus en plus fort
    const tremble = tuning.shatter.tremble * overheat * overheat;
    const shiverX = (Math.sin(t * 83) + Math.sin(t * 131 + 1.7) * 0.6) * tremble;
    const shiverY = (Math.sin(t * 97 + 0.4) + Math.sin(t * 149 + 2.3) * 0.5) * tremble;
    group.position.set(drift + shiverX, bob - (1 - intro) * 0.6 + shiverY, 0);
    group.rotation.set(
      -s.look.y * look * 0.45 + (1 - intro) * 0.2 + s.scroll * 0.14,
      s.look.x * look,
      sway - s.look.x * look * 0.4 + s.kick * 0.32 + (1 - intro) * -0.12 + Math.sin(t * 71 + 0.9) * tremble * 1.6,
    );
    group.updateMatrixWorld();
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

    // Niveau : vide pendant l'entrée en scène, puis remplissage jusqu'au niveau du parcours
    const fillTarget = mix(EMPTY_LEVEL, lab.fillLevel, flaskRuntime.introFill);
    flaskRuntime.fill = THREE.MathUtils.damp(flaskRuntime.fill, fillTarget, 2.2, dt);
    flaskRuntime.surfaceY = flaskRuntime.ballCenter.y + flaskRuntime.fill;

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
    if (tilt.length() > w.maxTilt) tilt.setLength(w.maxTilt);
    flaskRuntime.ripple =
      w.ripple +
      w.boilRipple * flaskRuntime.boil +
      0.012 * Math.min(tv.length(), 1) +
      0.006 * flaskRuntime.burst +
      0.018 * flaskRuntime.splash;
    flaskRuntime.swell = w.swell * (1 + flaskRuntime.boil * 0.6 + flaskRuntime.splash * 0.8);
  }, -5);

  const onPointerOver = (event: ThreeEvent<PointerEvent>) => {
    if (event.pointerType === 'touch') return;
    event.stopPropagation();
    useLab.getState().setHovered(true);
  };
  const onPointerOut = () => useLab.getState().setHovered(false);
  const onClick = (event: ThreeEvent<MouseEvent>) => {
    if (targetsInterface(event)) return;
    event.stopPropagation();
    // Fiole en surchauffe : le clic déclenche T1 (comme le défilement)
    if (isOverheating()) goToSection('tunnel');
    else useLab.getState().shakeFlask();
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
        {/* Zone de survol : coque simplifiée, jamais dessinée */}
        <mesh geometry={proxy} onPointerOver={onPointerOver} onPointerOut={onPointerOut} onClick={onClick}>
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
    </group>
  );
}
