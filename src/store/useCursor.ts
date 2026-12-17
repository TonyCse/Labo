import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

// Curseur contextuel (v2, étape D) : machine à états unique. Le curseur ne montre pas d'instruction
// écrite dans la page, il porte le geste : un petit point au repos, une pastille de verre avec un
// verbe et une icône animée sur ce qui se manipule. Sources, de la plus forte à la plus faible :
// ce qu'on tient (`grip`), l'élément DOM survolé (`data-cursor="verbe"`, liens et boutons), l'objet
// 3D survolé (`target`, déclaré par les scènes au raycast ou par test à l'écran), puis l'invitation à
// défiler quand rien ne bouge. Les valeurs qui changent à chaque image (anneau de progression, notes
// manuscrites) vivent dans `cursorRuntime`, jamais dans le store.

/** Verbes de la pastille. */
export type CursorVerb =
  | 'attraper'
  | 'secouer'
  | 'activer'
  | 'glisser'
  | 'verser'
  | 'gonfler'
  | 'retourner'
  | 'defiler';

export const CURSOR_LABELS: Record<CursorVerb, string> = {
  attraper: 'Attraper',
  secouer: 'Secouer',
  activer: 'Activer',
  glisser: 'Glisser',
  verser: 'Verser',
  gonfler: 'Gonfler',
  retourner: 'Retourner',
  defiler: 'Défiler',
};

/** Objet de la scène survolé. */
export type CursorTarget = 'flask' | 'balloon' | 'string' | 'card';
/** Ce qu'on tient pendant un glisser. */
export type CursorGrip = 'ingredient' | 'string' | 'card' | 'flask' | 'gauge';
/** Note manuscrite portée par le curseur (ou par la pastille fantôme au toucher). */
export type CursorNote = 'recipe' | 'balloon' | 'cards';

/** Pastille fantôme (toucher) : montrée une fois près de la zone interactive. */
export interface GhostRequest {
  id: number;
  verb: CursorVerb;
  /** Centre de la zone (px CSS). */
  x: number;
  y: number;
  note: CursorNote | null;
  /** Note au-dessus de la pastille (place libre au-dessus, pas en dessous). */
  above: boolean;
}

interface CursorState {
  target: CursorTarget | null;
  grip: CursorGrip | null;
  /** Ingrédient tenu au-dessus de la fiole : « Verser ». */
  dropOver: boolean;
  ghost: GhostRequest | null;
  setTarget: (target: CursorTarget | null) => void;
  setGrip: (grip: CursorGrip | null) => void;
  setDropOver: (over: boolean) => void;
}

export const useCursor = create<CursorState>()(
  subscribeWithSelector((set, get) => ({
    target: null,
    grip: null,
    dropOver: false,
    ghost: null,
    setTarget: (target) => {
      if (get().target !== target) set({ target });
    },
    setGrip: (grip) => {
      if (get().grip !== grip) set({ grip, dropOver: grip === null ? false : get().dropOver });
    },
    setDropOver: (dropOver) => {
      if (get().dropOver !== dropOver) set({ dropOver });
    },
  })),
);

/** Lu à chaque image par le curseur ; écrit par les scènes. */
export const cursorRuntime = {
  /** Anneau de progression des actions longues (0 → 1) ; négatif : aucun. */
  progress: -1,
  /** Notes manuscrites demandées par les scènes : la première vraie est portée par le curseur. */
  notes: { recipe: false, balloon: false, cards: false } as Record<CursorNote, boolean>,
  /** Fiole tenue et agitée (allers-retours rapides) : « Secouer ». */
  shaking: false,
};

const shownGhosts = new Set<string>();
let ghostId = 0;

/**
 * Toucher : montre la pastille fantôme `verb` près de (x, y), une seule fois par `key` (par visite).
 * Sans effet avec un pointeur fin (le vrai curseur s'en charge). `above` : la note passe au-dessus.
 */
export function requestGhost(key: string, verb: CursorVerb, x: number, y: number, note: CursorNote | null = null, above = false) {
  if (typeof window === 'undefined' || shownGhosts.has(key)) return;
  shownGhosts.add(key);
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  useCursor.setState({ ghost: { id: ++ghostId, verb, x, y, note, above } });
}
