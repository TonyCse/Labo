'use client';

import { useEffect, useRef, useState } from 'react';
import { useBizarre } from '../store';
import { themeRuntime, toggleTheme } from '../theme';

/**
 * Interrupteur clair / sombre (variante A de la maquette, « Éclipse », choisie le 2026-12-26) : un seul astre à
 * droite de CONTACT (téléphone : en haut à droite, à droite du menu). Bouton à bascule (`aria-pressed` : mode
 * sombre) ; l'astre est dessiné dans le canvas sous lui (`canvas/Astre.tsx`) et n'y paraît qu'une fois prêt, en
 * tombant à sa place ; repli CSS seulement sans WebGL (ou textures introuvables ; `data-switched` : il ne joue
 * la bascule qu'après un premier clic, pas au chargement). Clic, Entrée, Espace : bascule (`theme.ts`).
 */
export function ThemeToggle() {
  const button = useRef<HTMLButtonElement>(null);
  const dark = useBizarre((s) => s.theme === 'dark');
  const [switched, setSwitched] = useState(false);

  useEffect(() => {
    const element = button.current;
    if (!element) return;
    themeRuntime.button = element;
    const release = () => {
      themeRuntime.pressed = false;
    };
    const listeners: [EventTarget, string, EventListener][] = [
      [element, 'pointerenter', (e) => {
        if ((e as PointerEvent).pointerType === 'mouse') themeRuntime.hovered = true;
      }],
      [element, 'pointerleave', () => {
        themeRuntime.hovered = false;
        release();
      }],
      [element, 'pointerdown', (e) => {
        if ((e as PointerEvent).button === 0) themeRuntime.pressed = true;
      }],
      [window, 'pointerup', release],
      [window, 'pointercancel', release],
      [element, 'keydown', (e) => {
        const key = (e as KeyboardEvent).key;
        if (key === 'Enter' || key === ' ') themeRuntime.pressed = true;
      }],
      [element, 'keyup', release],
      [element, 'focus', () => {
        themeRuntime.focusVisible = element.matches(':focus-visible');
      }],
      [element, 'blur', () => {
        themeRuntime.focusVisible = false;
        release();
      }],
    ];
    for (const [target, type, listener] of listeners) target.addEventListener(type, listener);
    return () => {
      for (const [target, type, listener] of listeners) target.removeEventListener(type, listener);
      if (themeRuntime.button === element) {
        themeRuntime.button = null;
        themeRuntime.hovered = false;
        themeRuntime.pressed = false;
        themeRuntime.focusVisible = false;
      }
    };
  }, []);

  return (
    <button
      ref={button}
      type="button"
      className="bz-astre"
      aria-label="Mode sombre"
      aria-pressed={dark}
      data-switched={switched || undefined}
      onClick={() => {
        setSwitched(true);
        toggleTheme();
      }}
    >
      {/* Repli CSS (sans WebGL) : soleil, ou lune devant lui */}
      <span className="bz-astre__css" aria-hidden="true">
        <span className="bz-astre__sun" />
        <span className="bz-astre__moon" />
      </span>
    </button>
  );
}
