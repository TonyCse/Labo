import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { LIQUID_PALETTE, MANIFESTO_WORDS, RECIPE_INGREDIENTS, type QualityTier, type ThemeName } from '@/config/experience';
import { mixOklch } from '@/lib/oklch';
import { useTuning } from './useTuning';

/** Scènes du parcours (storyboard) : la phase `tunnel` couvre aussi T1 (bris, fumée). */
export type Phase = 'hero' | 'manifesto' | 'recipe' | 'tunnel' | 'universe';

/** Ingrédient de la recette (scène 3). */
export interface Ingredient {
  id: string;
  label: string;
  color: string;
}

/** Niveau du liquide hors recette (relatif au centre du ballon). */
export const DEFAULT_FILL = -0.1;

/** Scènes où le liquide appartient à la recette (fil rouge des scènes suivantes). */
const RECIPE_PHASES: readonly Phase[] = ['recipe', 'tunnel', 'universe'];

export interface LabState {
  theme: ThemeName;
  quality: QualityTier;
  reducedMotion: boolean;
  debug: boolean;
  /** WebGL2 disponible (null tant que le test n'a pas eu lieu). */
  webgl: boolean | null;
  /** Progression du chargement (0–100), relayée depuis le canvas. */
  loadProgress: number;
  /** Modèle chargé et shaders compilés. */
  ready: boolean;
  /** Entrée en scène de la fiole terminée. */
  introDone: boolean;
  hovered: boolean;
  /** Couleur affichée (mise à jour en fin de transition) et couleur visée. */
  liquidColor: string;
  targetColor: string;
  paletteIndex: number;
  /** Hauteur de la surface par rapport au centre du ballon (unités scène). */
  fillLevel: number;
  /** Part d'eau claire visée : 1 = eau claire (fiole vidée), 0 = couleur pleine. */
  water: number;
  /** Compteur d'impulsions de ballottement et force de la dernière. */
  wobbleImpulse: number;
  impulseStrength: number;
  /** Compteur de gerbes de bulles. */
  bubbleBurst: number;
  /** Mot du manifeste dont la couleur teinte le liquide (-1 : aucun, couleur de la formule). */
  activeWordIndex: number;
  phase: Phase;
  /** Ingrédients versés, dans l'ordre (y compris ceux encore en chute dans le col). */
  recipe: Ingredient[];
  /** Nombre d'ingrédients arrivés dans le liquide : seuls eux comptent dans le mélange. */
  mixed: number;
  /** Couleur finale de la recette (validée) : fil rouge des scènes 4 et 5. */
  recipeColor: string | null;
  /** La formule était complète quand la fiole a éclaté ; faux si elle s'est composée seule. */
  recipeBurst: boolean;
}

interface LabActions {
  setTheme: (theme: ThemeName) => void;
  setHovered: (hovered: boolean) => void;
  setTargetColor: (color: string) => void;
  /** Passe à la couleur suivante de la palette. */
  nextColor: () => void;
  /** Secousse : impulsion de ballottement + gerbe de bulles. */
  shake: (strength?: number) => void;
  /** Interaction « Secousse » (clic, tap, clavier) : secousse + formule suivante (accueil seulement). */
  shakeFlask: () => void;
  /** Mot actif du manifeste : couleur du liquide (réversible) et secousse au changement. */
  setActiveWord: (index: number) => void;
  burst: () => void;
  setPhase: (phase: Phase) => void;
  /**
   * Verse un ingrédient. La goutte tombe dans le col (canvas) puis appelle landIngredient ;
   * `instant` (mouvement réduit, pas de WebGL) le mélange tout de suite.
   */
  pourIngredient: (ingredient: Ingredient, instant?: boolean) => void;
  /** La goutte la plus ancienne touche le liquide : mélange, niveau, éclaboussure. */
  landIngredient: () => void;
  /**
   * Fige la couleur de la recette quand la fiole éclate (T1). `auto` (recette incomplète) : formule
   * composée en silence, et une fiole vide reçoit tous les ingrédients.
   */
  finishRecipe: (auto?: boolean) => void;
  /** Vide la fiole : retour à l'eau claire. */
  resetRecipe: () => void;
}

type Lab = LabState & LabActions;

/** Couleur, niveau et part d'eau que le liquide doit viser dans l'état courant. */
function liquidTarget(s: LabState): Pick<LabState, 'targetColor' | 'fillLevel' | 'water'> {
  if (RECIPE_PHASES.includes(s.phase)) {
    const recipe = useTuning.getState().recipe;
    const fillLevel = recipe.baseLevel + s.mixed * recipe.levelStep;
    if (s.recipeColor) return { targetColor: s.recipeColor, fillLevel, water: 0 };
    if (s.mixed === 0) return { targetColor: recipe.waterColor, fillLevel, water: 1 };
    const colors = s.recipe.slice(0, s.mixed).map((ingredient) => ingredient.color);
    return {
      targetColor: mixOklch(colors),
      fillLevel,
      water: Math.max(0, 1 - s.mixed / Math.max(recipe.saturation, 1)),
    };
  }
  const word = MANIFESTO_WORDS[s.activeWordIndex];
  return { targetColor: word ? word.color : LIQUID_PALETTE[s.paletteIndex], fillLevel: DEFAULT_FILL, water: 0 };
}

/** Recalcule la cible du liquide après un changement d'état (scène, mot, recette). */
function refreshLiquid(get: () => Lab, set: (partial: Partial<LabState>) => void) {
  const state = get();
  const target = liquidTarget(state);
  if (
    target.targetColor !== state.targetColor ||
    target.fillLevel !== state.fillLevel ||
    target.water !== state.water
  ) {
    set(target);
  }
}

export const useLab = create<Lab>()(
  subscribeWithSelector((set, get) => ({
    theme: 'light',
    quality: 'high',
    reducedMotion: false,
    debug: false,
    webgl: null,
    loadProgress: 0,
    ready: false,
    introDone: false,
    hovered: false,
    liquidColor: LIQUID_PALETTE[0],
    targetColor: LIQUID_PALETTE[0],
    paletteIndex: 0,
    fillLevel: DEFAULT_FILL,
    water: 0,
    wobbleImpulse: 0,
    impulseStrength: 0,
    bubbleBurst: 0,
    activeWordIndex: -1,
    phase: 'hero',
    recipe: [],
    mixed: 0,
    recipeColor: null,
    recipeBurst: false,

    setTheme: (theme) => set({ theme }),
    setHovered: (hovered) => {
      if (get().hovered !== hovered) set({ hovered });
    },
    setTargetColor: (color) => {
      if (get().targetColor !== color) set({ targetColor: color });
    },
    nextColor: () => {
      set({ paletteIndex: (get().paletteIndex + 1) % LIQUID_PALETTE.length });
      refreshLiquid(get, set);
    },
    shake: (strength = 1) =>
      set((s) => ({ wobbleImpulse: s.wobbleImpulse + 1, impulseStrength: strength, bubbleBurst: s.bubbleBurst + 1 })),
    shakeFlask: () => {
      const state = get();
      state.shake(1);
      // La formule ne change qu'à l'accueil : ensuite, la couleur appartient au mot ou à la recette
      if (state.phase === 'hero' || (state.phase === 'manifesto' && state.activeWordIndex < 0)) state.nextColor();
    },
    setActiveWord: (index) => {
      const state = get();
      if (state.activeWordIndex === index) return;
      set({ activeWordIndex: index });
      refreshLiquid(get, set);
      if (!state.reducedMotion && !RECIPE_PHASES.includes(state.phase)) {
        state.shake(useTuning.getState().words.impulse);
      }
    },
    burst: () => set((s) => ({ bubbleBurst: s.bubbleBurst + 1 })),
    setPhase: (phase) => {
      if (get().phase === phase) return;
      set({ phase });
      refreshLiquid(get, set);
    },
    pourIngredient: (ingredient, instant = false) => {
      const state = get();
      if (state.recipeColor || state.recipe.some((item) => item.id === ingredient.id)) return;
      const recipe = [...state.recipe, ingredient];
      if (!instant) {
        set({ recipe });
        return;
      }
      // Un seul `set` : les abonnés (gouttes du canvas) voient l'ingrédient déjà mélangé
      set({ recipe, mixed: recipe.length });
      refreshLiquid(get, set);
      if (!state.reducedMotion) state.shake(useTuning.getState().recipe.splashImpulse);
    },
    landIngredient: () => {
      const state = get();
      const mixed = Math.min(state.mixed + 1, state.recipe.length);
      if (mixed === state.mixed) return;
      set({ mixed });
      refreshLiquid(get, set);
      if (!state.reducedMotion) state.shake(useTuning.getState().recipe.splashImpulse);
    },
    finishRecipe: (auto = false) => {
      const state = get();
      if (state.recipeColor || (state.recipe.length === 0 && !auto)) return;
      const recipe =
        state.recipe.length > 0
          ? state.recipe
          : RECIPE_INGREDIENTS.map(({ id, label, color }) => ({ id, label, color }));
      set({ recipe, mixed: recipe.length, recipeColor: mixOklch(recipe.map((item) => item.color)), recipeBurst: !auto });
      refreshLiquid(get, set);
    },
    resetRecipe: () => {
      set({ recipe: [], mixed: 0, recipeColor: null, recipeBurst: false });
      refreshLiquid(get, set);
    },
  })),
);

/** Recette complète, pas encore lancée : la fiole surchauffe en attendant T1 (défilement ou clic). */
export function isOverheating() {
  const { phase, mixed, recipeColor } = useLab.getState();
  return phase === 'recipe' && recipeColor === null && mixed >= RECIPE_INGREDIENTS.length;
}
