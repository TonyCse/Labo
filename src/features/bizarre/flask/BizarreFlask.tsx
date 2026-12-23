'use client';

import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFlaskMesh } from '@/components/flask/FlaskModel';
import { backgroundUniforms } from '../canvas/backgroundGlsl';
import { srgb } from '../canvas/srgb';
import { screenToWorld } from '../canvas/viewMap';
import { wordRuntime } from '../canvas/wordRuntime';
import { colorRuntime } from '../colors';
import { LIQUID_BY_COLOR } from '../config';
import { heroLayout } from '../layout';
import { isPartVisible } from '../params';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';
import { flaskRuntime } from './flaskRuntime';
import { buildFlaskGeometry, MODEL, neckY } from './geometry';
import { FLASK_BODY_FS, FLASK_SHELL_FS, FLASK_VS } from './shaders';

// Fiole de /bizarre : le modèle de l'accueil posé sur la composition (ballon centré sur le « AR »),
// col incliné vers la droite et vers l'objectif. Corps (vu au travers) puis surface (reflets) ; les
// bulles se dessinent entre les deux (FlaskBubbles), la lueur au sol avant (FlaskGround).

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const X_AXIS = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const qTilt = new THREE.Quaternion();
const qLean = new THREE.Quaternion();
const inverse = new THREE.Matrix4();
const rotation = new THREE.Quaternion();
const axis = new THREE.Vector3();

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

  const { body, shell } = useMemo(() => {
    const body = new THREE.ShaderMaterial({
      vertexShader: FLASK_VS,
      fragmentShader: FLASK_BODY_FS,
      uniforms: {
        ...backgroundUniforms,
        uProj: { value: new THREE.Matrix4() },
        uWord: { value: null as THREE.Texture | null },
        uWordRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uWordOn: { value: 0 },
        uCamLocal: { value: new THREE.Vector3() },
        uUpLocal: { value: new THREE.Vector3(0, 1, 0) },
        uLevel: { value: 0 },
        uInnerR: { value: MODEL.innerRadius },
        uOuterR: { value: MODEL.outerRadius },
        uNeckR: { value: MODEL.neckInner },
        uNeckY: { value: new THREE.Vector2(0.45, MODEL.top) },
        uNeckBase: { value: MODEL.neckFlare },
        uLipY: { value: MODEL.top },
        uNeckPerp: { value: new THREE.Vector2(1, 0) },
        uBallPx: { value: new THREE.Vector2() },
        uBallRpx: { value: 1 },
        uAirScale: { value: new THREE.Vector2(1, 1) },
        uAirShift: { value: new THREE.Vector2() },
        uAirCurve: { value: 0 },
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
        uStrip: { value: 0 },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: true,
      depthFunc: THREE.LessEqualDepth,
    });
    return { body, shell };
  }, []);
  useEffect(
    () => () => {
      body.dispose();
      shell.dispose();
    },
    [body, shell],
  );

  const group = useRef<THREE.Group>(null);

  useFrame(({ size }, delta) => {
    const g = group.current;
    if (!g) return;
    const { flask, flaskGlass: glass, liquid } = useBizarreTuning.getState();
    const state = useBizarre.getState();
    const width = size.width;
    const height = size.height;

    // Pose : centre et rayon du ballon de la mise en page (silhouette perspective comprise)
    const layout = heroLayout(width, height);
    const radiusPx = layout.flask.radius * flask.size;
    const at = screenToWorld(layout.flask.x, layout.flask.y, width, height, 0);
    const distance = camera.position.z;
    const m = (radiusPx * at.k) / distance;
    const radiusWorld = (m * distance) / Math.sqrt(1 + m * m);
    const scale = radiusWorld / MODEL.outerRadius;
    g.position.set(at.x, at.y, 0);
    qTilt.setFromAxisAngle(Z_AXIS, THREE.MathUtils.degToRad(-flask.tilt));
    qLean.setFromAxisAngle(X_AXIS, THREE.MathUtils.degToRad(flask.lean));
    g.quaternion.copy(qTilt).multiply(qLean);
    g.scale.setScalar(scale);
    g.updateMatrixWorld();
    camera.updateMatrixWorld();
    flaskRuntime.x = layout.flask.x;
    flaskRuntime.y = layout.flask.y;
    flaskRuntime.radius = radiusPx;
    flaskRuntime.worldX = at.x;
    flaskRuntime.worldY = at.y;
    flaskRuntime.scale = scale;
    flaskRuntime.visible = visible;

    // Repère local de la fiole : caméra, verticale du monde
    inverse.copy(g.matrixWorld).invert();
    const u = body.uniforms;
    (u.uCamLocal.value as THREE.Vector3).copy(camera.position).applyMatrix4(inverse);
    (u.uUpLocal.value as THREE.Vector3).copy(UP).applyQuaternion(rotation.copy(g.quaternion).invert());
    (u.uBallPx.value as THREE.Vector2).set(layout.flask.x, layout.flask.y);
    u.uBallRpx.value = radiusPx;
    (u.uProj.value as THREE.Matrix4).copy(camera.projectionMatrix);

    // Mot vu au travers
    u.uWord.value = wordRuntime.texture;
    u.uWordOn.value = wordRuntime.visible && wordRuntime.texture ? 1 : 0;
    const rect = wordRuntime.rect;
    (u.uWordRect.value as THREE.Vector4).set(rect.left, rect.top, rect.width, rect.height);

    // Cavité, niveau ; direction écran perpendiculaire au col (vers la droite)
    const neck = { length: flask.neckLength, width: flask.neckWidth };
    u.uInnerR.value = MODEL.outerRadius * glass.wall;
    u.uNeckR.value = MODEL.neckInner * flask.neckWidth;
    (u.uNeckY.value as THREE.Vector2).set(0.45, neckY(MODEL.top, neck));
    u.uLipY.value = neckY(flask.lipY, neck) - flask.lipTube * 1.5;
    u.uLevel.value = flask.level;
    axis.copy(UP).applyQuaternion(g.quaternion);
    (u.uNeckPerp.value as THREE.Vector2).set(axis.y, -axis.x).normalize();

    // Verre, buée, liquide
    (u.uAirScale.value as THREE.Vector2).set(glass.airScale, glass.airScaleY);
    (u.uAirShift.value as THREE.Vector2).set(glass.airShiftX, glass.airShiftY);
    u.uAirCurve.value = glass.airCurve;
    // Qualité basse : dispersion coupée (une lecture du fond au lieu de trois)
    u.uDispersion.value = state.quality === 'low' ? 0 : glass.dispersion;
    srgb(glass.fogColor, u.uFogColor.value as THREE.Vector3);
    u.uFog.value = glass.fog;
    u.uFogLow.value = glass.fogLow;
    u.uFogSide.value = glass.fogSide;
    u.uFogBlur.value = glass.fogBlur;
    srgb(glass.ringColor, u.uRingColor.value as THREE.Vector3);
    u.uRing.value = glass.ring;
    u.uArcs.value = glass.arcs;
    srgb(glass.neckGray, u.uNeckGray.value as THREE.Vector3);
    u.uNeckFog.value = glass.neckFog;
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
    const goal = LIQUID_BY_COLOR[colorRuntime.key];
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
    u.uSee.value = liquid.see;

    const s = shell.uniforms;
    s.uReflect.value = glass.reflect;
    s.uF0.value = glass.f0;
    s.uWindow.value = glass.window;
    s.uStrip.value = glass.strip;
  }, -1.5);

  return (
    <group ref={group} visible={visible}>
      <mesh geometry={geometry} material={body} renderOrder={1} frustumCulled={false} />
      <mesh geometry={geometry} material={shell} renderOrder={3} frustumCulled={false} />
    </group>
  );
}
