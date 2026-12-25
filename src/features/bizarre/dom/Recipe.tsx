'use client';

import { useEffect, useRef, type CSSProperties } from 'react';
import { INGREDIENTS } from '../config';
import { attachPills } from '../pills';
import { useBizarre } from '../store';

// Formule, après le manifeste : consigne à la place des légendes, pastilles (vrais boutons) dispersées
// autour de la fiole. Placées, glissées et versées par `pills.ts` ; leur verre (gouttes de Liquid Glass
// qui fusionnent) est dessiné dans le canvas (canvas/glassLayer). Une pastille versée disparaît ; un
// clic sur la fiole la vide et toutes reprennent leur place. React ne rend que l'état versé
// (aria-pressed, annonce) : rien par image.

export function Recipe() {
  const root = useRef<HTMLElement>(null);
  const recipe = useBizarre((s) => s.recipe);

  useEffect(() => {
    if (!root.current) return;
    return attachPills(root.current);
  }, []);

  const inFlask = INGREDIENTS.filter((item) => recipe.includes(item.id));
  return (
    <section ref={root} className="bz-recipe" aria-label="Formule">
      <p className="bz-word__line bz-recipe__line" data-bz-part="typo">
        <span className="bz-word__dot" aria-hidden="true" />
        Glissez les pastilles dans la fiole.
      </p>
      <div className="bz-pills" data-bz-part="pastilles">
        {INGREDIENTS.map((item) => {
          const poured = recipe.includes(item.id);
          return (
            <button
              key={item.id}
              type="button"
              className="bz-pill"
              data-bz-pill={item.id}
              data-cursor={poured ? undefined : 'glisser'}
              aria-pressed={poured}
              aria-label={`Ajouter ${item.label} à la recette`}
              aria-describedby="bz-recipe-help"
              style={{ '--pill-accent': item.tones.accent } as CSSProperties}
            >
              <span className="bz-pill__label" aria-hidden="true">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
      <p id="bz-recipe-help" className="sr-only">
        Glisser une pastille dans la fiole, ou l’activer : elle y est versée et le liquide prend le mélange. Activer la
        fiole la vide.
      </p>
      <p className="sr-only" aria-live="polite">
        {inFlask.length > 0 ? `Dans la fiole : ${inFlask.map((item) => item.label).join(', ')}.` : 'La fiole est vide.'}
      </p>
    </section>
  );
}
