'use client';

import { useEffect, useState } from 'react';
import { ContextCursor, type CursorContext } from '@/components/ui/ContextCursor';
import { CURSOR_LABELS, useCursor, type CursorVerb } from '@/store/useCursor';
import { CURSOR_GRAB_HAND } from '../config';
import { flaskEmpties } from '../flask/press';
import { scrollRuntime } from '../scroll';
import { useBizarre } from '../store';

// Curseur contextuel de l'accueil, branché sur /bizarre (verbes sans icône, pastille animée :
// bizarre.css) : sur la fiole, « Secouer » (clic : coloris suivant à l'accueil, secousse partout),
// « Retourner » quand elle contient des pastilles de la formule (clic : vidée ; ses lettres tombent au
// fond de la pastille qui bascule) ; « Défiler » après un temps sans geste, en haut de la page seulement
// (invitation au manifeste ; ses lettres défilent), « Glisser » sur les pastilles (elle glisse, ses
// lettres traînent), « Verser » au-dessus de la fiole (elle s'incline, ses lettres s'en écoulent),
// « Retourner » sur une carte du contact posée (clic : elle fait un tour sur elle-même) ; une
// pastille tenue : main fermée (`CURSOR_GRAB_HAND`, sinon ces deux verbes). Styles propres à /bizarre
// (`bizarre.css`, verbe en Megrim).

const BIZARRE_CURSOR: CursorContext = {
  sceneVerb: () => {
    const target = useCursor.getState().target;
    if (target === 'flask') return flaskEmpties() ? 'retourner' : 'secouer';
    // Cartes du contact posées : un tour sur elles-mêmes au clic
    return target === 'card' ? 'retourner' : null;
  },
  idleAllowed: () => useBizarre.getState().ready && scrollRuntime.screens < 0.05,
  reducedMotion: () => useBizarre.getState().reducedMotion,
};

/** Verbes découpés en lettres, animées une à une (bizarre.css). */
const SPLIT_VERBS: CursorVerb[] = ['retourner', 'defiler', 'glisser', 'verser'];
/** Inclinaison de chaque lettre tombée (°), par rang : un tas irrégulier. */
const FALLEN_TILT = [-16, 21, -9, 25, -21, 12, -17, 27, 9, -12, 18];
/** Pastille du curseur (ContextCursor : 44 px de haut) : rayon des bouts, demi-hauteur intérieure (px). */
const PILL_RADIUS = 22;
const PILL_INNER = 21;
/** Lettre du tas : demi-taille (px, elle reste dans la pastille), écart entre deux centres. */
const LETTER_HALF = 6.5;
const HEAP_GAP = 10.5;
/** Inclinaison de la pastille qui bascule (bz-pill-pour, °). */
const POUR_TILT = 30;
/** « Verser » : bec (bout bas de la pastille inclinée, px avant le bout), écart entre deux lettres (ms). */
const SPOUT_INSET = 18;
const POUR_GAP = 55;

/**
 * Tas au fond de la pastille inclinée (repère de la pastille, px depuis son centre, y vers le bas) : la
 * pesanteur de l'écran y tire vers le bout droit et le bas ; chaque lettre prend la place libre la plus
 * basse (écart `HEAP_GAP`), dans la pastille. Couche le long du bas, deux par-dessus contre le bout :
 * surface horizontale à l'écran.
 */
function heapSlots(count: number, half: number) {
  const r = PILL_INNER - LETTER_HALF;
  const segment = Math.max(half - PILL_RADIUS, 0);
  const gx = Math.sin((POUR_TILT * Math.PI) / 180);
  const gy = Math.cos((POUR_TILT * Math.PI) / 180);
  const spots: { x: number; y: number; depth: number }[] = [];
  for (let x = -segment - r; x <= segment + r; x += 1.5) {
    for (let y = -r; y <= r; y += 1.5) {
      const out = Math.max(Math.abs(x) - segment, 0);
      if (out * out + y * y <= r * r) spots.push({ x, y, depth: x * gx + y * gy });
    }
  }
  spots.sort((a, b) => b.depth - a.depth);
  const heap: { x: number; y: number }[] = [];
  for (const spot of spots) {
    if (heap.every((p) => Math.hypot(p.x - spot.x, p.y - spot.y) >= HEAP_GAP)) heap.push(spot);
    if (heap.length === count) break;
  }
  return heap;
}

/**
 * « Retourner », « Défiler », « Glisser » : le verbe, écrit d'un bloc par ContextCursor (partagé avec
 * l'accueil, inchangé), est découpé en lettres juste après (avant le rendu ; tout autre verbe réécrit le
 * texte). Rang `--i`, retard de traîne `--lag-left` / `--lag-right` (0 → 1 vers le bout opposé) ;
 * « Retourner » : chute de chaque lettre jusqu'à sa place dans le tas (`--dx`, `--dy`, `--r`, départ `--d`),
 * la plus à droite au plus bas. « Verser » : glissée jusqu'au bec (`--sx`), puis écoulée (`--r`), la plus
 * à droite d'abord (`--d`).
 */
function useLetterVerbs() {
  useEffect(() => {
    const label = document.querySelector<HTMLElement>('.lab-cursor:not(.bz-cursor-warm) .lab-cursor__verb');
    const pill = label?.closest<HTMLElement>('.lab-cursor__pill');
    if (!label || !pill) return;
    const words = new Map(SPLIT_VERBS.map((verb) => [CURSOR_LABELS[verb].normalize('NFC'), verb]));
    const split = () => {
      const text = (label.textContent ?? '').normalize('NFC');
      const verb = words.get(text);
      if (label.childElementCount > 0 || !verb) return;
      const chars = [...text];
      const n = chars.length;
      const letters = chars.map((char, i) => {
        const span = document.createElement('span');
        span.className = 'bz-letter';
        span.textContent = char;
        span.style.setProperty('--i', String(i));
        span.style.setProperty('--lag-left', ((n - 1 - i) / Math.max(n - 1, 1)).toFixed(3));
        span.style.setProperty('--lag-right', (i / Math.max(n - 1, 1)).toFixed(3));
        return span;
      });
      label.replaceChildren(...letters);
      if (verb !== 'retourner' && verb !== 'verser') return;
      const half = (parseFloat(pill.style.width) || label.offsetWidth + 34) / 2;
      const middle = label.offsetWidth / 2;
      if (verb === 'verser') {
        letters.forEach((span, i) => {
          const rest = span.offsetLeft + span.offsetWidth / 2 - middle;
          span.style.setProperty('--sx', (half - SPOUT_INSET - rest).toFixed(1));
          span.style.setProperty('--r', String(FALLEN_TILT[i % FALLEN_TILT.length]));
          span.style.setProperty('--d', String((n - 1 - i) * POUR_GAP));
        });
        return;
      }
      const heap = heapSlots(n, half);
      letters.forEach((span, i) => {
        const slot = heap[n - 1 - i] ?? heap[heap.length - 1] ?? { x: 0, y: 0 };
        const rest = span.offsetLeft + span.offsetWidth / 2 - middle;
        span.style.setProperty('--dx', (slot.x - rest).toFixed(1));
        span.style.setProperty('--dy', slot.y.toFixed(1));
        span.style.setProperty('--r', String(FALLEN_TILT[i % FALLEN_TILT.length]));
        span.style.setProperty('--d', String((n - 1 - i) * 14));
      });
    };
    const observer = new MutationObserver(split);
    observer.observe(label, { childList: true, characterData: true, subtree: true });
    split();
    return () => observer.disconnect();
  }, []);
}

/** Après l'arrivée de la scène, les copies de chauffe restent encore (ms). */
const WARM_AFTER_READY = 600;

/**
 * Chauffe : la première apparition de la lentille, puis de la pastille, coûtait une image de 50 à
 * 110 ms (le GPU compile les shaders de leurs `backdrop-filter`). Pendant le chargement (canvas encore
 * caché), deux copies inertes à 1 % d'opacité les font compiler ; retirées une fois la scène parue.
 */
function CursorWarmup() {
  const ready = useBizarre((s) => s.ready);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const timer = window.setTimeout(() => setGone(true), WARM_AFTER_READY);
    return () => window.clearTimeout(timer);
  }, [ready]);
  if (gone) return null;
  return (
    <>
      <div className="lab-cursor bz-cursor-warm" data-shape="idle" aria-hidden="true">
        <div className="lab-cursor__ring">
          <div className="lab-cursor__pill" />
        </div>
      </div>
      <div className="lab-cursor bz-cursor-warm" data-shape="secouer" data-grip="open" aria-hidden="true">
        <div className="lab-cursor__ring">
          <div className="lab-cursor__pill" style={{ width: 120, height: 44 }}>
            <span className="lab-cursor__content">
              <span className="lab-cursor__verb">Secouer</span>
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

/** `warm` : copies de chauffe (faux sans WebGL : rien ne les retirerait, `ready` n'arrive jamais). */
export function BizarreCursor({ warm = true }: { warm?: boolean }) {
  useLetterVerbs();
  useEffect(() => {
    if (!CURSOR_GRAB_HAND) return;
    const html = document.documentElement;
    html.dataset.bzGrab = 'hand';
    return () => {
      delete html.dataset.bzGrab;
    };
  }, []);
  return (
    <>
      <ContextCursor context={BIZARRE_CURSOR} />
      {warm && <CursorWarmup />}
    </>
  );
}
