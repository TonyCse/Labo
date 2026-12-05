import { useFrame, type ThreeEvent } from '@react-three/fiber';
import gsap from 'gsap';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mix, organicNoise } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';
import { Bubbles } from './Bubbles';
import { FLASK } from './flask.constants';
import { createOuterShellGeometry } from './flask.geometry';
import { FlaskGlass } from './FlaskGlass';
import { flaskRuntime } from './flaskRuntime';
import { Graduations } from './Graduations';
import { Liquid } from './Liquid';
import { NeonRim } from './NeonRim';
import { Vapor } from './Vapor';

/** Centre de la boîte englobante (repère fiole) : on le place à l'origine du monde. */
const BBOX_CENTER_Y = (FLASK.topY + FLASK.bottomY) / 2;
const EMPTY_LEVEL = -FLASK.ball.innerRadius * 0.93;

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** Clic sur un élément d'interface posé par-dessus le canvas : la fiole l'ignore. */
function targetsInterface(event: ThreeEvent<MouseEvent>) {
  const target = event.nativeEvent.target;
  return target instanceof Element && target.closest('a, button, input, select, textarea, [data-ui]') !== null;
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
    return () => {
      offImpulse();
      offBurst();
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

    // Ébullition (survol) lissée, gerbe de bulles qui retombe
    flaskRuntime.boil = THREE.MathUtils.damp(flaskRuntime.boil, lab.hovered ? 1 : 0, lab.hovered ? 2.4 : 1.3, dt);
    flaskRuntime.burst = Math.max(0, flaskRuntime.burst - dt * 0.8);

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
    group.position.set(drift, bob - (1 - intro) * 0.6, 0);
    group.rotation.set(
      -s.look.y * look * 0.45 + (1 - intro) * 0.2 + s.scroll * 0.14,
      s.look.x * look,
      sway - s.look.x * look * 0.4 + s.kick * 0.32 + (1 - intro) * -0.12,
    );
    group.updateMatrixWorld();
    flaskRuntime.matrix.copy(group.matrixWorld);
    flaskRuntime.ballCenter.setFromMatrixPosition(group.matrixWorld);
    flaskRuntime.lift = group.position.y;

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
      w.ripple + w.boilRipple * flaskRuntime.boil + 0.012 * Math.min(tv.length(), 1) + 0.006 * flaskRuntime.burst;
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
    useLab.getState().shakeFlask();
  };

  return (
    <group position={[0, -BBOX_CENTER_Y, 0]}>
      <group ref={motion}>
        <FlaskGlass />
        <Liquid />
        <Bubbles />
        <NeonRim />
        <Graduations />
        <Vapor />
        {/* Zone de survol : coque simplifiée, jamais dessinée */}
        <mesh geometry={proxy} onPointerOver={onPointerOver} onPointerOut={onPointerOut} onClick={onClick}>
          <meshBasicMaterial visible={false} />
        </mesh>
      </group>
    </group>
  );
}
