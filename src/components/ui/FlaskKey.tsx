'use client';

import { useEffect, useId, useRef } from 'react';
import { flaskScreen } from '@/components/canvas/viewRuntime';
import { pressFlask } from '@/components/flask/flaskActions';
import { RECIPE_INGREDIENTS } from '@/config/experience';
import { useLab } from '@/store/useLab';

/**
 * Alternative clavier et lecteur d'écran au geste sur la fiole (le curseur ne montre rien au clavier) :
 * un bouton transparent posé sur la fiole. Au focus, un anneau entoure le ballon ; Espace ou Entrée
 * la secoue, ou la fait éclater quand elle surchauffe (recette complète). Le pointeur le traverse.
 */
export function FlaskKey({ scene }: { scene: 'hero' | 'recipe' }) {
  const button = useRef<HTMLButtonElement>(null);
  const helpId = useId();
  // Même règle que `isOverheating` (store), en sélecteur
  const overheating = useLab((s) => s.phase === 'recipe' && s.recipeColor === null && s.mixed >= RECIPE_INGREDIENTS.length);
  const label = overheating ? 'Fiole en surchauffe' : scene === 'hero' ? 'Fiole : changer de formule' : 'Fiole';
  const help = overheating
    ? 'Espace ou Entrée : faire éclater la fiole et entrer dans le tunnel.'
    : scene === 'hero'
      ? 'Espace ou Entrée : secouer la fiole, sa formule change.'
      : 'Espace ou Entrée : secouer la fiole.';

  // Collé à la fiole tant qu'il a le focus (projection écrite par la fiole à chaque image)
  useEffect(() => {
    const el = button.current;
    if (!el) return;
    let frame = 0;
    const place = () => {
      if (flaskScreen.valid) {
        const size = flaskScreen.radius * 2.3;
        el.style.width = `${size.toFixed(1)}px`;
        el.style.height = `${size.toFixed(1)}px`;
        el.style.translate = `${(flaskScreen.x - size / 2).toFixed(1)}px ${(flaskScreen.y - size / 2).toFixed(1)}px`;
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
      <button ref={button} type="button" className="flask-key" aria-label={label} aria-describedby={helpId} onClick={pressFlask} />
      <span id={helpId} className="sr-only">
        {help}
      </span>
    </>
  );
}
