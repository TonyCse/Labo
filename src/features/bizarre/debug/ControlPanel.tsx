'use client';

import { useState } from 'react';
import { COLOR_ORDER, FOCUS_PARTS, PALETTE, type FocusPart } from '../config';
import { paramsToSearch } from '../params';
import { applyParams, useBizarre } from '../store';

// ?debug : petit panneau de la planche (focus, coloris, overlay, gel) et lien partageable.

const PART_LABELS: Record<FocusPart, string> = { fond: 'Fond', typo: 'Typo', bouton: 'Bouton', fiole: 'Fiole', pastilles: 'Pastilles' };

export function ControlPanel() {
  const focus = useBizarre((s) => s.focus);
  const color = useBizarre((s) => s.color);
  const overlay = useBizarre((s) => s.overlay);
  const freeze = useBizarre((s) => s.freeze);
  const [copied, setCopied] = useState(false);

  const togglePart = (part: FocusPart) => {
    const list = focus ?? [];
    const next = list.includes(part) ? list.filter((p) => p !== part) : [...list, part];
    applyParams({ focus: next.length > 0 ? FOCUS_PARTS.filter((p) => next.includes(p)) : null });
  };

  const copyLink = () => {
    const s = useBizarre.getState();
    const search = paramsToSearch({ focus: s.focus, color: s.color, overlay: s.overlay, freeze: s.freeze, debug: false });
    void navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}${search}`).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="bz-tool bz-panel" data-bz-ui>
      <div className="bz-tool__row">
        <span className="bz-tool__title">Focus</span>
        <button type="button" className="bz-chip" aria-pressed={focus === null} onClick={() => applyParams({ focus: null })}>
          Page
        </button>
        {FOCUS_PARTS.map((part) => (
          <button
            key={part}
            type="button"
            className="bz-chip"
            aria-pressed={focus?.includes(part) ?? false}
            onClick={() => togglePart(part)}
          >
            {PART_LABELS[part]}
          </button>
        ))}
      </div>
      <div className="bz-tool__row">
        <span className="bz-tool__title">Coloris</span>
        <button type="button" className="bz-chip" aria-pressed={color === null} onClick={() => applyParams({ color: null })}>
          Cycle
        </button>
        {COLOR_ORDER.map((key) => (
          <button
            key={key}
            type="button"
            className="bz-chip"
            aria-pressed={color === key}
            onClick={() => applyParams({ color: key })}
          >
            <span className="bz-chip__dot" style={{ background: PALETTE[key].accent }} aria-hidden="true" />
            {key}
          </button>
        ))}
      </div>
      <div className="bz-tool__row">
        <label className="bz-tool__field">
          <input type="checkbox" checked={overlay} onChange={(e) => applyParams({ overlay: e.target.checked })} />
          Overlay
        </label>
        <label className="bz-tool__field">
          <input type="checkbox" checked={freeze} onChange={(e) => applyParams({ freeze: e.target.checked })} />
          Figer
        </label>
        <button type="button" className="bz-tool__button" onClick={copyLink}>
          {copied ? 'Lien copié' : 'Copier le lien'}
        </button>
      </div>
    </div>
  );
}
