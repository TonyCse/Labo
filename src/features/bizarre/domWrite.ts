// Écritures de style du DOM à chaque image (défilement, pastilles) : seulement quand la valeur change.

type StyleKey = 'transform' | 'opacity' | 'visibility' | 'filter' | 'letterSpacing' | 'fontVariationSettings' | 'pointerEvents';

const written = new WeakMap<HTMLElement, Partial<Record<StyleKey, string>>>();

export function writeStyle(element: HTMLElement | null | undefined, key: StyleKey, value: string) {
  if (!element) return;
  let cache = written.get(element);
  if (!cache) {
    cache = {};
    written.set(element, cache);
  }
  if (cache[key] === value) return;
  cache[key] = value;
  element.style[key] = value;
}
