'use client';

import { Leva, useControls } from 'leva';
import { QUALITY_PRESETS, TUNING_DEFAULTS, type QualityTier, type Tuning } from '@/config/experience';
import { useLab } from '@/store/useLab';
import { patchTuning } from '@/store/useTuning';

type Section = keyof Tuning;
/** Schéma Leva construit dynamiquement depuis TUNING_DEFAULTS. */
type DynamicSchema = Record<string, object>;

/** Bornes des curseurs Leva, déduites de la valeur par défaut. */
function numberControl(value: number) {
  const span = value === 0 ? 1 : Math.abs(value) * 3;
  const step = Math.abs(value) >= 10 ? 1 : Math.abs(value) >= 1 ? 0.05 : 0.001;
  return { value, min: value < 0 ? -span : 0, max: span, step };
}

/** Réglages centrés sur 0 (de -1 à 1) et réglages de 0 à 1, quelle que soit leur valeur par défaut. */
const SIGNED_KEYS = new Set(['temperature', 'tint', 'bandOffset', 'underView']);
const UNIT_KEYS = new Set(['filmic', 'aces', 'turn', 'rest', 'restFoam', 'rim', 'bandShade', 'traces', 'tipDip', 'tipHold', 'yaw', 'formulaTint', 'wordsCenter', 'helixPortrait', 'transmission', 'pale', 'edgeOn', 'sheen', 'knotShade', 'pinAnisotropy', 'pinSheen', 'pinShadow', 'overlap', 'shadow', 'groundShadow', 'varnish', 'clearcoat', 'bounce', 'paperRough', 'inkRough', 'dof']);

function buildSchema<S extends Section>(section: S): DynamicSchema {
  const defaults = TUNING_DEFAULTS[section] as Record<string, unknown>;
  const schema: DynamicSchema = {};
  for (const [key, value] of Object.entries(defaults)) {
    const onChange = (v: unknown) => patchTuning(section, { [key]: v } as Partial<Tuning[S]>);
    if (section === 'liquid' && key === 'variant') {
      schema[key] = { value, options: ['shader', 'physical'], onChange };
    } else if (section === 'gauge' && key === 'mode') {
      schema[key] = { value, options: ['A', 'B'], onChange };
    } else if (typeof value === 'number' && SIGNED_KEYS.has(key)) {
      schema[key] = { value, min: -1, max: 1, step: 0.005, onChange };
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
      value: useLab.getState().quality,
      options: Object.keys(QUALITY_PRESETS) as QualityTier[],
      onChange: (quality: QualityTier) => useLab.setState({ quality }),
    },
    fillLevel: {
      value: useLab.getState().fillLevel,
      min: -0.55,
      max: 0.9,
      step: 0.005,
      onChange: (fillLevel: number) => useLab.setState({ fillLevel }),
    },
  }));
  return null;
}

/** Panneau Leva (chargé uniquement avec ?debug) : chaque réglage écrit dans useTuning. */
export default function DebugPanel() {
  const sections = Object.keys(TUNING_DEFAULTS) as Section[];
  return (
    <>
      <Leva collapsed={false} titleBar={{ title: 'Labo — réglages' }} />
      <SceneControls />
      {sections.map((section) => (
        <SectionControls key={section} section={section} />
      ))}
    </>
  );
}
