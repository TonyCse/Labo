import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { LIQUID_PALETTE, type QualityTier, type ThemeName } from '@/config/experience';

/** Scènes du parcours (storyboard). Seules hero et manifesto sont implémentées. */
export type Phase = 'hero' | 'manifesto' | 'recipe' | 'explosion' | 'tunnel' | 'universe';

/** Ingrédient de la recette (scène 3). */
export interface Ingredient {
  id: string;
  label: string;
  color: string;
}

export interface LabState {
  theme: ThemeName;
  quality: QualityTier;
  reducedMotion: boolean;
  debug: boolean;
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
  /** Compteur d'impulsions de ballottement et force de la dernière. */
  wobbleImpulse: number;
  impulseStrength: number;
  /** Compteur de gerbes de bulles. */
  bubbleBurst: number;
  scrollProgress: number;
  activeWordIndex: number;
  phase: Phase;
  recipe: Ingredient[];
  /** Couleur finale de la recette : fil rouge des scènes 4 et 5. */
  recipeColor: string | null;
}

interface LabActions {
  setTheme: (theme: ThemeName) => void;
  setHovered: (hovered: boolean) => void;
  setTargetColor: (color: string) => void;
  /** Passe à la couleur suivante de la palette. */
  nextColor: () => void;
  /** Secousse : impulsion de ballottement + gerbe de bulles. */
  shake: (strength?: number) => void;
  /** Interaction « Secousse » (clic, tap, clavier) : secousse + formule suivante. */
  shakeFlask: () => void;
  burst: () => void;
  setPhase: (phase: Phase) => void;
  addIngredient: (ingredient: Ingredient) => void;
  resetRecipe: () => void;
}

export const useLab = create<LabState & LabActions>()(
  subscribeWithSelector((set, get) => ({
    theme: 'light',
    quality: 'high',
    reducedMotion: false,
    debug: false,
    loadProgress: 0,
    ready: false,
    introDone: false,
    hovered: false,
    liquidColor: LIQUID_PALETTE[0],
    targetColor: LIQUID_PALETTE[0],
    paletteIndex: 0,
    fillLevel: -0.1,
    wobbleImpulse: 0,
    impulseStrength: 0,
    bubbleBurst: 0,
    scrollProgress: 0,
    activeWordIndex: -1,
    phase: 'hero',
    recipe: [],
    recipeColor: null,

    setTheme: (theme) => set({ theme }),
    setHovered: (hovered) => {
      if (get().hovered !== hovered) set({ hovered });
    },
    setTargetColor: (color) => {
      if (get().targetColor !== color) set({ targetColor: color });
    },
    nextColor: () => {
      const paletteIndex = (get().paletteIndex + 1) % LIQUID_PALETTE.length;
      set({ paletteIndex, targetColor: LIQUID_PALETTE[paletteIndex] });
    },
    shake: (strength = 1) =>
      set((s) => ({ wobbleImpulse: s.wobbleImpulse + 1, impulseStrength: strength, bubbleBurst: s.bubbleBurst + 1 })),
    shakeFlask: () => {
      get().shake(1);
      get().nextColor();
    },
    burst: () => set((s) => ({ bubbleBurst: s.bubbleBurst + 1 })),
    setPhase: (phase) => {
      if (get().phase !== phase) set({ phase });
    },
    addIngredient: (ingredient) => set((s) => ({ recipe: [...s.recipe, ingredient] })),
    resetRecipe: () => set({ recipe: [], recipeColor: null }),
  })),
);
