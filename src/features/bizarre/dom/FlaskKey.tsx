'use client';

import { useEffect, useId, useRef } from 'react';
import { flaskRuntime } from '../flask/flaskRuntime';
import { pressFlask } from '../flask/press';
import { RECIPE_STAGE, useBizarre } from '../store';

/**
 * Alternative clavier et lecteur d'écran au clic sur la fiole (dessinée dans le canvas) : bouton
 * transparent posé sur le ballon tant qu'il a le focus (anneau autour du ballon) ; Espace ou Entrée
 * passe au coloris suivant à l'accueil, secoue la fiole dans le manifeste (le coloris y est celui du
 * mot), la vide pendant la formule si elle contient des pastilles. Le pointeur le traverse (le contact
 * et le clic passent par le canvas). Caché une fois la fiole éclatée.
 */
export function FlaskKey() {
  const button = useRef<HTMLButtonElement>(null);
  const helpId = useId();
  const color = useBizarre((s) => s.current);
  const inManifesto = useBizarre((s) => s.word > 0);
  const empties = useBizarre((s) => s.word === RECIPE_STAGE && s.recipe.length > 0);
  // Fiole éclatée (fin de la page) : plus rien à activer
  const burst = useBizarre((s) => s.burst);

  // Collé au ballon tant qu'il a le focus (centre et rayon écrits par la fiole à chaque image)
  useEffect(() => {
    const el = button.current;
    if (!el) return;
    let frame = 0;
    const place = () => {
      if (flaskRuntime.radius > 0) {
        const size = flaskRuntime.radius * 2.2;
        el.style.width = `${size.toFixed(1)}px`;
        el.style.height = `${size.toFixed(1)}px`;
        el.style.translate = `${(flaskRuntime.x - size / 2).toFixed(1)}px ${(flaskRuntime.y - size / 2).toFixed(1)}px`;
      }
      frame = requestAnimationFrame(place);
    };
    const onFocus = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const onBlur = () => cancelAnimationFrame(frame);
    el.addEventListener('focus', onFocus);
    el.addEventListener('blur', onBlur);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('focus', onFocus);
      el.removeEventListener('blur', onBlur);
    };
  }, []);

  return (
    <>
      <button
        ref={button}
        type="button"
        className="bz-flask-key"
        data-bz-part="fiole"
        hidden={burst}
        aria-label={empties ? 'Fiole : vider' : inManifesto ? 'Fiole : secouer' : `Fiole, coloris ${color} : passer au suivant`}
        aria-describedby={helpId}
        onClick={pressFlask}
      />
      <span id={helpId} className="sr-only">
        {empties
          ? 'Espace ou Entrée : vider la fiole, les pastilles reprennent leur place.'
          : inManifesto
            ? 'Espace ou Entrée : secouer la fiole.'
            : 'Espace ou Entrée : coloris suivant (jaune, lilas, bleu, noir).'}
      </span>
    </>
  );
}
