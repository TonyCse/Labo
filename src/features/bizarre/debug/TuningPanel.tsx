'use client';

import { Leva, useControls } from 'leva';
import { BZ_QUALITY, BZ_TUNING, type BizarreTuning, type QualityTier } from '../config';
import { useBizarre } from '../store';
import { patchBizarreTuning } from '../tuning';

// Panneau Leva de /bizarre (chargé seulement avec ?debug) : chaque réglage écrit dans
// useBizarreTuning. Bornes déduites de la valeur par défaut, comme le panneau de l'accueil.

type Section = keyof BizarreTuning;
type DynamicSchema = Record<string, object>;

function numberControl(value: number) {
  const span = value === 0 ? 1 : Math.abs(value) * 3;
  const step = Math.abs(value) >= 10 ? 1 : Math.abs(value) >= 1 ? 0.05 : 0.001;
  return { value, min: value < 0 ? -span : 0, max: span, step };
}

/** Réglages de 0 à 1, quelle que soit leur valeur par défaut. */
const UNIT_KEYS = new Set([
  'portraitWidth',
  'pivotFrom',
  'pivotTo',
  'roseTo',
  'membraneFrom',
  'membraneTo',
  'handFrom',
  'closeFrom',
  'closeTo',
  'slow',
  'satin',
  'caustic',
  'glowSpot',
  'resistFrom',
  'releaseAt',
  'accent',
  'openTo',
  'scaleFrom',
  'centerFrom',
  'centerTo',
  'shade',
  'formulaTint',
  'wordsCenter',
  'filmic',
  'shadowAmount',
  'highlightAmount',
  'aberrationStart',
  'bloomRadius',
  'bloomSmoothing',
  'ink',
  'stir',
  'breakup',
  'shimmer',
  'frost',
  'tint',
  'edgeTint',
  'rim',
  'band',
  'halo',
  'shadow',
  'pin',
  'meander',
  'bounce',
  'wet',
  'caustic',
  'ripple',
  'streak',
  'shardShadow',
  'night',
  'inflateFrom',
  'frame',
  'hoverGlow',
  'bottomLight',
  'fog',
  'fogLow',
  'fogSide',
  'neckFog',
  'bandTint',
  'see',
  'edgeDark',
  'deep',
  'whiten',
  'side',
  'bandLine',
  'rampDark',
  'rampMid',
  'rampLight',
  'rampWhite',
  'ring',
  'arcs',
  'streaks',
  'edgeLine',
  'sideWhite',
  'cone',
  'outline',
  'rimLight',
  'inner',
  'foamInner',
  'film',
  'deform',
  'neckRefract',
  'glow',
  'reflect',
  'reduced',
  'sloshDamping',
  'hold',
  'heroStart',
  'maxWidth',
  'noInvert',
  'lightFollow',
  'rimOpposite',
  'labelStretch',
  'fresnel',
  'blur',
  'contactStretch',
  'contactSquash',
  'marble',
  'flaskStretch',
  'flaskSquash',
  'flaskPull',
  'flaskNeck',
  'flaskLip',
  'flaskLipDepth',
  'insideTint',
  'submerge',
  'insideShrink',
  'ink',
  'neckFit',
  'resistSink',
  'resistGive',
  'resistSquash',
]);

/** Bornes explicites (réglages signés ou dont la valeur par défaut ne dit pas l'étendue). */
const RANGES: Record<string, [number, number]> = {
  wordY: [-0.5, 0.5],
  plane: [0.3, 0.9],
  overlap: [0.6, 1],
  wordWidth: [0.5, 1],
  cardHeight: [0.2, 0.7],
  tilt: [0, 60],
  lean: [-20, 60],
  level: [-0.5, 0.5],
  glowX: [-0.6, 0.6],
  wall: [0.8, 1],
  airScale: [0.3, 4],
  airScaleY: [0.3, 4],
  airShiftX: [-1.5, 1.5],
  airShiftY: [-1.5, 1.5],
  airCurve: [-1, 1],
  edgeWarp: [-1, 1],
  hoverLeft: [-130, 0],
  hoverRight: [0, 130],
  hoverCurve: [0.5, 3],
  hoverOver: [0, 15],
  pivot: [-0.5, 1],
  sloshMax: [0, 45],
  debugView: [0, 4],
  superellipse: [2, 6],
  capsuleWidth: [1, 3],
  jellyMax: [0, 0.6],
  suck: [0, 0.6],
  dispersion: [0, 0.3],
  ior: [1, 2.4],
  press: [0.9, 1.4],
  mixIn: [0.02, 2],
  mixOut: [0.1, 8],
  mixSpread: [0, 8],
  mixBoost: [0, 8],
  marbleScale: [0.1, 2],
  flaskFuse: [0, 140],
  insideShine: [0, 2],
  enterTime: [0.04, 1],
  fallGravity: [200, 6000],
  meltTime: [0.2, 4],
  meltGrow: [0, 1],
  neckSpeed: [0, 1500],
  regrow: [0.05, 1.5],
  resistShake: [0, 6],
  popDepth: [0.05, 1.5],
  popSpeed: [0, 3000],
  popKick: [0, 30],
};

function buildSchema<S extends Section>(section: S): DynamicSchema {
  const defaults = BZ_TUNING[section] as Record<string, unknown>;
  const schema: DynamicSchema = {};
  for (const [key, value] of Object.entries(defaults)) {
    const onChange = (v: unknown) => patchBizarreTuning(section, { [key]: v } as Partial<BizarreTuning[S]>);
    if (typeof value === 'number' && key in RANGES) {
      schema[key] = { value, min: RANGES[key][0], max: RANGES[key][1], step: 0.005, onChange };
    } else if (typeof value === 'number' && UNIT_KEYS.has(key)) {
      schema[key] = { value, min: 0, max: 1, step: 0.005, onChange };
    } else if (typeof value === 'number') {
      schema[key] = { ...numberControl(value), onChange };
    } else if (typeof value === 'boolean' || typeof value === 'string') {
      schema[key] = { value, onChange };
    }
  }
  return schema;
}

function SectionControls({ section }: { section: Section }) {
  // Schéma dynamique : le typage fin de Leva ne s'applique pas ici
  useControls(section, () => buildSchema(section) as never, { collapsed: true });
  return null;
}

function SceneControls() {
  useControls('scène', () => ({
    quality: {
      value: useBizarre.getState().quality,
      options: Object.keys(BZ_QUALITY) as QualityTier[],
      onChange: (quality: QualityTier) => useBizarre.setState({ quality }),
    },
  }));
  return null;
}

export default function TuningPanel() {
  const sections = Object.keys(BZ_TUNING) as Section[];
  return (
    <>
      <Leva collapsed titleBar={{ title: 'Bizarre — réglages' }} />
      <SceneControls />
      {sections.map((section) => (
        <SectionControls key={section} section={section} />
      ))}
    </>
  );
}
