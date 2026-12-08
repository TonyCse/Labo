import { useLab } from '@/store/useLab';
import { useTuning } from '@/store/useTuning';

/** Rose du ballon (ou couleur finale de la recette si `useRecipeColor`). */
export function balloonColor(recipeColor = useLab.getState().recipeColor): string {
  const tuning = useTuning.getState().balloon;
  return tuning.useRecipeColor && recipeColor ? recipeColor : tuning.color;
}
