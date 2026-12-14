import { goToSection } from '@/components/sections/steps';
import { isOverheating, useLab } from '@/store/useLab';

// Action de la fiole, partagée par le clic (canvas) et le clavier (`ui/FlaskKey`) : sans three.

/** Fiole en surchauffe : T1 (comme le défilement) ; sinon, elle est secouée. */
export function pressFlask() {
  if (isOverheating()) goToSection('tunnel');
  else useLab.getState().shakeFlask();
}
