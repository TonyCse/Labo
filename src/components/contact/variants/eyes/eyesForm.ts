import type { ContactEvents } from '../../contactEvents';
import { lookAt, requestWink, setEyeMood } from './eyesRuntime';

// Les yeux et le formulaire partagé : ils suivent le champ en cours de saisie, s'étonnent d'une
// erreur, sourient à l'envoi puis font un clin d'œil.

/** Les yeux suivent la saisie : à peu près au niveau du curseur de texte. */
function followTyping(element: HTMLInputElement | HTMLTextAreaElement) {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const charWidth = parseFloat(style.fontSize) * 0.5;
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const padding = parseFloat(style.paddingLeft);
  const lines = element.value.slice(0, element.selectionStart ?? element.value.length).split('\n');
  const column = lines[lines.length - 1].length;
  const usable = Math.max(rect.width - padding * 2, 1);
  const wraps = Math.floor((column * charWidth) / usable);
  const x = rect.left + padding + ((column * charWidth) % usable);
  const textarea = element instanceof HTMLTextAreaElement;
  const row = textarea ? lines.length - 1 + wraps : 0;
  const y = textarea ? rect.top + padding + (row + 0.5) * lineHeight - element.scrollTop : rect.top + rect.height / 2;
  lookAt(x, Math.min(y, rect.bottom - 8), 3200);
}

/** Branche les réactions des yeux ; renvoie le désabonnement. */
export function bindEyesToForm(events: ContactEvents): () => void {
  return events.subscribe((event) => {
    switch (event.type) {
      case 'focus': {
        const element = event.element;
        if (event.field === 'topics') {
          const rect = (element.closest('label') ?? element).getBoundingClientRect();
          lookAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 2200);
        } else if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
          followTyping(element);
        }
        break;
      }
      case 'input':
        followTyping(event.element);
        break;
      case 'submitError':
        setEyeMood('surprised');
        break;
      case 'submitSuccess':
        setEyeMood('happy');
        // Après le sourire, un clin d'œil
        requestWink(2600);
        break;
    }
  });
}
