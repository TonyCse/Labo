'use client';

import { useEffect, useRef } from 'react';
import { attachGlassButton } from '../glass';
import { glideToWord } from '../scroll';

/**
 * Bouton « Explorer le lab » : texte, focus et accessibilité dans le DOM ; son corps en verre est
 * dessiné dans le canvas (canvas/GlassButton), calé sur sa boîte. Sans WebGL : pilule en CSS.
 * Clic : défilement doux jusqu'au premier mot du manifeste, qui prend le focus (le bouton s'efface).
 */
export function ExploreButton() {
  const button = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!button.current || !content.current) return;
    return attachGlassButton(button.current, content.current);
  }, []);

  const explore = () => {
    glideToWord(1);
    document.querySelector<HTMLElement>('[data-bz-word="1"]')?.focus({ preventScroll: true });
  };

  return (
    <button ref={button} type="button" className="bz-explore" data-bz-part="bouton" onClick={explore}>
      <span ref={content} className="bz-explore__content">
        <span className="bz-explore__label">Explorer le lab</span>
        <svg className="bz-explore__arrow" viewBox="0 0 36 22" aria-hidden="true">
          <path d="M1 11h33M24 1.5 34 11l-10 9.5" fill="none" stroke="currentColor" strokeWidth="2.8" />
        </svg>
      </span>
    </button>
  );
}
