'use client';

import { useEffect, useRef } from 'react';
import { attachGlassButton } from '../glass';

/**
 * Bouton « Explorer le lab » : texte, focus et accessibilité dans le DOM ; son corps en verre est
 * dessiné dans le canvas (canvas/GlassButton), calé sur sa boîte. Sans WebGL : pilule en CSS.
 */
export function ExploreButton() {
  const button = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!button.current || !content.current) return;
    return attachGlassButton(button.current, content.current);
  }, []);

  return (
    <button ref={button} type="button" className="bz-explore" data-bz-part="bouton">
      <span ref={content} className="bz-explore__content">
        <span className="bz-explore__label">Explorer le lab</span>
        <svg className="bz-explore__arrow" viewBox="0 0 36 22" aria-hidden="true">
          <path d="M1 11h33M24 1.5 34 11l-10 9.5" fill="none" stroke="currentColor" strokeWidth="2" />
        </svg>
      </span>
    </button>
  );
}
