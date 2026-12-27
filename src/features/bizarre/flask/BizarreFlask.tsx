'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFlaskMesh } from '@/components/flask/FlaskModel';
import { burstRuntime } from '../burst';
import { backgroundUniforms } from '../canvas/backgroundGlsl';
import { compileAfterArrival } from '../canvas/SceneReady';
import { srgb } from '../canvas/srgb';
import { screenToWorld } from '../canvas/viewMap';
import { wordRuntime } from '../canvas/wordRuntime';
import { colorRuntime } from '../colors';
import { FLASK_BALL, WORD } from '../config';
import { heroLayout } from '../layout';
import { isPartVisible } from '../params';
import { INSIDE_MAX, writeInsideDrops } from '../pillGlass';
import { pillRuntime } from '../pills';
import { composeHeight, scrollRuntime } from '../scroll';
import { useBizarre } from '../store';
import { themeRuntime } from '../theme';
import { useBizarreTuning } from '../tuning';
import { flaskRuntime } from './flaskRuntime';
import { buildFlaskGeometry, MODEL, neckY } from './geometry';
import { FALLS, flaskMotion, stepArrival, stepFalls, stepFlaskPose, stepSlosh, type MotionMode } from './motion';
import { attachFlaskPointer, flaskPointer, updateFlaskContact } from './pointer';
import { pressFlask } from './press';
import { FLASK_BODY_FS, FLASK_SHELL_FS, FLASK_VS } from './shaders';

// Fiole de /bizarre : le modèle de l'accueil posé sur la composition (ballon centré sur le « AR »),
// col incliné vers la droite et vers l'objectif. Corps (vu au travers) puis surface (reflets) ; les
// bulles se dessinent entre les deux (FlaskBubbles), la lueur au sol avant (FlaskGround).
// Animation (`motion.ts`) : flottaison, inclinaison au contact du pointeur, ballottement de la surface
// (borné sous la lèvre), secousse et coloris suivant au clic. Fin de la page (`burst.ts`) : elle tremble,
// gonfle et se fêle en montant en pression, puis disparaît à l'éclatement (éclats et liquide :
// canvas/BurstScene).

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const qTilt = new THREE.Quaternion();
const qLean = new THREE.Quaternion();
const inverse = new THREE.Matrix4();
const rotation = new THREE.Quaternion();
const axis = new THREE.Vector3();
const down = new THREE.Vector3();
const lipPoint = new THREE.Vector3();
const nightTone = new THREE.Vector3();
const surfaceUp = new THREE.Vector3();
const surfacePoint = new THREE.Vector3();
const fallFrom = { x: 0, y: 0, z: 0, r: 0 };
/** Sol de la fiole (où les gouttes de la lèvre s'écrasent) : rayons du ballon sous son centre de repos. */
const FLOOR_RADII = 1.04;
const vec4s = () => Array.from({ length: INSIDE_MAX }, () => new THREE.Vector4());

/** Maquette : hauteur des capitales du mot et haut des capitales sous le centre du ballon, en rayons. */
const REF_CAP = (WORD.box.baseline - WORD.box.capTop) / FLASK_BALL.radius;
const REF_CAP_TOP = (WORD.box.capTop - FLASK_BALL.y) / FLASK_BALL.radius;

export function BizarreFlask() {
  const source = useFlaskMesh();
  const camera = useThree((s) => s.camera);
  const visible = useBizarre((s) => isPartVisible(s.focus, 'fiole'));
  const shape = useBizarreTuning((s) => s.flask);
  const { neckLength, neckWidth, lipRadius, lipTube, lipY } = shape;

  const geometry = useMemo(
    () =>
      buildFlaskGeometry(
        source.geometry,
        source.position.y,
        { length: neckLength, width: neckWidth },
        { radius: lipRadius, tube: lipTube, y: lipY },
      ),
    [source, neckLength, neckWidth, lipRadius, lipTube, lipY],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);

  const { body, shell, arrival } = useMemo(() => {
    const body = new THREE.ShaderMaterial({
      vertexShader: FLASK_VS,
      fragmentShader: FLASK_BODY_FS,
      uniforms: {
        ...backgroundUniforms,
        uProj: { value: new THREE.Matrix4() },
        uWord: { value: null as THREE.Texture | null },
        uWordRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uWordUv: { value: new THREE.Vector4(0, 0, 1, 1) },
        uWordOn: { value: 0 },
        uWordRect2: { value: new THREE.Vector4(0, 0, 1, 1) },
        uWordUv2: { value: new THREE.Vector4(0, 0, 1, 1) },
        uWordOn2: { value: 0 },
        uCamLocal: { value: new THREE.Vector3() },
        uUpLocal: { value: new THREE.Vector3(0, 1, 0) },
        uLevel: { value: 0 },
        uInnerR: { value: MODEL.innerRadius },
        uOuterR: { value: MODEL.outerRadius },
        uNeckR: { value: MODEL.neckInner },
        uNeckY: { value: new THREE.Vector2(0.45, MODEL.top) },
        uNeckBase: { value: MODEL.neckFlare },
        uLipY: { value: MODEL.top },
        uNeckRise: { value: 0 },
        uNeckPerp: { value: new THREE.Vector2(1, 0) },
        uBallPx: { value: new THREE.Vector2() },
        uBallRpx: { value: 1 },
        uAirScale: { value: new THREE.Vector2(1, 1) },
        uAirShift: { value: new THREE.Vector2() },
        uAirCurve: { value: 0 },
        uEdgeWarp: { value: 0 },
        uDispersion: { value: 0 },
        uFogColor: { value: new THREE.Vector3(1, 1, 1) },
        uFog: { value: 0 },
        uFogLow: { value: 0 },
        uFogSide: { value: 0 },
        uFogBlur: { value: 0 },
        uRingColor: { value: new THREE.Vector3() },
        uRing: { value: 0 },
        uArcs: { value: 0 },
        uNeckGray: { value: new THREE.Vector3() },
        uNeckFog: { value: 0 },
        uNeckRefract: { value: 0 },
        uStreaks: { value: 0 },
        uEdgeLine: { value: 0 },
        uBandTint: { value: 0 },
        uBandLine: { value: 0 },
        uAccent: { value: new THREE.Vector3() },
        uDark: { value: new THREE.Vector3() },
        uMid: { value: new THREE.Vector3() },
        uLight: { value: new THREE.Vector3() },
        uDeep: { value: 0.5 },
        uRamp: { value: new THREE.Vector4(0.15, 0.4, 0.7, 0.9) },
        uWhiten: { value: 0 },
        uSide: { value: 0 },
        uSideWhite: { value: 0 },
        uEdgeDark: { value: 0 },
        uSee: { value: 0 },
        uLens: { value: 0 },
        uLensBlur: { value: 0 },
        uDropCount: { value: 0 },
        uDropA: { value: vec4s() },
        uDropB: { value: vec4s() },
        uDropC: { value: vec4s() },
        uDropT: { value: vec4s() },
        uDropI: { value: vec4s() },
        uDropLens: { value: new THREE.Vector4(30, 44, 1.2, 1.5) },
        uDropShine: { value: new THREE.Vector4() },
        uDropLook: { value: new THREE.Vector4() },
        uDropMore: { value: new THREE.Vector4() },
        uDropTime: { value: 0 },
      },
      transparent: true,
      blending: THREE.NoBlending,
      depthWrite: true,
      depthTest: true,
    });
    const shell = new THREE.ShaderMaterial({
      vertexShader: FLASK_VS,
      fragmentShader: FLASK_SHELL_FS,
      uniforms: {
        uReflect: { value: 1 },
        uF0: { value: 0.04 },
        uWindow: { value: 0 },
        uWindow2: { value: 0 },
        uMullion: { value: 0 },
        uStrip: { value: 0 },
        uGlint: { value: 0 },
        uCrack: { value: 0 },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
    });
    // Arrivée : même shader sans les gouttes de la formule (compilé deux fois plus vite, mêmes uniforms) ;
    // le corps complet, compilé après l'arrivée, prend sa place
    const arrival = new THREE.ShaderMaterial({
      vertexShader: FLASK_VS,
      fragmentShader: FLASK_BODY_FS,
      uniforms: body.uniforms,
      defines: { BZ_ARRIVAL: '' },
      transparent: true,
      blending: THREE.NoBlending,
      depthWrite: true,
      depthTest: true,
    });
    return { body, shell, arrival };
  }, []);
  useEffect(
    () => () => {
      body.dispose();
      shell.dispose();
      arrival.dispose();
    },
    [body, shell, arrival],
  );
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (full) return;
    return compileAfterArrival(new THREE.Mesh(geometry, body), () => setFull(true));
  }, [full, geometry, body]);
  // Corps complet en place : la variante de l'arrivée n'a plus d'usage
  useEffect(() => {
    if (full) arrival.dispose();
  }, [full, arrival]);

  const group = useRef<THREE.Group>(null);

  useEffect(() => attachFlaskPointer(pressFlask), []);
  useEffect(() => {
    if (process.env.NODE_ENV !== 'production') Object.assign(window, { __bizarreFlask: { runtime: flaskRuntime, motion: flaskMotion, pointer: flaskPointer } });
  }, []);

  useFrame(({ size }, delta) => {
    const g = group.current;
    if (!g) return;
    const { flask, flaskGlass: glass, liquid, motion, manifesto, burst, droplets, dark: night } = useBizarreTuning.getState();
    const state = useBizarre.getState();
    const width = size.width;
    const height = size.height;
    // Composition en 100svh (le canvas, en 100lvh, peut être plus haut sur téléphone)
    const compose = composeHeight(height);
    const dt = Math.min(delta, 1 / 30);
    const mode: MotionMode = state.freeze ? 'frozen' : state.reducedMotion ? 'reduced' : 'full';
    const neck = { length: flask.neckLength, width: flask.neckWidth };
    const lipY = neckY(flask.lipY, neck);

    // Repos : centre et rayon du ballon de la mise en page (silhouette perspective comprise)
    const layout = heroLayout(width, compose);
    const radiusPx = layout.flask.radius * flask.size;
    const rest = screenToWorld(layout.flask.x, layout.flask.y, width, height, 0);
    const distance = camera.position.z;
    const m = (radiusPx * rest.k) / distance;
    const radiusWorld = (m * distance) / Math.sqrt(1 + m * m);
    const scale = radiusWorld / MODEL.outerRadius;
    qLean.setFromAxisAngle(X_AXIS, THREE.MathUtils.degToRad(flask.lean));
    // Lèvre au repos à l'écran : silhouette du contact (le pointeur ne suit pas la fiole qui penche)
    qTilt.setFromAxisAngle(Z_AXIS, THREE.MathUtils.degToRad(-flask.tilt));
    camera.updateMatrixWorld();
    lipPoint.set(0, lipY * scale, 0).applyQuaternion(rotation.copy(qTilt).multiply(qLean));
    const restPose = flaskRuntime.rest;
    restPose.x = rest.x;
    restPose.y = rest.y;
    restPose.scale = scale;
    restPose.qx = rotation.x;
    restPose.qy = rotation.y;
    restPose.qz = rotation.z;
    restPose.qw = rotation.w;
    lipPoint.set(rest.x + lipPoint.x, rest.y + lipPoint.y, lipPoint.z).project(camera);
    flaskRuntime.restX = layout.flask.x;
    flaskRuntime.restY = layout.flask.y;
    flaskRuntime.lipX = ((lipPoint.x + 1) / 2) * width;
    flaskRuntime.lipY = ((1 - lipPoint.y) / 2) * height;
    flaskRuntime.radius = radiusPx;
    // Avant l'arrivée de la scène (canvas caché) : ni contact, ni sol ; éclatée : plus de fiole (le sol
    // s'efface sous la flaque)
    const gone = burstRuntime.t > 0;
    flaskRuntime.present = visible && state.ready;
    flaskRuntime.visible = flaskRuntime.present && !gone;
    g.visible = visible && !gone;

    // Arrivée : prête, la fiole tombe d'au-dessus de l'écran (bas du ballon hors du cadre) jusqu'à sa place
    const above = (layout.flask.y + radiusPx * 1.25) / Math.max(radiusPx, 1);
    stepArrival(dt, mode, flaskRuntime.present, above, gone || !visible, motion);
    // Pose animée : flottaison, contact du pointeur, secousse, pression de la fin
    updateFlaskContact();
    stepFlaskPose(dt, mode, visible && flaskPointer.contact, flaskPointer.u, motion, scrollRuntime.lift, burstRuntime.pressure, burst, burstRuntime.strain);
    const ballX = layout.flask.x + flaskMotion.dx * radiusPx;
    const ballY = layout.flask.y - flaskMotion.dy * radiusPx;
    const at = screenToWorld(ballX, ballY, width, height, 0);
    g.position.set(at.x, at.y, 0);
    qTilt.setFromAxisAngle(Z_AXIS, THREE.MathUtils.degToRad(-(flask.tilt + flaskMotion.angle)));
    g.quaternion.copy(qTilt).multiply(qLean);
    // Gonflement sous pression (les bulles suivent l'échelle)
    const swollen = scale * (1 + flaskMotion.swell);
    g.scale.setScalar(swollen);
    g.updateMatrixWorld();
    flaskRuntime.x = ballX;
    flaskRuntime.y = ballY;
    flaskRuntime.worldX = at.x;
    flaskRuntime.worldY = at.y;
    flaskRuntime.scale = swollen;

    // Ballottement : la surface penche dans le plan de l'écran, sans jamais passer la lèvre. Point le
    // plus bas de l'ouverture (repère du liquide : axes du monde, unités du modèle, centre du ballon)
    axis.copy(UP).applyQuaternion(g.quaternion);
    down.set(0, -1, 0).addScaledVector(axis, axis.y);
    if (down.lengthSq() > 1e-6) down.normalize();
    const neckInner = MODEL.neckInner * flask.neckWidth;
    lipPoint.copy(axis).multiplyScalar(lipY).addScaledVector(down, neckInner);
    stepSlosh(dt, mode, lipPoint, flask.level, motion);
    const slope = flaskMotion.slosh.x;
    flaskRuntime.slope = Math.tan(slope);
    flaskRuntime.slide = motion.foamSlide * slope;
    // Goutte : accrochée sous le point le plus bas de la lèvre roulée (anneau du tore, puis son tube
    // vers le bas)
    const dropR = motion.drop * Math.min(1, flaskMotion.drop * 1.4);
    lipPoint.copy(axis).multiplyScalar(lipY).addScaledVector(down, flask.lipRadius * flask.neckWidth);
    flaskRuntime.drop.x = lipPoint.x;
    flaskRuntime.drop.y = lipPoint.y - flask.lipTube - dropR * 0.55;
    flaskRuntime.drop.z = lipPoint.z;
    flaskRuntime.drop.r = dropR;
    // Gouttes qui s'en détachent : elles tombent dans la scène (la fiole qui bouge ne les emporte pas)
    // jusqu'au sol de la fiole (ligne de base du mot, sous la pose de repos)
    const pendant = flaskRuntime.drop;
    fallFrom.x = at.x + pendant.x * swollen;
    fallFrom.y = at.y + pendant.y * swollen;
    fallFrom.z = pendant.z * swollen;
    fallFrom.r = pendant.r * swollen;
    stepFalls(dt, mode, fallFrom, rest.y - FLOOR_RADII * radiusWorld, motion.dropFall * radiusWorld, motion);
    for (let i = 0; i < FALLS; i++) {
      const d = flaskMotion.falls[i];
      const o = i * 4;
      const squashed = d.landed >= 0 ? 1 - d.landed / 0.16 : 1;
      flaskRuntime.falls[o] = (d.x - at.x) / swollen;
      flaskRuntime.falls[o + 1] = (d.y - at.y) / swollen;
      flaskRuntime.falls[o + 2] = d.z / swollen;
      flaskRuntime.falls[o + 3] = d.r > 0 && visible && !gone ? (d.r / swollen) * squashed : 0;
    }

    // Repère local de la fiole : caméra, normale de la surface du liquide
    inverse.copy(g.matrixWorld).invert();
    const u = body.uniforms;
    (u.uCamLocal.value as THREE.Vector3).copy(camera.position).applyMatrix4(inverse);
    surfaceUp.set(-Math.sin(slope), Math.cos(slope), 0);
    (u.uUpLocal.value as THREE.Vector3).copy(surfaceUp).applyQuaternion(rotation.copy(g.quaternion).invert());
    // Surface du liquide à l'écran (gouttes de la formule qui y tombent) : point du plan le plus proche du
    // centre, direction le long de la pente
    surfacePoint.set(at.x, at.y, 0).addScaledVector(surfaceUp, flask.level * Math.cos(slope) * swollen).project(camera);
    flaskRuntime.surface.x = ((surfacePoint.x + 1) / 2) * width;
    flaskRuntime.surface.y = ((1 - surfacePoint.y) / 2) * height;
    flaskRuntime.surface.dx = Math.cos(slope);
    flaskRuntime.surface.dy = -Math.sin(slope);
    flaskRuntime.wall = glass.wall;
    (u.uBallPx.value as THREE.Vector2).set(ballX, ballY);
    u.uBallRpx.value = radiusPx;
    (u.uProj.value as THREE.Matrix4).copy(camera.projectionMatrix);

    // Mots vus au travers (les deux à l'écran)
    u.uWord.value = wordRuntime.texture;
    const [slotA, slotB] = wordRuntime.slots;
    const hasAtlas = !!wordRuntime.texture;
    u.uWordOn.value = hasAtlas && slotA.on ? 1 : 0;
    u.uWordOn2.value = hasAtlas && slotA.on && slotB.on ? 1 : 0;
    (u.uWordRect.value as THREE.Vector4).set(slotA.rect.left, slotA.rect.top, slotA.rect.width, slotA.rect.height);
    (u.uWordUv.value as THREE.Vector4).set(slotA.uv.x, slotA.uv.y, slotA.uv.w, slotA.uv.h);
    (u.uWordRect2.value as THREE.Vector4).set(slotB.rect.left, slotB.rect.top, slotB.rect.width, slotB.rect.height);
    (u.uWordUv2.value as THREE.Vector4).set(slotB.uv.x, slotB.uv.y, slotB.uv.w, slotB.uv.h);

    // Cavité, niveau (plan de la surface passant au-dessus du centre) ; direction écran perpendiculaire
    // au col (vers la droite)
    u.uInnerR.value = MODEL.outerRadius * glass.wall;
    u.uNeckR.value = neckInner;
    (u.uNeckY.value as THREE.Vector2).set(0.45, neckY(MODEL.top, neck));
    u.uLipY.value = lipY - flask.lipTube * 1.5;
    u.uNeckRise.value = flaskMotion.creep * Math.cos(slope);
    u.uLevel.value = flask.level * Math.cos(slope);
    (u.uNeckPerp.value as THREE.Vector2).set(axis.y, -axis.x).normalize();

    // Verre, buée, liquide
    // Vue par la partie vide rapportée au mot : mêmes lettres, au même endroit du verre, quelle que soit
    // la taille du mot par rapport au ballon (portrait, écran très large) ; 1670 × 942 : réglages tels quels
    const wordRatio = layout.capHeight / layout.flask.radius / REF_CAP;
    const capTop = (layout.baseline - layout.capHeight - layout.flask.y) / radiusPx;
    const refCapTop = REF_CAP_TOP / flask.size;
    (u.uAirScale.value as THREE.Vector2).set(glass.airScale * wordRatio, glass.airScaleY * wordRatio);
    (u.uAirShift.value as THREE.Vector2).set(glass.airShiftX * wordRatio, capTop + wordRatio * (glass.airShiftY - refCapTop));
    u.uAirCurve.value = glass.airCurve;
    u.uEdgeWarp.value = glass.edgeWarp;
    // Qualité basse : dispersion coupée (une lecture du fond au lieu de trois)
    u.uDispersion.value = state.quality === 'low' ? 0 : glass.dispersion;
    // Mode sombre : buée, anneau et voile du col vers leurs teintes de nuit (le verre accroche la lumière sur
    // le noir : filets, arcs et reflets inchangés)
    const k = themeRuntime.dark;
    const fogK = THREE.MathUtils.lerp(1, night.fog, k);
    srgb(glass.fogColor, u.uFogColor.value as THREE.Vector3).lerp(srgb(night.fogColor, nightTone), k);
    u.uFog.value = glass.fog * fogK;
    u.uFogLow.value = glass.fogLow * fogK;
    u.uFogSide.value = glass.fogSide * fogK;
    u.uFogBlur.value = glass.fogBlur;
    srgb(glass.ringColor, u.uRingColor.value as THREE.Vector3).lerp(srgb(night.ringColor, nightTone), k);
    u.uRing.value = glass.ring;
    u.uArcs.value = glass.arcs;
    srgb(glass.neckGray, u.uNeckGray.value as THREE.Vector3).lerp(srgb(night.neckGray, nightTone), k);
    u.uNeckFog.value = glass.neckFog * THREE.MathUtils.lerp(1, night.neckFog, k);
    u.uNeckRefract.value = glass.neckRefract;
    u.uStreaks.value = glass.streaks;
    u.uEdgeLine.value = glass.edgeLine;
    u.uBandTint.value = glass.bandTint;
    u.uBandLine.value = glass.bandLine;
    srgb(colorRuntime.accent, u.uAccent.value as THREE.Vector3);
    srgb(colorRuntime.dark, u.uDark.value as THREE.Vector3);
    srgb(colorRuntime.mid, u.uMid.value as THREE.Vector3);
    srgb(colorRuntime.light, u.uLight.value as THREE.Vector3);
    // Réglages du coloris : pris tels quels à la première image, au gel et en mouvement réduit
    const tone = flaskRuntime.tone;
    const goal = colorRuntime.liquid;
    const rate = !flaskRuntime.toneReady || state.freeze || state.reducedMotion ? Infinity : 6;
    flaskRuntime.toneReady = true;
    for (const key of ['whiten', 'shift', 'foam'] as const) {
      tone[key] = rate === Infinity ? goal[key] : THREE.MathUtils.damp(tone[key], goal[key], rate, Math.min(delta, 0.1));
    }
    u.uDeep.value = liquid.deep;
    const shift = tone.shift;
    (u.uRamp.value as THREE.Vector4).set(
      liquid.rampDark - shift * 0.5,
      liquid.rampMid - shift,
      liquid.rampLight - shift,
      liquid.rampWhite - shift,
    );
    u.uWhiten.value = Math.min(liquid.whiten * tone.whiten, 1);
    u.uSide.value = liquid.side;
    u.uSideWhite.value = liquid.sideWhite;
    u.uEdgeDark.value = liquid.edgeDark;
    // Une fois l'accueil quitté, le ballon plein montre le fond renversé (lentille) ; coupé en qualité
    // basse (une lecture du fond floutée de plus sous le liquide)
    const lens = state.quality === 'low' ? 0 : scrollRuntime.away * manifesto.see;
    u.uSee.value = Math.max(liquid.see, lens);
    u.uLens.value = lens > 0 ? manifesto.lens : 0;
    u.uLensBlur.value = manifesto.lensBlur;

    // Gouttes de la formule dans la fiole (celle qu'on tient, celles qui s'y dissolvent), état de l'image
    const drops = writeInsideDrops();
    u.uDropCount.value = drops.count;
    for (let i = 0; i < drops.count; i++) {
      const drop = drops.drops[i];
      (u.uDropA.value as THREE.Vector4[])[i].set(drop.x, drop.y, drop.hx, drop.hy);
      (u.uDropB.value as THREE.Vector4[])[i].set(drop.corner, drop.power, drop.angle, drop.stretch);
      (u.uDropC.value as THREE.Vector4[])[i].set(drop.alpha, drop.melt, drop.seed, drop.lightX);
      (u.uDropT.value as THREE.Vector4[])[i].set(drop.tint[0], drop.tint[1], drop.tint[2], drop.lightY);
      (u.uDropI.value as THREE.Vector4[])[i].set(drop.ink[0], drop.ink[1], drop.ink[2], 0);
    }
    if (drops.count > 0) {
      const shine = Math.max(droplets.insideShine, 0);
      (u.uDropLens.value as THREE.Vector4).set(Math.max(droplets.bevel, 1), droplets.thickness, droplets.refraction, Math.max(droplets.ior, 1.01));
      (u.uDropShine.value as THREE.Vector4).set(droplets.specular * shine, droplets.rim * shine, droplets.rimOpposite * shine, droplets.reflect * shine);
      (u.uDropLook.value as THREE.Vector4).set(droplets.insideTint, droplets.submerge, droplets.rimWidth, Math.max(droplets.fuse, 1));
      (u.uDropMore.value as THREE.Vector4).set(droplets.fresnel, droplets.saturation, droplets.brightness, droplets.ink);
      u.uDropTime.value = pillRuntime.time;
    }

    const s = shell.uniforms;
    s.uReflect.value = glass.reflect;
    s.uF0.value = glass.f0;
    s.uWindow.value = glass.window;
    s.uWindow2.value = glass.window2;
    s.uMullion.value = glass.mullion;
    s.uStrip.value = glass.strip;
    s.uGlint.value = glass.glint;
    // Fêlures : elles gagnent le verre dans la dernière part de la montée en pression (sans se refermer
    // quand la page est repoussée)
    const crack = (burstRuntime.crack - burst.crackFrom) / Math.max(1 - burst.crackFrom, 0.01);
    s.uCrack.value = Math.min(1, Math.max(0, crack));
  }, -1.5);

  return (
    <group ref={group} visible={visible}>
      <mesh geometry={geometry} material={full ? body : arrival} renderOrder={1} frustumCulled={false} />
      <mesh geometry={geometry} material={shell} renderOrder={3} frustumCulled={false} />
    </group>
  );
}
