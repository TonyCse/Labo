// Bouton en verre : état partagé entre le bouton DOM (texte, focus, clic, accessibilité) et son corps
// en WebGL (canvas/GlassButton). Sans three ni React : le DOM écrit, le canvas lit à chaque image.

export const glassRuntime = {
  /** Bouton DOM et son contenu (texte + flèche), déplacé et écrasé avec le verre. */
  button: null as HTMLButtonElement | null,
  content: null as HTMLElement | null,
  hovered: false,
  pressed: false,
  focusVisible: false,
};

/** Branche le bouton DOM : survol, appui (souris, toucher, clavier), focus clavier. */
export function attachGlassButton(button: HTMLButtonElement, content: HTMLElement) {
  glassRuntime.button = button;
  glassRuntime.content = content;
  const release = () => {
    glassRuntime.pressed = false;
  };
  const listeners: [EventTarget, string, EventListener][] = [
    [button, 'pointerenter', (e) => {
      if ((e as PointerEvent).pointerType === 'mouse') glassRuntime.hovered = true;
    }],
    [button, 'pointerleave', () => {
      glassRuntime.hovered = false;
      release();
    }],
    [button, 'pointerdown', (e) => {
      if ((e as PointerEvent).button === 0) glassRuntime.pressed = true;
    }],
    [window, 'pointerup', release],
    [window, 'pointercancel', release],
    [button, 'keydown', (e) => {
      const key = (e as KeyboardEvent).key;
      if (key === 'Enter' || key === ' ') glassRuntime.pressed = true;
    }],
    [button, 'keyup', release],
    [button, 'focus', () => {
      glassRuntime.focusVisible = button.matches(':focus-visible');
    }],
    [button, 'blur', () => {
      glassRuntime.focusVisible = false;
      release();
    }],
  ];
  for (const [target, type, listener] of listeners) target.addEventListener(type, listener);
  return () => {
    for (const [target, type, listener] of listeners) target.removeEventListener(type, listener);
    if (glassRuntime.button === button) {
      glassRuntime.button = null;
      glassRuntime.content = null;
      glassRuntime.hovered = false;
      glassRuntime.pressed = false;
      glassRuntime.focusVisible = false;
    }
  };
}
