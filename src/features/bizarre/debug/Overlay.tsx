'use client';

import { MOCKUP_FIT, MOCKUP_URL, PALETTE } from '../config';
import { useBizarre } from '../store';

// ?overlay=1 : maquette du coloris courant par-dessus la page (opacité, mode différence, recalage
// sur la composition de référence). La barre reste visible sans ?debug.

const IDENTITY = { scale: 1, tx: 0, ty: 0 };

export function Overlay() {
  const color = useBizarre((s) => s.current);
  const opacity = useBizarre((s) => s.overlayOpacity);
  const difference = useBizarre((s) => s.overlayDifference);
  const fit = useBizarre((s) => s.overlayFit);
  const hidden = useBizarre((s) => s.overlayHidden);
  const m = fit ? MOCKUP_FIT[color] : IDENTITY;

  return (
    <>
      {!hidden && (
        <div
          className="bz-overlay"
          style={{
            opacity,
            mixBlendMode: difference ? 'difference' : 'normal',
            transform: `translate(calc(${m.tx} * var(--sx)), calc(${m.ty} * var(--sy))) scale(${m.scale})`,
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- maquette brute, taille de l'écran */}
          <img src={MOCKUP_URL(color)} alt="" draggable={false} />
        </div>
      )}
      <div className="bz-tool bz-overlay-bar" data-bz-ui>
        <span className="bz-tool__title">Maquette {PALETTE[color].label}</span>
        <label className="bz-tool__field">
          Opacité
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={opacity}
            onChange={(e) => useBizarre.setState({ overlayOpacity: Number(e.target.value) })}
          />
          <output>{Math.round(opacity * 100)} %</output>
        </label>
        <label className="bz-tool__field">
          <input
            type="checkbox"
            checked={difference}
            onChange={(e) =>
              useBizarre.setState(
                e.target.checked ? { overlayDifference: true, overlayOpacity: 1 } : { overlayDifference: false },
              )
            }
          />
          Différence
        </label>
        <label className="bz-tool__field">
          <input type="checkbox" checked={fit} onChange={(e) => useBizarre.setState({ overlayFit: e.target.checked })} />
          Recaler
        </label>
        <button type="button" className="bz-tool__button" onClick={() => useBizarre.setState({ overlayHidden: !hidden })}>
          {hidden ? 'Afficher' : 'Masquer'}
        </button>
      </div>
    </>
  );
}
