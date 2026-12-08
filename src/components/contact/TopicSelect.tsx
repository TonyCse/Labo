'use client';

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { CONTACT_TOPICS } from '@/config/experience';

// « Ce qui vous amène » en menu déroulant : un bouton résume le choix, un panneau de pastilles
// (cases à cocher) s'ouvre par-dessus le formulaire, sans en changer la hauteur. Fermeture : clic
// hors du menu, Échap (le focus revient au bouton), tabulation hors du menu, redimensionnement.

interface TopicSelectProps {
  /** Id du bouton (cible du libellé). */
  id: string;
  topics: string[];
  onToggle: (topic: string) => void;
}

export function TopicSelect({ id, topics, onToggle }: TopicSelectProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const labelId = `${id}-label`;
  const valueId = `${id}-value`;

  // Ouvert vers le bas, ou vers le haut s'il manque de place sous le bouton
  useLayoutEffect(() => {
    const button = trigger.current;
    const panel = menu.current;
    if (!open || !button || !panel) return;
    const rect = button.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    panel.dataset.place = below < panel.offsetHeight + 16 && rect.top > below ? 'up' : 'down';
  }, [open]);

  useEffect(() => {
    const element = root.current;
    if (!open || !element) return;
    const onPointer = (event: PointerEvent) => {
      if (!element.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && !element.contains(next)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener('pointerdown', onPointer);
    element.addEventListener('keydown', onKey);
    element.addEventListener('focusout', onFocusOut);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      element.removeEventListener('keydown', onKey);
      element.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  return (
    <div className="field">
      <div className="field-head">
        <label id={labelId} htmlFor={id} className="field-label">
          Ce qui vous amène
        </label>
      </div>
      <div ref={root} className="topic-select">
        <button
          ref={trigger}
          id={id}
          name="topics"
          type="button"
          className="field-input topic-trigger"
          aria-expanded={open}
          aria-controls={menuId}
          aria-labelledby={`${labelId} ${valueId}`}
          onClick={() => setOpen((current) => !current)}
        >
          <span id={valueId} className="topic-trigger__value" data-empty={topics.length === 0}>
            {topics.length === 0 ? 'Choisir…' : topics.join(', ')}
          </span>
          {/* Plusieurs sujets : leur nombre reste lisible même quand la liste est tronquée */}
          {topics.length > 1 && (
            <span className="topic-trigger__count" aria-hidden="true">
              {topics.length}
            </span>
          )}
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path d="M3 5.25 7 9.25l4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div ref={menu} id={menuId} className="topic-menu" role="group" aria-labelledby={labelId} hidden={!open}>
          <div className="topic-list">
            {CONTACT_TOPICS.map((topic) => (
              <label key={topic} className="topic-chip">
                <input
                  type="checkbox"
                  name="topics"
                  value={topic}
                  checked={topics.includes(topic)}
                  onChange={() => onToggle(topic)}
                />
                <span>{topic}</span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
