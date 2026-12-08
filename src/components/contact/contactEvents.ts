// Événements du formulaire de contact, diffusés aux variantes (mise en scène autour du formulaire
// partagé). Sans React ni three : lisible depuis le DOM comme depuis le canvas.

export type ContactField = 'name' | 'email' | 'company' | 'topics' | 'message';

export type ContactEvent =
  /** Un champ prend le focus (`element` : le champ, ou la pastille d'un sujet). */
  | { type: 'focus'; field: ContactField; element: HTMLElement }
  /** Saisie dans un champ texte. */
  | { type: 'input'; field: ContactField; element: HTMLInputElement | HTMLTextAreaElement }
  | { type: 'submitSuccess' }
  /** `invalid` : champs à corriger ; `failed` : l'envoi a échoué. */
  | { type: 'submitError'; reason: 'invalid' | 'failed' };

export interface ContactEvents {
  /** Abonnement ; renvoie la fonction de désabonnement. */
  subscribe: (listener: (event: ContactEvent) => void) => () => void;
}

const listeners = new Set<(event: ContactEvent) => void>();

export const contactEvents: ContactEvents & { emit: (event: ContactEvent) => void } = {
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  emit(event) {
    listeners.forEach((listener) => listener(event));
  },
};

const FIELDS: readonly ContactField[] = ['name', 'email', 'company', 'topics', 'message'];

/** Champ du formulaire correspondant à un élément (par son attribut `name`). */
export function fieldOf(element: Element): ContactField | null {
  const name = element.getAttribute('name');
  return FIELDS.includes(name as ContactField) ? (name as ContactField) : null;
}
