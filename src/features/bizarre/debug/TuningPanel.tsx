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
const UNIT_KEYS = new Set(['ink', 'stir', 'breakup', 'shimmer', 'frost', 'tint', 'edgeTint', 'rim', 'band', 'halo', 'shadow', 'hoverGlow', 'bottomLight']);

function buildSchema<S extends Section>(section: S): DynamicSchema {
  const defaults = BZ_TUNING[section] as Record<string, unknown>;
  const schema: DynamicSchema = {};
  for (const [key, value] of Object.entries(defaults)) {
    const onChange = (v: unknown) => patchBizarreTuning(section, { [key]: v } as Partial<BizarreTuning[S]>);
    if (typeof value === 'number' && UNIT_KEYS.has(key)) {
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
