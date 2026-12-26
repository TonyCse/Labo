'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { popRuntime, popTime, punctureTime } from '../balloon/pop';
import { TEAR_MAX } from '../balloon/shaders';
import { balloonView } from '../balloon/view';
import { CastleRig, castleCards, KIND_FLAT } from '../cards/castle';
import { CARD_CORNER, CARD_THICKNESS, drawAtlases, FLOAT_MAX, LETTER_CARDS, type CardAtlases } from '../cards/deck';
import { createCardGeometry, createCardInstances, createShadowGeometry } from '../cards/geometry';
import { CardRig, type CardPose } from '../cards/motion';
import { CARD_FS, CARD_SHADOW_FS, CARD_SHADOW_VS, CARD_VS, CASTLE_FLOOR_FS, CASTLE_FLOOR_VS, CASTLE_TENTS, LETTERS } from '../cards/shaders';
import { castleRuntime } from '../castle';
import { composeHeight } from '../scroll';
import { BZ_QUALITY, WORD, type BizarreTuning } from '../config';
import { backgroundUniforms } from './backgroundGlsl';
import { Job, runIdle } from '../jobs';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';

/** Étages du château garantis (cartes comprises à toute qualité, portrait compris) : CONTACT tient à son pied. */
const CASTLE_LEVELS = 4;

// Cartes du contact (2026-12-25, demandé : « quand le ballon éclate voir des cartes de jeu (trèfle, cœur…)
// qui volent et ensuite qui viennent se déposer sur l'écran avec le mot CONTACT, tandis que d'autres
// continuent à flotter et se balader derrière ; réalisme pur ») : le ballon en était plein. Au perçage, la
// déchirure les libère une à une, l'éclatement les projette au ralenti (même temps de scène que les lambeaux,
// `balloon/pop.ts` : réversible au défilement), puis les sept cartes du mot sont attrapées et posées sur
// l'écran, les autres flottent derrière (et quelques-unes tout près de l'objectif). Même caméra que le ballon
// (`balloon/view.ts`) : les lambeaux les cachent. Mise au point qui passe du ballon au mot (flou par carte,
// cartes triées du plus loin au plus près). Ombres sur le papier (quads projetés vers la lumière, avant les
// cartes) et des cartes du mot les unes sur les autres (shader). Posées : survol (soulevée, penchée sous le
// pointeur ; pas de pastille au curseur, demandé), clic ou tap : elle glisse hors de sa voisine, vient devant,
// fait un tour sur elle-même et revient dessous. Aucune carte du mot n'en traverse une autre (`separate` :
// celles qui reposent sur une carte soulevée se soulèvent avec elle). Faces dessinées sur le temps libre
// dès l'arrivée (`cards/deck.ts`, `jobs.ts`), envoyées au GPU d'avance. Gel, mouvement réduit : état final,
// immobile (ni dérive ni survol).
//
// Château de cartes (2026-12-26, demandé : « les cartes forment un château de cartes avec un formulaire de
// contact sur une carte qui vient se positionner devant et une phrase « Construisons ensemble » » ; `castle.ts`,
// `cards/castle.ts`) : en défilant après le mot, les cartes (celles du mot d'abord) partent une à une vers leur
// place (temps réel, à rebours en remontant), arrivent d'en haut, vacillent sur leur pied ; chaque carte posée
// fait frémir le château, le survol aussi. Sol : traits de contact, pénombre des tipis, ombre portée. Puis une
// carte vierge arrive de sous l'écran, retournée, se redresse face à nous : le formulaire HTML (`dom/Contact.tsx`)
// la suit exactement (homographie `matrix3d` pendant le vol, `translate` en px entiers au repos). À l'envoi,
// elle bascule et va couronner le château.

const CLICK_SLOP = 8;
/** Écart gardé entre deux cartes du mot qui se recouvrent (part de la largeur, épaisseur comprise). */
const GAP = 0.012;
/** Points du contour (et le centre) d'une carte, en part de sa largeur / hauteur : tests de recouvrement. */
const OUTLINE: number[] = [0, 0];
for (let k = 0; k <= 8; k++) {
  const t = -0.5 + k / 8;
  OUTLINE.push(t, -0.5, t, 0.5, -0.5, t, 0.5, t);
}
const CLICK_TIME = 500;
const INTERACTIVE = 'a[href], button, input, select, textarea, label, [data-ui], [data-bz-ui]';
/** Lumière des ombres (repère de la vue) : en haut à gauche, presque de face. */
const SHADOW_LIGHT = new THREE.Vector3(-0.32, 0.5, 1).normalize();
/** Fenêtre du studio (repère de la vue, `KEY` des shaders du ballon). */
const KEY_DIR = new THREE.Vector3(-0.5534, 0.654, 0.5031);
/** Lumière du sol du château (repère du château : x le long des tipis, z le long des cartes) : haute, à gauche, devant. */
const FLOOR_LIGHT = new THREE.Vector3(-0.45, 1, 0.35).normalize();
/** Ombre de la carte du formulaire : plan juste derrière elle (part de la hauteur de carte), force. */
const FORM_SHADOW_GAP = 0.16;
const FORM_SHADOW = 1.5;
/** Carte du formulaire arrivée : biais qui se résorbe (s), puis repos exact (formulaire au pixel près). */
const FORM_SETTLE = 1.1;
/** Effondrement : places suivies (château de 5 étages : 40, plus la couronne), durée d'un rebond (s). */
const FALL_SLOTS = 48;
const FALL_BOUNCE = 0.24;

// Temporaires du château
const tv = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), d: new THREE.Vector3(), up: new THREE.Vector3(), cam: new THREE.Vector3(), fall: new THREE.Vector3() };
const tq = { a: new THREE.Quaternion(), b: new THREE.Quaternion() };
/** Carte du formulaire : normale de sa face, direction de l'objectif (`writeForm`). */
const formFace = { normal: new THREE.Vector3(), eye: new THREE.Vector3() };
const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Atlas d'attente (1 × 1, papier) tant que les faces ne sont pas dessinées. */
function placeholder() {
  const t = new THREE.DataTexture(new Uint8Array([247, 246, 241, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

export function Cards() {
  const visiblePart = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const quality = useBizarre((s) => s.quality);
  const gl = useThree((s) => s.gl);
  const cards = useRef<THREE.Mesh>(null);
  const shadows = useRef<THREE.Mesh>(null);
  const clock = useRef(0);
  const atlasScale = useRef(BZ_QUALITY[useBizarre.getState().quality].cardAtlas);
  // Toujours de quoi bâtir `CASTLE_LEVELS` étages : CONTACT au pied du château (2026-12-26, demandé : en qualité
  // moyenne, 18 figurantes, il manquait une carte ; 3 étages, base de 6 places, le dernier T posé plus haut)
  const floating = Math.min(Math.max(BZ_QUALITY[quality].cards, castleCards(CASTLE_LEVELS) - LETTER_CARDS.length), FLOAT_MAX);
  const front = BZ_QUALITY[quality].cardsFront;

  // Matériaux (partagés quelle que soit la qualité)
  const materials = useMemo(() => {
    const letterInv = Array.from({ length: LETTERS }, () => new THREE.Matrix4());
    const common = {
      ...balloonView.uniforms,
      uSize: { value: new THREE.Vector3(0.5, 0.78, 0.003) },
      uShadowL: { value: new THREE.Vector3() },
    };
    const card = new THREE.ShaderMaterial({
      vertexShader: CARD_VS,
      fragmentShader: CARD_FS,
      uniforms: {
        ...common,
        uPxScale: { value: 1000 },
        uWindow: { value: 1 },
        uMullion: { value: 0.03 },
        uHi: { value: placeholder() as THREE.Texture },
        uLo: { value: placeholder() as THREE.Texture },
        uHiSize: { value: new THREE.Vector2(1, 1) },
        uLoSize: { value: new THREE.Vector2(1, 1) },
        uPaper: { value: new THREE.Color('#f7f6f1') },
        uInk: { value: new THREE.Color() },
        uGloss: { value: 1 },
        uLinen: { value: 1 },
        uOcclude: { value: 1 },
        uKeyPos: { value: new THREE.Vector4() },
        uLetterInv: { value: letterInv },
        uLetterOn: { value: new Array<number>(LETTERS).fill(0) },
        uCastleUp: { value: new THREE.Vector3(0, 1, 0) },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: true,
    });
    const shadow = new THREE.ShaderMaterial({
      vertexShader: CARD_SHADOW_VS,
      fragmentShader: CARD_SHADOW_FS,
      uniforms: {
        ...common,
        uPaperPlane: { value: new THREE.Vector4() },
        uShadow: { value: 0.3 },
        uShadowTint: { value: new THREE.Color() },
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
    });
    // Sol du château (multiplié, sous les cartes)
    const floor = new THREE.ShaderMaterial({
      vertexShader: CASTLE_FLOOR_VS,
      fragmentShader: CASTLE_FLOOR_FS,
      uniforms: {
        ...balloonView.uniforms,
        uCastle: { value: new THREE.Matrix4() },
        uRect: { value: new THREE.Vector4() },
        uLight: { value: FLOOR_LIGHT.clone() },
        uHeight: { value: 1 },
        uHalfX: { value: 1 },
        uHalfZ: { value: 0.3 },
        uCardH: { value: 1 },
        uTents: { value: Array.from({ length: CASTLE_TENTS }, () => new THREE.Vector3()) },
        uBuilt: { value: 0 },
        uFloor: { value: 1 },
        uTint: { value: new THREE.Color() },
      },
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.ZeroFactor,
    });
    return { card, shadow, floor, letterInv };
  }, []);

  // Cartes : chorégraphie et attributs par instance (refaits si la qualité change le nombre)
  const parts = useMemo(() => {
    const rig = new CardRig(floating, front);
    // Une carte de plus : la carte vierge du formulaire (dernière instance)
    const total = rig.count + 1;
    const inst = createCardInstances(total);
    // Ordre du château : les lettres (C, O, N, T, A, C, T : l'étage du bas), les cartes du premier plan (elles
    // quittent l'objectif), les autres
    const letters: number[] = [];
    const fronts: number[] = [];
    const others: number[] = [];
    rig.seeds.forEach((seed, i) => (seed.letter >= 0 ? letters : seed.front ? fronts : others).push(i));
    letters.sort((a, z) => rig.seeds[a].letter - rig.seeds[z].letter);
    return {
      rig,
      inst,
      total,
      form: rig.count,
      castle: new CastleRig(),
      castleOrder: [...letters, ...fronts, ...others],
      /** Place de chaque carte au château (-1 : hors du château). */
      slotOf: new Int16Array(rig.count).fill(-1),
      /** Temps (s, réel) depuis son départ vers le château. */
      timers: new Float32Array(rig.count),
      /** Part du château (0 → 1 au début du vol) : ombres, pénombre. */
      weight: new Float32Array(total),
      geometry: createCardGeometry(inst),
      shadowGeometry: createShadowGeometry(inst),
      poses: Array.from({ length: total }, (): CardPose => ({ pos: new THREE.Vector3(), quat: new THREE.Quaternion(), bendX: 0, bendY: 0, landed: 0, shown: false })),
      order: Array.from({ length: total }, (_, i) => i),
      depth: new Float32Array(total),
      blur: new Float32Array(total),
    };
  }, [floating, front]);

  const floorGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    // Face vers le haut (vue d'au-dessus)
    g.setIndex([0, 2, 1, 0, 3, 2]);
    return g;
  }, []);
  const floorRef = useRef<THREE.Mesh>(null);

  // Château : vol de la carte du formulaire et de son envoi (s), frémissement, formulaire HTML (écritures de
  // style seulement quand elles changent)
  const tower = useRef({
    formT: 0,
    sendT: 0,
    energy: 0,
    px: -1e5,
    py: -1e5,
    form: null as HTMLElement | null,
    root: null as HTMLElement | null,
    phrase: null as HTMLElement | null,
    /** Taille de la phrase (px), mesurée au redimensionnement. */
    phraseSize: { key: '', w: 0, h: 0 },
    cache: new Map<string, string>(),
    quad: [0, 0, 0, 0, 0, 0, 0, 0],
    /**
     * Effondrement : phase (0 rien, 1 chute, 2 pause, 3 rembobinage), temps de la chute (s, rejoué à rebours),
     * pause écoulée, fin de la chute ; par place (et la couronne, dernière) : retard, durée, rebond (hauteur),
     * culbute (rad) ; part tombée de l'image (sol). Tirage différent à chaque clic (`fallSeed`).
     */
    fallPhase: 0,
    fallT: 0,
    fallHold: 0,
    fallEnd: 0,
    fallSeed: 0,
    fallDelay: new Float32Array(FALL_SLOTS),
    fallDur: new Float32Array(FALL_SLOTS),
    fallBounce: new Float32Array(FALL_SLOTS),
    fallSpin: new Float32Array(FALL_SLOTS),
    fallK: new Float32Array(FALL_SLOTS),
  });

  // Survol, tour au clic (cartes du mot posées) ; pointeur lu sur `window`
  const ui = useRef({
    x: -1e5,
    y: -1e5,
    blocked: false,
    touch: false,
    press: null as { x: number; y: number; t: number; id: number } | null,
    hover: -1,
    lift: new Float32Array(LETTERS),
    liftV: new Float32Array(LETTERS),
    tiltX: new Float32Array(LETTERS),
    tiltY: new Float32Array(LETTERS),
    flip: new Float32Array(LETTERS).fill(-1),
    /** Carte qui tourne, passée devant toutes les autres (le temps du tour). */
    top: new Uint8Array(LETTERS),
    /** Ordre des cartes du mot, de la plus basse à la plus haute (empilement). */
    stack: Array.from({ length: LETTERS }, (_, L) => LETTERS - 1 - L),
    /** Carte de la chorégraphie qui porte chaque lettre. */
    card: new Int16Array(LETTERS).fill(-1),
    quads: Array.from({ length: LETTERS }, () => [0, 0, 0, 0, 0, 0, 0, 0]),
    landed: new Float32Array(LETTERS),
    local: Array.from({ length: LETTERS }, () => [0, 0]),
    tmp: new THREE.Vector3(),
    tmp2: new THREE.Vector3(),
    q: new THREE.Quaternion(),
    m: new THREE.Matrix4(),
    one: new THREE.Vector3(1, 1, 1),
    axisX: new THREE.Vector3(1, 0, 0),
    axisY: new THREE.Vector3(0, 1, 0),
    shown: false,
    /**
     * Clic (ou tap) hors des cartes du mot et du DOM interactif : peut-être sur le château ; sa position (au
     * toucher, `pointerleave` suit le `pointerup` et efface `x` / `y` avant l'image).
     */
    clicked: false,
    clickX: 0,
    clickY: 0,
  });

  useEffect(
    () => () => {
      parts.geometry.dispose();
      parts.shadowGeometry.dispose();
    },
    [parts],
  );
  useEffect(() => () => floorGeometry.dispose(), [floorGeometry]);
  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    Object.assign(window, { __bizarreCards: { parts, tower: tower.current } });
  }, [parts]);
  useEffect(() => {
    const t = tower.current;
    t.form = document.querySelector<HTMLElement>('.bz-cardform');
    t.root = document.querySelector<HTMLElement>('.bz-contact');
    t.phrase = document.querySelector<HTMLElement>('.bz-contact__phrase');
    t.cache.clear();
    t.phraseSize.key = '';
    return () => {
      t.form = null;
      t.root = null;
      t.phrase = null;
      backgroundUniforms.uHushK.value = 0;
    };
  }, []);
  useEffect(
    () => () => {
      materials.card.dispose();
      materials.shadow.dispose();
      materials.floor.dispose();
      (materials.card.uniforms.uHi.value as THREE.Texture).dispose();
      (materials.card.uniforms.uLo.value as THREE.Texture).dispose();
    },
    [materials],
  );

  // Faces dessinées sur le temps libre une fois la police du mot chargée, puis envoyées au GPU ; si
  // l'éclatement arrive avant, le reste se dessine d'un trait (`atlas.current.finish`)
  const atlas = useRef<{ finish: () => void } | null>(null);
  useEffect(() => {
    let stop: (() => void) | null = null;
    let alive = true;
    let installed = false;
    const job = new Job<CardAtlases>(drawAtlases(atlasScale.current, WORD.family, FLOAT_MAX));
    const install = () => {
      if (installed || !job.done || !job.result) return;
      installed = true;
      const u = materials.card.uniforms;
      const make = (canvas: HTMLCanvasElement) => {
        const t = new THREE.CanvasTexture(canvas);
        t.colorSpace = THREE.SRGBColorSpace;
        t.flipY = false;
        t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true;
        gl.initTexture(t);
        return t;
      };
      (u.uHi.value as THREE.Texture).dispose();
      (u.uLo.value as THREE.Texture).dispose();
      u.uHi.value = make(job.result.hi);
      u.uLo.value = make(job.result.lo);
      (u.uHiSize.value as THREE.Vector2).set(job.result.hi.width, job.result.hi.height);
      (u.uLoSize.value as THREE.Vector2).set(job.result.lo.width, job.result.lo.height);
    };
    atlas.current = {
      finish: () => {
        if (installed || !alive) return;
        stop?.();
        job.finish();
        install();
      },
    };
    void document.fonts
      .load(`${WORD.weight} 100px ${WORD.family}`, 'CONTACTB')
      .catch(() => [])
      .then(() => {
        if (!alive || installed) return;
        stop = runIdle(() => {
          job.step();
          if (!job.done) return true;
          install();
          return false;
        });
      });
    return () => {
      alive = false;
      atlas.current = null;
      stop?.();
    };
  }, [gl, materials]);

  useEffect(() => {
    const s = ui.current;
    const read = (event: PointerEvent) => {
      s.x = event.clientX;
      s.y = event.clientY;
      s.touch = event.pointerType !== 'mouse';
      s.blocked = event.target instanceof Element && event.target.closest(INTERACTIVE) !== null;
    };
    const onMove = (event: PointerEvent) => read(event);
    const onDown = (event: PointerEvent) => {
      read(event);
      if (event.button === 0) s.press = { x: s.x, y: s.y, t: event.timeStamp, id: event.pointerId };
    };
    const onUp = (event: PointerEvent) => {
      read(event);
      const press = s.press;
      s.press = null;
      if (!press || press.id !== event.pointerId) return;
      if (Math.hypot(s.x - press.x, s.y - press.y) > CLICK_SLOP || event.timeStamp - press.t > CLICK_TIME) return;
      const hit = hitCard(s.quads, s.landed, s.stack, s.x, s.y);
      if (hit >= 0 && s.flip[hit] < 0 && s.shown) s.flip[hit] = 0;
      else if (hit < 0 && !s.blocked && s.shown) {
        s.clicked = true;
        s.clickX = s.x;
        s.clickY = s.y;
      }
    };
    const onLeave = () => {
      s.x = -1e5;
      s.y = -1e5;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.documentElement.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  useFrame((state, delta) => {
    const mesh = cards.current;
    const shade = shadows.current;
    const ground = floorRef.current;
    if (!mesh || !shade || !ground) return;
    const { balloon: b, cards: c, castle: cs } = useBizarreTuning.getState();
    const bz = useBizarre.getState();
    const still = bz.freeze || bz.reducedMotion;
    const s = ui.current;
    const since = popTime(popRuntime.t, b) - punctureTime(b);
    let ready = (materials.card.uniforms.uHi.value as THREE.Texture).image instanceof HTMLCanvasElement;
    if (!ready && visiblePart && balloonView.live && since > 0) {
      atlas.current?.finish();
      ready = (materials.card.uniforms.uHi.value as THREE.Texture).image instanceof HTMLCanvasElement;
    }
    const show = visiblePart && balloonView.live && since > 0 && ready;
    mesh.visible = show;
    shade.visible = show;
    s.shown = show;
    const t = tower.current;
    if (!show) {
      s.landed.fill(0);
      s.flip.fill(-1);
      s.lift.fill(0);
      s.liftV.fill(0);
      s.top.fill(0);
      s.hover = -1;
      parts.timers.fill(0);
      t.formT = 0;
      t.sendT = 0;
      t.energy = 0;
      t.fallPhase = 0;
      t.fallT = 0;
      s.clicked = false;
      ground.visible = false;
      hideForm(t);
      backgroundUniforms.uHushK.value = 0;
      return;
    }
    const dt = Math.min(delta, 0.1);
    if (!still) clock.current += dt;
    const tf = still ? 0 : clock.current;

    const { rig, inst, poses, order, depth, blur, castle, castleOrder, slotOf, timers, weight } = parts;
    const F = parts.form;
    const camera = balloonView.camera;
    rig.frame(camera, balloonView.distance, s.tmp.set(0, balloonView.center, 0), balloonView.radius, c, Math.max(b.tear, 0.01), TEAR_MAX);
    const W = state.size.width;
    const H = state.size.height;
    const dpr = state.viewport.dpr;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const pxScale = H / 2 / tan;
    // Mise au point : du ballon au plan du mot, pendant que les lettres arrivent
    const rack = smoothstep(c.letterAt - 0.1, c.letterAt + 6 * c.letterGap + c.flight * 0.85, since);
    const focus = THREE.MathUtils.lerp(balloonView.distance, rig.plane, rack);
    const w = rig.width;
    const h = rig.height;

    // Château : `levels` étages (4 : la base de 4 tipis a 8 places pour les 7 lettres de CONTACT ; au plus 5, 4 en
    // portrait), moins s'il manque des cartes ; places de l'image ; cadre du formulaire gardé pendant la saisie
    // (clavier du téléphone)
    const k = castleRuntime;
    const portrait = rig.viewAspect <= 1.2;
    let levels = Math.max(1, Math.min(Math.round(cs.levels), portrait ? CASTLE_LEVELS : 5));
    while (levels > 1 && castleCards(levels) > rig.count) levels--;
    const S = castleCards(levels);
    const typing = t.form !== null && document.activeElement !== null && t.form.contains(document.activeElement);
    castle.frame(rig, levels, k.build, W, H, cs, CARD_THICKNESS * w, typing, composeHeight(H));
    const snap = still || k.snap;
    const flight = Math.max(cs.flight, 0.1);
    const settle = Math.max(cs.settle, 0.03);
    const TMAX = flight + 5 * settle;
    const rewind = Math.max(cs.rewind, 1);
    slotOf.fill(-1);
    for (let j = 0; j < rig.count; j++) {
      const i = castleOrder[j];
      const inCastle = j < S;
      if (inCastle) slotOf[i] = j;
      const go = inCastle && k.build >= (j + 0.5) / S - 1e-6;
      const prev = timers[i];
      timers[i] = !inCastle ? 0 : snap ? (go ? TMAX : 0) : go ? Math.min(TMAX, prev + dt) : Math.max(0, prev - dt * rewind);
      // Chaque carte posée fait frémir le château
      if (!snap && prev < flight && timers[i] >= flight) t.energy = Math.min(1.4, t.energy + 0.5);
      weight[i] = smoothstep(0, 0.3, timers[i] / flight);
    }
    // Carte du formulaire : appelée à la fin du défilement ; envoyée, elle couronne le château (en remontant,
    // elle revient devant puis repart)
    const formFlight = Math.max(cs.formFlight, 0.2);
    const sendFlight = Math.max(cs.sendFlight, 0.2);
    const FORM_MAX = formFlight + FORM_SETTLE;
    const SEND_MAX = sendFlight + 5 * settle;
    const wantSend = k.sent && k.form && t.formT >= formFlight;
    const sendPrev = t.sendT;
    t.sendT = snap ? (k.sent && k.form ? SEND_MAX : 0) : Math.min(SEND_MAX, Math.max(0, t.sendT + (wantSend ? dt : -dt * rewind)));
    if (!snap && sendPrev < sendFlight && t.sendT >= sendFlight) t.energy = Math.min(1.4, t.energy + 0.9);
    if (snap) t.formT = k.form ? FORM_MAX : 0;
    else if (t.sendT <= 0) t.formT = Math.min(FORM_MAX, Math.max(0, t.formT + (k.form ? dt : -dt * rewind)));
    const uForm = Math.min(1, t.formT / formFlight);
    const uSend = Math.min(1, t.sendT / sendFlight);
    weight[F] = smoothstep(0.75, 1, uSend);

    // Effondrement : un clic sur le château bâti (toutes ses cartes posées) le fait tomber, puis il se
    // rembobine ; remonter la page pendant ce temps le rembobine vite, le gel le remet d'un coup
    let built = S > 0;
    for (let j = 0; j < S && built; j++) built = timers[castleOrder[j]] >= TMAX - 1e-3;
    if (s.clicked) {
      s.clicked = false;
      if (!still && built && t.fallPhase === 0 && S + 1 <= FALL_SLOTS && overCastle(castle, s.clickX, s.clickY, camera, W, H)) {
        startCollapse(t, castle, S, h, cs, camera, s.clickX, s.clickY, W, H, uSend >= 1 && k.sent);
      }
    }
    if (t.fallPhase !== 0 && still) {
      t.fallPhase = 0;
      t.fallT = 0;
    } else if (t.fallPhase === 1) {
      t.fallT = Math.min(t.fallEnd, t.fallT + dt);
      if (t.fallT >= t.fallEnd) {
        t.fallPhase = built ? 2 : 3;
        t.fallHold = 0;
      }
    } else if (t.fallPhase === 2) {
      t.fallHold += dt;
      if (t.fallHold >= cs.fallPause || !built) t.fallPhase = 3;
    }
    if (t.fallPhase === 3) {
      t.fallT -= dt * Math.max(cs.fallRewind, 0.2) * (built ? 1 : 3);
      if (t.fallT <= 0) {
        t.fallT = 0;
        t.fallPhase = 0;
        // Reposé : le château frémit
        t.energy = Math.min(1.4, t.energy + 1.1);
      }
    }
    const falling = t.fallPhase !== 0;
    const fallUp = tv.fall.set(0, 1, 0).applyQuaternion(castle.quat);
    let fallen = 0;

    const toward = rig.forward;
    for (let i = 0; i < rig.count; i++) {
      const pose = poses[i];
      rig.pose(i, since, tf, c, pose);
      const L = rig.seeds[i].letter;
      if (L < 0) continue;
      s.card[L] = i;
      // Partie au château : ni survol, ni tour, ni écart avec les autres
      s.landed[L] = weight[i] > 0 ? 0 : pose.landed;
      if (s.flip[L] >= 0) {
        // Tour : elle glisse hors de sa voisine de devant (à gauche), vient devant toutes les autres, tourne
        // sur elle-même, puis redescend à sa place et glisse dessous
        const k = Math.min(1, s.flip[L] / Math.max(c.flipTime, 0.3));
        const slide = smoothstep(0, 0.16, k) * (1 - smoothstep(0.86, 1, k));
        const lift = smoothstep(0.14, 0.34, k) * (1 - smoothstep(0.66, 0.86, k));
        const turn = smoothstep(0.3, 0.72, k);
        pose.pos.addScaledVector(rig.right, c.flipSlide * w * slide).addScaledVector(toward, -c.flipLift * w * lift);
        pose.quat.multiply(s.q.setFromAxisAngle(s.axisY, 2 * Math.PI * turn));
        // Le carton fléchit en tournant (air), revient à plat
        pose.bendX += (0.18 / w) * Math.sin(2 * Math.PI * turn) * lift;
        s.top[L] = k > 0.2 && k < 0.84 ? 1 : 0;
        s.flip[L] = k >= 1 ? -1 : s.flip[L] + dt;
      } else {
        s.top[L] = 0;
        // Survol : soulevée, penchée vers le point survolé
        if (!still && s.lift[L] > 1e-4) {
          pose.pos.addScaledVector(toward, -c.hoverLift * w * s.lift[L]);
          s.q.setFromAxisAngle(s.axisX, THREE.MathUtils.degToRad(-c.hoverTilt) * s.tiltY[L] * s.lift[L]);
          pose.quat.multiply(s.q);
          s.q.setFromAxisAngle(s.axisY, THREE.MathUtils.degToRad(c.hoverTilt) * s.tiltX[L] * s.lift[L]);
          pose.quat.multiply(s.q);
        }
      }
    }
    // Empilement : la carte qui tourne passe devant le temps du tour (elle ne recouvre alors plus sa voisine)
    s.stack.sort((a, z) => (s.top[a] ? 100 : LETTERS - 1 - a) - (s.top[z] ? 100 : LETTERS - 1 - z));
    separate(s.stack, s.card, poses, s.landed, toward, w, rig.height, s.tmp, s.tmp2, s.q);

    // Château : vol vers sa place (Bézier depuis la pose libre de l'image, montée en partant, arrivée d'en
    // haut), une carte sur trois fait un tour sur elle-même en route ; posée, elle vacille sur son pied puis
    // frémit avec le château (plus haut, plus fort)
    const castleUp = tv.up.set(0, 1, 0).applyQuaternion(castle.quat);
    const camUp = rig.up;
    const shiver = THREE.MathUtils.degToRad(cs.shiver) * t.energy;
    let builtSum = 0;
    for (let i = 0; i < rig.count; i++) {
      const j = slotOf[i];
      const pose = poses[i];
      if (j < 0) {
        // Restées libres : repoussées loin derrière le château le long du regard (même place à l'écran, plus
        // petites et floues)
        const seed = rig.seeds[i];
        if (seed.letter < 0 && k.build > 0) {
          const d = rig.depth(pose.pos);
          const far = castle.depth * 1.9 + h;
          if (d < far && d > 0.05) {
            const kk = 1 + (far / d - 1) * smoothstep(0, 0.4, k.build);
            pose.pos.sub(rig.eye).multiplyScalar(kk).add(rig.eye);
          }
        }
        continue;
      }
      const time = timers[i];
      if (time <= 0) continue;
      const slot = castle.slots[j];
      const u = Math.min(1, time / flight);
      const fu = u * u * (3 - 2 * u);
      const p0 = tv.a.copy(pose.pos);
      const p1 = tv.b.copy(slot.pos).sub(p0).multiplyScalar(0.3).add(p0).addScaledVector(camUp, 0.9 * h);
      const p2 = tv.c.copy(slot.pos).addScaledVector(castleUp, 1.0 * h);
      bezier(pose.pos, p0, p1, p2, slot.pos, fu);
      const e = smoothstep(0.05, 0.9, u);
      const spin = j % 3 === 1 ? 2 * Math.PI * (1 - smoothstep(0, 0.85, u)) : 0;
      tq.b.copy(slot.quat).multiply(tq.a.setFromAxisAngle(AXIS_Y, spin));
      pose.quat.slerp(tq.b, e);
      const air = (0.05 / w) * Math.sin(Math.PI * u);
      pose.bendX = THREE.MathUtils.lerp(pose.bendX, 0, e) + air;
      pose.bendY = THREE.MathUtils.lerp(pose.bendY, 0, e) + air * 0.25;
      const landed = smoothstep(0.85, 1, u);
      builtSum += landed;
      if (time > flight || shiver > 0) {
        const v = Math.max(0, time - flight);
        const wob = THREE.MathUtils.degToRad(cs.wobble) * Math.exp(-v / settle) * Math.sin((2 * Math.PI * v) / (settle * 1.3)) * (j % 2 === 0 ? 1 : -1) * (time > flight ? 1 : 0);
        const shake = shiver * Math.sin(tf * 2 * Math.PI * 6.5 + j * 1.7) * (1 + 0.5 * slot.level) * landed;
        if (slot.kind === KIND_FLAT) pivotPose(pose, AXIS_X, (wob + shake) * 0.4, 0);
        else pivotPose(pose, AXIS_X, wob + shake, -h / 2);
      }
      t.fallK[j] = 0;
      if (falling) {
        t.fallK[j] = fallPose(pose, slot, castle.heap[j], t, j, fallUp, w);
        fallen += t.fallK[j];
      }
    }
    if (!still) t.energy *= Math.exp(-dt / 0.45);
    else t.energy = 0;

    // Carte du formulaire : de sous l'écran, retournée et penchée, jusqu'à sa place face à nous (passe un peu
    // devant puis recule), biais qui se résorbe ; envoyée : bascule et va couronner le château
    const fp = poses[F];
    fp.shown = t.formT > 0 || t.sendT > 0;
    fp.landed = 0;
    const rest = castle.form;
    if (t.sendT > 0) {
      const fu = uSend * uSend * (3 - 2 * uSend);
      // Arc qui reste dans le cadre : monte d'un quart d'écran en reculant vers le château, puis se pose
      const p0 = tv.a.copy(rest.pos);
      const p1 = tv.b.copy(p0).lerp(castle.crown.pos, 0.35);
      const reach = 2 * rig.tanHalf * Math.max(tv.d.copy(p1).sub(rig.eye).dot(rig.forward), 0);
      p1.addScaledVector(camUp, 0.22 * reach);
      const p2 = tv.c.copy(castle.crown.pos).addScaledVector(castleUp, 0.9 * h);
      bezier(fp.pos, p0, p1, p2, castle.crown.pos, fu);
      fp.quat.copy(rest.quat).slerp(castle.crown.quat, smoothstep(0.05, 0.85, uSend));
      fp.bendX = (0.05 / w) * Math.sin(Math.PI * uSend);
      fp.bendY = fp.bendX * 0.25;
      if (t.sendT > sendFlight || shiver > 0) {
        const v = Math.max(0, t.sendT - sendFlight);
        const wob = THREE.MathUtils.degToRad(cs.wobble) * Math.exp(-v / settle) * Math.sin((2 * Math.PI * v) / (settle * 1.3)) * (t.sendT > sendFlight ? 1 : 0);
        const shake = shiver * Math.sin(tf * 2 * Math.PI * 6.5 + 4.1) * (1 + 0.5 * levels) * smoothstep(0.85, 1, uSend);
        // Debout sur le faîte : elle se balance dans son plan autour de son bord bas
        pivotPose(fp, AXIS_Z, (wob + shake) * 0.6, -h / 2);
      }
      // Effondrement : la couronne tombe avec le château (seulement posée : partie en vol, elle n'y était pas)
      if (falling && t.fallDur[S] > 0) {
        tv.a.copy(castle.crown.pos);
        tq.a.copy(castle.crown.quat);
        fallPose(fp, { pos: tv.a, quat: tq.a }, castle.heap[S], t, S, fallUp, w);
      }
    } else if (t.formT > 0) {
      const ease = 1 - Math.pow(1 - uForm, 3);
      const p0 = tv.a.copy(castle.formStart);
      const reach = p0.distanceTo(rest.pos);
      const p1 = tv.b.copy(p0).addScaledVector(camUp, 0.55 * reach);
      const p2 = tv.c.copy(rest.pos).addScaledVector(toward, -0.45 * h);
      bezier(fp.pos, p0, p1, p2, rest.pos, ease);
      const turn = smoothstep(0.08, 0.8, uForm);
      const askew = 1 - smoothstep(0.25, 1, uForm);
      const v = Math.max(0, t.formT - formFlight);
      const tilt = THREE.MathUtils.degToRad(-22) * askew + THREE.MathUtils.degToRad(3.5) * Math.exp(-v / 0.22) * Math.cos((2 * Math.PI * v) / 0.5) * (t.formT > formFlight ? 1 : 0);
      fp.quat
        .copy(rest.quat)
        .multiply(tq.a.setFromAxisAngle(AXIS_Z, tilt))
        .multiply(tq.b.setFromAxisAngle(AXIS_X, THREE.MathUtils.degToRad(-20) * askew));
      fp.quat.multiply(tq.a.setFromAxisAngle(AXIS_Y, Math.PI * (1 - turn)));
      fp.bendX = (0.06 / w) * Math.sin(Math.PI * uForm);
      fp.bendY = fp.bendX * 0.25;
      if (t.formT >= FORM_MAX) {
        fp.pos.copy(rest.pos);
        fp.quat.copy(rest.quat);
        fp.bendX = 0;
        fp.bendY = 0;
      }
    }
    // Formulaire refusé : la carte tremble de côté (le formulaire HTML avec elle)
    const tau = (nowMs() - k.tremble) / 1000;
    const shakePx = !still && t.sendT <= 0 && tau >= 0 && tau < 0.55 ? 9 * Math.exp(-tau / 0.13) * Math.sin((2 * Math.PI * tau) / 0.085) : 0;
    if (shakePx !== 0) fp.pos.addScaledVector(rig.right, (shakePx * 2 * rest.depth * rig.tanHalf) / H);

    // Mise au point : du mot au château, puis un peu vers la carte du formulaire (le château se floute derrière)
    const castleShare = smoothstep(0, 0.25, k.build);
    const formIn = smoothstep(0.5, 1, uForm) * (1 - smoothstep(0, 0.5, uSend));
    let focusD = THREE.MathUtils.lerp(focus, castle.depth, castleShare);
    focusD = THREE.MathUtils.lerp(focusD, rest.depth, cs.focus * formIn);
    for (let i = 0; i < parts.total; i++) {
      depth[i] = rig.depth(poses[i].pos);
      const coc = 0.5 * c.aperture * Math.abs(1 / focusD - 1 / Math.max(depth[i], 0.05)) * pxScale;
      blur[i] = Math.min(coc, c.maxBlur) * dpr;
    }
    // La carte du formulaire reste nette pendant son arrivée (demandé) ; envoyée, elle rejoint le flou du château
    blur[F] *= smoothstep(0, 0.3, uSend);
    writeForm(t, fp, rest, uSend, t.formT >= FORM_MAX && t.sendT <= 0, k.sent && t.sendT >= sendFlight, shakePx, camera, w, h, W, H);
    writeCastle(t, castle, camera, W, H, w, smoothstep(0.7, 1, k.build), castleRuntime.shown > 0);
    // Survol du château : il frémit (sans tomber) ; seulement un pointeur qui bouge
    if (!still && !falling && !s.blocked && !(s.touch && !s.press) && builtSum > 0.3 * S) {
      const speed = Math.hypot(s.x - t.px, s.y - t.py) / Math.max(dt, 1e-3);
      if (overCastle(castle, s.x, s.y, camera, W, H)) t.energy = Math.max(t.energy, Math.min(0.8, speed / 1800));
    }
    t.px = s.x;
    t.py = s.y;

    // Quads des cartes du mot à l'écran (survol) ; carte survolée : la plus proche sous le pointeur
    for (let L = 0; L < LETTERS; L++) {
      const quad = s.quads[L];
      for (let k = 0; k < 4; k++) {
        const sx = k === 0 || k === 3 ? -0.5 : 0.5;
        const sy = k < 2 ? -0.5 : 0.5;
        s.tmp.set(sx * w, sy * rig.height, 0).applyQuaternion(rig.slot(L).quat).add(rig.slot(L).pos).project(camera);
        quad[2 * k] = (s.tmp.x * 0.5 + 0.5) * W;
        quad[2 * k + 1] = (0.5 - s.tmp.y * 0.5) * H;
      }
    }
    const hover = still || s.blocked || (s.touch && !s.press) ? -1 : hitCard(s.quads, s.landed, s.stack, s.x, s.y);
    s.hover = hover;
    // Ressorts du survol (soulèvement amorti, penchée vers le point survolé)
    for (let L = 0; L < LETTERS; L++) {
      const target = L === hover ? 1 : 0;
      const k = 170;
      const damp = 2 * Math.sqrt(k) * 0.72;
      s.liftV[L] += (k * (target - s.lift[L]) - damp * s.liftV[L]) * dt;
      s.lift[L] += s.liftV[L] * dt;
      if (L === hover) {
        localPoint(s.quads[L], s.x, s.y, s.local[L]);
        s.tiltX[L] += (s.local[L][0] - s.tiltX[L]) * Math.min(1, dt * 12);
        s.tiltY[L] += (s.local[L][1] - s.tiltY[L]) * Math.min(1, dt * 12);
      }
    }

    // Tri du plus loin au plus près (transparence, flou)
    order.sort((a, z) => depth[z] - depth[a]);
    const pos = inst.pos.array as Float32Array;
    const quat = inst.quat.array as Float32Array;
    const bend = inst.bend.array as Float32Array;
    const data = inst.data.array as Float32Array;
    const more = inst.more.array as Float32Array;
    for (let n = 0; n < order.length; n++) {
      const i = order[n];
      const pose = poses[i];
      const isForm = i === F;
      const seed = isForm ? FORM_SEED : rig.seeds[i];
      pos[3 * n] = pose.pos.x;
      pos[3 * n + 1] = pose.pos.y;
      pos[3 * n + 2] = pose.pos.z;
      quat[4 * n] = pose.quat.x;
      quat[4 * n + 1] = pose.quat.y;
      quat[4 * n + 2] = pose.quat.z;
      quat[4 * n + 3] = pose.quat.w;
      bend[2 * n] = pose.bendX;
      bend[2 * n + 1] = pose.bendY;
      data[4 * n] = seed.cell;
      data[4 * n + 1] = blur[i];
      data[4 * n + 2] = pose.shown ? 1 : 0;
      data[4 * n + 3] = seed.letter;
      more[4 * n] = weight[i];
      more[4 * n + 1] = isForm ? 2 : slotOf[i] >= 0 ? (t.fallK[slotOf[i]] > 0.5 ? KIND_FLAT : castle.slots[slotOf[i]].kind) : 0;
      more[4 * n + 2] = isForm ? rest.depth + FORM_SHADOW_GAP * h : 0;
      // Envoyée, la carte quitte le plan de son ombre (posée devant le papier) : ombre effacée en route
      more[4 * n + 3] = isForm ? FORM_SHADOW * (1 - smoothstep(0, 0.3, uSend)) : 1;
      if (seed.letter >= 0) {
        materials.letterInv[seed.letter].compose(pose.pos, pose.quat, s.one).invert();
      }
    }
    inst.pos.needsUpdate = true;
    inst.quat.needsUpdate = true;
    inst.bend.needsUpdate = true;
    inst.data.needsUpdate = true;
    inst.more.needsUpdate = true;

    const u = materials.card.uniforms;
    (u.uSize.value as THREE.Vector3).set(w, rig.height, CARD_THICKNESS * w);
    u.uPxScale.value = pxScale * dpr;
    u.uGloss.value = c.gloss;
    u.uLinen.value = c.linen;
    u.uOcclude.value = c.occlude;
    // Fenêtre (source proche, repère de la vue) : dans la direction KEY du studio, à 2,2 × la distance du mot
    (u.uKeyPos.value as THREE.Vector4).set(KEY_DIR.x * 2.2 * rig.plane, KEY_DIR.y * 2.2 * rig.plane, KEY_DIR.z * 2.2 * rig.plane - rig.plane, 2.2 * rig.plane);
    const letterOn = u.uLetterOn.value as number[];
    for (let L = 0; L < LETTERS; L++) letterOn[L] = s.card[L] >= 0 ? 1 - weight[s.card[L]] : 1;
    (u.uCastleUp.value as THREE.Vector3).copy(castleUp);
    (u.uInk.value as THREE.Color).set(balloonView.ink);
    (u.uShadowL.value as THREE.Vector3).copy(SHADOW_LIGHT).applyQuaternion(rig.cameraQuat);
    const su = materials.shadow.uniforms;
    (su.uPaperPlane.value as THREE.Vector4).set(rig.forward.x, rig.forward.y, rig.forward.z, rig.plane + c.paperGap * w);
    su.uShadow.value = c.shadow;
    (su.uShadowTint.value as THREE.Color).set(c.shadowTint).convertLinearToSRGB();

    // Sol du château : quad sous sa base et son ombre portée (repère du château)
    const fl = materials.floor.uniforms;
    const light = fl.uLight.value as THREE.Vector3;
    const offX = (-light.x / light.y) * castle.height;
    const offZ = (-light.z / light.y) * castle.height;
    const margin = 0.3 * h;
    // Effondrement : l'ombre passe de la pyramide au tas (plus bas, plus large, plus profond)
    const heapShare = falling && S > 0 ? fallen / S : 0;
    const halfX = THREE.MathUtils.lerp(castle.halfWidth, 0.8 * castle.heapHalfX, heapShare);
    const halfZ = THREE.MathUtils.lerp(w / 2, 0.8 * castle.heapHalfZ, heapShare);
    const reachX = Math.max(castle.halfWidth, falling ? castle.heapHalfX : 0);
    const reachZ = Math.max(w / 2, falling ? castle.heapHalfZ : 0);
    (fl.uRect.value as THREE.Vector4).set(
      -reachX - margin + Math.min(0, offX),
      reachX + margin + Math.max(0, offX),
      -reachZ - margin + Math.min(0, offZ),
      reachZ + margin + Math.max(0, offZ),
    );
    (fl.uCastle.value as THREE.Matrix4).compose(castle.origin, castle.quat, s.one);
    fl.uHeight.value = THREE.MathUtils.lerp(castle.height, 0.2 * h, heapShare);
    fl.uHalfX.value = halfX;
    fl.uHalfZ.value = halfZ;
    fl.uCardH.value = h;
    const tents = fl.uTents.value as THREE.Vector3[];
    for (let i = 0; i < CASTLE_TENTS; i++) {
      const has = 2 * i + 1 < castle.feet.length && 2 * i + 1 < S;
      const on = has ? Math.min(smoothstep(0.85, 1, timers[castleOrder[2 * i]] / flight), smoothstep(0.85, 1, timers[castleOrder[2 * i + 1]] / flight)) * (1 - Math.max(t.fallK[2 * i], t.fallK[2 * i + 1])) : 0;
      tents[i].set(has ? castle.feet[2 * i] : 0, has ? castle.feet[2 * i + 1] : 0, on);
    }
    // Le tas, bas et ajouré, ombre moins le sol que la pyramide
    fl.uBuilt.value = (builtSum / S) * (1 - 0.5 * heapShare);
    fl.uFloor.value = cs.floor;
    (fl.uTint.value as THREE.Color).set(c.shadowTint).convertLinearToSRGB().multiplyScalar(0.62);
    ground.visible = builtSum > 0.02;
  }, -0.9);

  return (
    <>
      <mesh ref={floorRef} geometry={floorGeometry} material={materials.floor} renderOrder={6.94} frustumCulled={false} visible={false} />
      <mesh ref={shadows} geometry={parts.shadowGeometry} material={materials.shadow} renderOrder={6.95} frustumCulled={false} visible={false} />
      <mesh ref={cards} geometry={parts.geometry} material={materials.card} renderOrder={7.1} frustumCulled={false} visible={false} />
    </>
  );
}

/** Carte du mot sous le point (px), celle du dessus d'abord (fin de `stack`) ; posées seulement. */
function hitCard(quads: number[][], landed: Float32Array, stack: number[], x: number, y: number) {
  for (let n = stack.length - 1; n >= 0; n--) {
    const L = stack[n];
    if (landed[L] < 0.6) continue;
    const q = quads[L];
    let inside = true;
    let sign = 0;
    for (let k = 0; k < 4 && inside; k++) {
      const ax = q[2 * k];
      const ay = q[2 * k + 1];
      const bx = q[(2 * k + 2) % 8];
      const by = q[(2 * k + 3) % 8];
      const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (cross !== 0) {
        if (sign === 0) sign = Math.sign(cross);
        else if (Math.sign(cross) !== sign) inside = false;
      }
    }
    if (inside) return L;
  }
  return -1;
}

/** Point (px) dans le repère d'une carte à l'écran : -1 → 1 de gauche à droite, de bas en haut. */
function localPoint(q: number[], x: number, y: number, out: number[]) {
  // Coins : 0 bas gauche, 1 bas droite, 2 haut droite, 3 haut gauche
  const cx = (q[0] + q[2] + q[4] + q[6]) / 4;
  const cy = (q[1] + q[3] + q[5] + q[7]) / 4;
  const ux = (q[2] + q[4] - q[0] - q[6]) / 2;
  const uy = (q[3] + q[5] - q[1] - q[7]) / 2;
  const vx = (q[4] + q[6] - q[0] - q[2]) / 2;
  const vy = (q[5] + q[7] - q[1] - q[3]) / 2;
  const dx = x - cx;
  const dy = y - cy;
  out[0] = Math.max(-1, Math.min(1, (2 * (dx * ux + dy * uy)) / Math.max(ux * ux + uy * uy, 1)));
  out[1] = Math.max(-1, Math.min(1, (2 * (dx * vx + dy * vy)) / Math.max(vx * vx + vy * vy, 1)));
}

/** Point (px de la carte : part de la largeur / hauteur) d'une carte posée, flexion comprise. */
function cardPoint(pose: CardPose, ux: number, uy: number, w: number, h: number, out: THREE.Vector3) {
  const x = ux * w;
  const y = uy * h;
  return out.set(x, y, 0.5 * pose.bendX * x * x + 0.5 * pose.bendY * y * y).applyQuaternion(pose.quat).add(pose.pos);
}

/**
 * Écart (le long du regard) qui manque à la carte `a` pour passer devant `b` partout où elles se recouvrent :
 * points du contour de l'une menés le long du regard jusqu'au plan de l'autre (flexion comprise), gardés
 * s'ils tombent dans son rectangle.
 */
function clearance(a: CardPose, b: CardPose, F: THREE.Vector3, w: number, h: number, p: THREE.Vector3, l: THREE.Vector3, inv: THREE.Quaternion) {
  const gap = GAP * w;
  const m = 0.01 * w;
  let need = 0;
  for (let pass = 0; pass < 2; pass++) {
    const from = pass === 0 ? a : b;
    const onto = pass === 0 ? b : a;
    const n = l.set(0, 0, 1).applyQuaternion(onto.quat);
    const nf = n.dot(F);
    // Plan vu par la tranche : ses propres points suffisent (l'autre passe)
    if (Math.abs(nf) < 0.15) continue;
    const nx = n.x;
    const ny = n.y;
    const nz = n.z;
    inv.copy(onto.quat).invert();
    for (let k = 0; k < OUTLINE.length; k += 2) {
      cardPoint(from, OUTLINE[k], OUTLINE[k + 1], w, h, p);
      // Point du plan de `onto` sur la droite du regard passant par p : p + t F
      const t = (nx * (onto.pos.x - p.x) + ny * (onto.pos.y - p.y) + nz * (onto.pos.z - p.z)) / nf;
      l.copy(p).addScaledVector(F, t).sub(onto.pos).applyQuaternion(inv);
      if (Math.abs(l.x) > w / 2 + m || Math.abs(l.y) > h / 2 + m) continue;
      const surface = t + nf * (0.5 * onto.bendX * l.x * l.x + 0.5 * onto.bendY * l.y * l.y);
      // a devant : sa surface plus près de l'objectif que celle de b d'au moins l'écart
      need = Math.max(need, pass === 0 ? gap - surface : surface + gap);
    }
  }
  return need;
}

/**
 * Les cartes du mot ne se traversent pas : de la plus basse à la plus haute (`stack`), chacune est avancée
 * vers l'objectif juste assez pour passer devant celles d'en dessous (une carte soulevée soulève celles qui
 * reposent sur elle). Cartes en train d'atterrir : poussée progressive (`landed`).
 */
function separate(stack: number[], card: Int16Array, poses: CardPose[], landed: Float32Array, F: THREE.Vector3, w: number, h: number, p: THREE.Vector3, l: THREE.Vector3, inv: THREE.Quaternion) {
  for (let n = 1; n < stack.length; n++) {
    const A = stack[n];
    if (card[A] < 0) continue;
    const a = poses[card[A]];
    const wa = smoothstep(0.25, 0.7, landed[A]);
    if (wa <= 0) continue;
    for (let iter = 0; iter < 2; iter++) {
      let need = 0;
      for (let k = 0; k < n; k++) {
        const B = stack[k];
        if (card[B] < 0) continue;
        const wb = smoothstep(0.25, 0.7, landed[B]);
        if (wb <= 0) continue;
        need = Math.max(need, clearance(a, poses[card[B]], F, w, h, p, l, inv) * Math.min(wa, wb));
      }
      if (need <= 1e-6) break;
      a.pos.addScaledVector(F, -need);
    }
  }
}

/** Horloge des pages (ms), comparée à l'horodatage du DOM (hors de `useFrame` : règle de pureté). */
function nowMs() {
  return performance.now();
}

/** Carte du formulaire : vierge (case et lettre sans objet). */
const FORM_SEED = { cell: 0, letter: -1 };

/** Bézier cubique (out peut être l'un des points). */
function bezier(out: THREE.Vector3, p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, t: number) {
  const a = 1 - t;
  const x = a * a * a * p0.x + 3 * a * a * t * p1.x + 3 * a * t * t * p2.x + t * t * t * p3.x;
  const y = a * a * a * p0.y + 3 * a * a * t * p1.y + 3 * a * t * t * p2.y + t * t * t * p3.y;
  const z = a * a * a * p0.z + 3 * a * a * t * p1.z + 3 * a * t * t * p2.z + t * t * t * p3.z;
  return out.set(x, y, z);
}

/** Tourne une carte autour d'un axe local passant par le point local (0, py, 0) (pied, centre). */
function pivotPose(pose: CardPose, axis: THREE.Vector3, angle: number, py: number) {
  if (angle === 0) return;
  const pivot = tv.d.set(0, py, 0).applyQuaternion(pose.quat).add(pose.pos);
  pose.quat.multiply(tq.a.setFromAxisAngle(axis, angle));
  pose.pos.copy(pivot).sub(tv.cam.set(0, py, 0).applyQuaternion(pose.quat));
}

type Tower = {
  form: HTMLElement | null;
  root: HTMLElement | null;
  phrase: HTMLElement | null;
  phraseSize: { key: string; w: number; h: number };
  cache: Map<string, string>;
  quad: number[];
  fallPhase: number;
  fallT: number;
  fallHold: number;
  fallEnd: number;
  fallSeed: number;
  fallDelay: Float32Array;
  fallDur: Float32Array;
  fallBounce: Float32Array;
  fallSpin: Float32Array;
  fallK: Float32Array;
};

/** Écrit une propriété de style (ou une variable CSS) seulement si elle change. */
function put(t: Tower, el: HTMLElement | null, key: string, prop: string, value: string) {
  if (!el || t.cache.get(key + prop) === value) return;
  t.cache.set(key + prop, value);
  el.style.setProperty(prop, value);
}

function attr(t: Tower, el: HTMLElement | null, name: string, on: boolean) {
  const value = on ? '1' : '';
  if (!el || t.cache.get('@' + name) === value) return;
  t.cache.set('@' + name, value);
  if (on) el.setAttribute(name, '');
  else el.removeAttribute(name);
}

function hideForm(t: Tower) {
  castleRuntime.shown = 0;
  put(t, t.form, 'f', 'opacity', '0');
  put(t, t.form, 'f', 'visibility', 'hidden');
  put(t, t.form, 'f', 'pointer-events', 'none');
  attr(t, t.root, 'data-crowned', false);
  attr(t, t.root, 'data-bz-cover', false);
}

const num = (v: number) => (Number.isFinite(v) ? String(+v.toPrecision(7)) : '0');

/**
 * Formulaire HTML posé sur la carte : au repos, cadre en px entiers (`translate`) ; en vol, homographie du
 * carré de l'élément vers les quatre coins projetés de la carte (`matrix3d`), caché de dos. Opacité : la face
 * tournée vers l'objectif (2026-12-26, demandé : visible dès que la carte pivote, avant qu'elle soit posée ;
 * fondu seulement près de la tranche), puis effacé au début de l'envoi.
 */
function writeForm(t: Tower, pose: CardPose, rest: CastleRig['form'], uSend: number, atRest: boolean, crowned: boolean, shakePx: number, camera: THREE.Camera, w: number, h: number, W: number, H: number) {
  const root = t.root;
  put(t, root, 'r', '--bz-form-l', `${rest.left}px`);
  put(t, root, 'r', '--bz-form-t', `${rest.top}px`);
  put(t, root, 'r', '--bz-form-w', `${rest.width}px`);
  put(t, root, 'r', '--bz-form-h', `${rest.height}px`);
  put(t, root, 'r', '--bz-form-r', `${(CARD_CORNER * rest.width).toFixed(2)}px`);
  attr(t, root, 'data-crowned', crowned);
  if (!pose.shown) {
    hideForm(t);
    return;
  }
  // Face vers l'objectif : cosinus de l'angle entre sa normale et le regard (de la tranche à de face)
  const eye = camera.getWorldPosition(formFace.eye).sub(pose.pos).normalize();
  const faceOn = Math.abs(formFace.normal.set(0, 0, 1).applyQuaternion(pose.quat).dot(eye));
  let opacity = (atRest ? 1 : smoothstep(0.1, 0.4, faceOn)) * (1 - smoothstep(0, 0.12, uSend));
  let transform = `translate(${shakePx === 0 ? rest.left : (rest.left + shakePx).toFixed(2)}px, ${rest.top}px)`;
  if (!atRest && opacity > 0) {
    // Coins : haut gauche, haut droite, bas droite, bas gauche (face avant de la carte)
    const q = t.quad;
    const corners = [-0.5, 0.5, 0.5, 0.5, 0.5, -0.5, -0.5, -0.5];
    for (let k = 0; k < 4; k++) {
      const p = tv.d.set(corners[2 * k] * w, corners[2 * k + 1] * h, 0).applyQuaternion(pose.quat).add(pose.pos).project(camera);
      q[2 * k] = (p.x * 0.5 + 0.5) * W;
      q[2 * k + 1] = (0.5 - p.y * 0.5) * H;
    }
    // De dos (image miroir) : caché
    const facing = (q[2] - q[0]) * (q[7] - q[1]) - (q[3] - q[1]) * (q[6] - q[0]);
    if (facing <= 0) opacity = 0;
    else transform = homography(q, rest.width, rest.height);
  }
  castleRuntime.shown = atRest ? 1 : Math.min(opacity, 0.99);
  put(t, t.form, 'f', 'transform', transform);
  put(t, t.form, 'f', 'opacity', opacity >= 0.999 ? '1' : opacity.toFixed(3));
  put(t, t.form, 'f', 'visibility', opacity <= 0.001 ? 'hidden' : 'visible');
  put(t, t.form, 'f', 'pointer-events', atRest ? 'auto' : 'none');
}

/** Homographie (CSS `matrix3d`, origine 0 0) du rectangle w × h vers le quadrilatère q (px). */
function homography(q: number[], w: number, h: number) {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = Math.abs(den) < 1e-9 ? 0 : (dx3 * dy2 - dx2 * dy3) / den;
  const k = Math.abs(den) < 1e-9 ? 0 : (dx1 * dy3 - dx3 * dy1) / den;
  const a = x1 - x0 + g * x1;
  const b = x3 - x0 + k * x3;
  const d = y1 - y0 + g * y1;
  const e = y3 - y0 + k * y3;
  return `matrix3d(${num(a / w)}, ${num(d / w)}, 0, ${num(g / w)}, ${num(b / h)}, ${num(e / h)}, 0, ${num(k / h)}, 0, 0, 1, 0, ${num(x0)}, ${num(y0)}, 0, 1)`;
}

/**
 * Château à l'écran : centre et sommet (px), pour la phrase « Construisons ensemble » ; sous elle, les amas
 * de la trame s'effacent (cadre de la phrase : même règle que son `translate` dans bizarre.css). Carte du
 * formulaire devant (`front`) et sur la phrase (téléphone court) : phrase cachée (`data-bz-cover`), sinon elle
 * transparaît au travers du formulaire, qui n'a pas de fond.
 */
function writeCastle(t: Tower, castle: CastleRig, camera: THREE.Camera, W: number, H: number, w: number, shown: number, front: boolean) {
  const cx = (castle.toWorld(tv.d, 0, castle.height / 2, 0).project(camera).x * 0.5 + 0.5) * W;
  let top = Infinity;
  for (const z of [-w / 2, w / 2]) {
    const p = castle.toWorld(tv.d, 0, castle.height, z).project(camera);
    top = Math.min(top, (0.5 - p.y * 0.5) * H);
  }
  // Place de la couronne gardée (la phrase ne bouge pas quand la carte envoyée s'y pose)
  const ch = castle.crownHeight;
  for (const sx of [-w / 2, w / 2]) {
    const p = tv.d.set(sx, ch / 2, 0).applyQuaternion(castle.crown.quat).add(castle.crown.pos).project(camera);
    top = Math.min(top, (0.5 - p.y * 0.5) * H);
  }
  const x = Math.round(cx);
  const y = Math.round(top);
  put(t, t.root, 'r', '--bz-castle-x', `${x}px`);
  put(t, t.root, 'r', '--bz-castle-top', `${y}px`);
  const size = t.phraseSize;
  const key = `${W}x${H}`;
  if (t.phrase && shown > 0 && size.key !== key) {
    size.key = key;
    size.w = t.phrase.offsetWidth;
    size.h = t.phrase.offsetHeight;
  }
  const gap = Math.max(20, 40 * Math.min(W / 1670, H / 942));
  const f = castle.form;
  attr(t, t.root, 'data-bz-cover', front && size.h > 0 && f.top < y - gap - 2 && f.top + f.height > y - gap - size.h);
  const pad = 0.25 * size.h;
  (backgroundUniforms.uHushBox.value as THREE.Vector4).set(x - size.w / 2 - pad, y - gap - size.h - pad, x + size.w / 2 + pad, y - gap + pad);
  backgroundUniforms.uHushK.value = size.w > 0 ? shown : 0;
}

/**
 * Départ de l'effondrement : la carte touchée (la plus proche du clic à l'écran) glisse la première, les autres
 * suivent selon leur écart à elle (les plus hautes un peu plus tôt : elles perdent leur appui), tombent du
 * temps de leur hauteur ; une sur trois rebondit. Couronne (dernière place) : avec le sommet, si elle y est.
 */
function startCollapse(t: Tower, castle: CastleRig, S: number, h: number, cs: BizarreTuning['castle'], camera: THREE.Camera, x: number, y: number, W: number, H: number, crowned: boolean) {
  let j0 = 0;
  let best = Infinity;
  for (let j = 0; j < S; j++) {
    const p = tv.d.copy(castle.slots[j].pos).project(camera);
    const d = Math.hypot((p.x * 0.5 + 0.5) * W - x, (0.5 - p.y * 0.5) * H - y);
    if (d < best) {
      best = d;
      j0 = j;
    }
  }
  t.fallSeed += 1;
  const from = castle.slots[j0];
  const up = tv.cam.set(0, 1, 0).applyQuaternion(castle.quat);
  let end = 0;
  for (let j = 0; j <= S; j++) {
    const crown = j === S;
    if (crown && !crowned) {
      t.fallDur[j] = 0;
      continue;
    }
    const pos = crown ? castle.crown.pos : castle.slots[j].pos;
    const level = crown ? castle.levels : castle.slots[j].level;
    const r1 = hash(j * 12.9898 + t.fallSeed * 78.233);
    const r2 = hash(j * 39.346 + t.fallSeed * 11.135);
    const r3 = hash(j * 73.156 + t.fallSeed * 52.235);
    const apart = tv.c.copy(pos).sub(from.pos).length() / h;
    t.fallDelay[j] = j === j0 ? 0 : Math.max(0.04, cs.fallStep * (0.6 + apart) + 0.06 * r1 - 0.03 * (level - from.level));
    const height = Math.max(0, tv.c.copy(pos).sub(castle.origin).dot(up)) / h;
    t.fallDur[j] = Math.max(0.15, cs.fallTime + cs.fallHeight * Math.sqrt(height));
    t.fallBounce[j] = r2 < 0.38 ? (0.05 + 0.09 * r3) * h : 0;
    t.fallSpin[j] = (r3 - 0.5) * 1.4;
    end = Math.max(end, t.fallDelay[j] + t.fallDur[j] + (t.fallBounce[j] > 0 ? FALL_BOUNCE : 0));
  }
  t.fallEnd = end;
  t.fallT = 0;
  t.fallPhase = 1;
}

/**
 * Pose d'une carte qui tombe de `from` (sa place) au tas `to` au temps `t.fallT` (réversible : le
 * rembobinage rejoue la même chute) : horizontalement d'abord vite, verticalement en accélérant (pesanteur),
 * culbute qui se défait, carton qui fléchit dans l'air, rebond éventuel ; rend la part tombée (0 → 1).
 */
function fallPose(pose: CardPose, from: { pos: THREE.Vector3; quat: THREE.Quaternion }, to: { pos: THREE.Vector3; quat: THREE.Quaternion }, t: Tower, j: number, up: THREE.Vector3, w: number) {
  const dur = t.fallDur[j];
  if (dur <= 0) return 0;
  const f = Math.min(1, Math.max(0, (t.fallT - t.fallDelay[j]) / dur));
  if (f <= 0) return 0;
  const b = t.fallBounce[j] > 0 ? Math.min(1, Math.max(0, (t.fallT - t.fallDelay[j] - dur) / FALL_BOUNCE)) : 0;
  const d = tv.b.copy(to.pos).sub(from.pos);
  const dv = d.dot(up);
  d.addScaledVector(up, -dv);
  const fh = 1 - (1 - f) * (1 - f);
  pose.pos
    .copy(from.pos)
    .addScaledVector(d, fh)
    .addScaledVector(up, dv * f * f + t.fallBounce[j] * 4 * b * (1 - b));
  const e = f * f * (3 - 2 * f);
  pose.quat.copy(from.quat).slerp(to.quat, e);
  pose.quat.multiply(tq.b.setFromAxisAngle(AXIS_X, t.fallSpin[j] * Math.sin(Math.PI * f) + 0.12 * Math.sign(t.fallSpin[j]) * Math.sin(Math.PI * b)));
  pose.bendX = (0.06 / w) * Math.sin(Math.PI * f);
  pose.bendY = pose.bendX * 0.25;
  return f;
}

function hash(x: number) {
  const s = Math.sin(x) * 43758.5453;
  return s - Math.floor(s);
}

/** Pointeur sur le château (pyramide à l'écran : base projetée, sommet). */
function overCastle(castle: CastleRig, x: number, y: number, camera: THREE.Camera, W: number, H: number) {
  const apex = castle.toWorld(tv.d, 0, castle.height, 0).project(camera);
  const ay = (0.5 - apex.y * 0.5) * H;
  const ax = (apex.x * 0.5 + 0.5) * W;
  const left = castle.toWorld(tv.d, -castle.halfWidth, 0, 0).project(camera);
  const right = castle.toWorld(tv.c, castle.halfWidth, 0, 0).project(camera);
  const lx = (left.x * 0.5 + 0.5) * W;
  const rx = (right.x * 0.5 + 0.5) * W;
  const by = Math.max((0.5 - left.y * 0.5) * H, (0.5 - right.y * 0.5) * H);
  if (y < ay || y > by + 6) return false;
  const k = (y - ay) / Math.max(by - ay, 1);
  return x >= ax + (lx - ax) * k - 10 && x <= ax + (rx - ax) * k + 10;
}
