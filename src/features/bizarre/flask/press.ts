import { isPillBench } from '../params';
import { emptyFlask } from '../pills';
import { nextColor, RECIPE_STAGE, useBizarre } from '../store';
import { kickFlask } from './motion';

// Action de la fiole (sans three : partagée par le pointeur du canvas et le bouton clavier du DOM).

/** La fiole se vide au clic : formule affichée (ou banc d'essai des pastilles) et au moins une pastille dedans. */
export function flaskEmpties() {
  const { word, recipe, focus } = useBizarre.getState();
  return (word === RECIPE_STAGE || isPillBench(focus)) && recipe.length > 0;
}

/**
 * Clic, tap ou touche sur la fiole : coloris suivant (accueil) ; pendant la formule, si elle contient
 * des pastilles, vidée (elles regagnent leur place) ; sinon secousse et gerbe de bulles, sauf au gel et
 * en mouvement réduit.
 */
export function pressFlask() {
  if (flaskEmpties() && emptyFlask()) return;
  const { freeze, reducedMotion } = useBizarre.getState();
  nextColor();
  if (!freeze && !reducedMotion) kickFlask();
}
