import { nextColor, useBizarre } from '../store';
import { kickFlask } from './motion';

// Action de la fiole (sans three : partagée par le pointeur du canvas et le bouton clavier du DOM).

/** Clic, tap ou touche sur la fiole : coloris suivant ; secousse et gerbe de bulles sauf au gel et en mouvement réduit. */
export function pressFlask() {
  const { freeze, reducedMotion } = useBizarre.getState();
  nextColor();
  if (!freeze && !reducedMotion) kickFlask();
}
