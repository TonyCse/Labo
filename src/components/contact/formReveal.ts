import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';

// Formulaire de contact : affiché d'office par la scène des cartes (le mot CONTACT est formé) ou par
// un focus clavier, caché en remontant. Sans three : lu par le DOM comme par le canvas.

interface ContactFormState {
  /** Formulaire affiché d'office (décision de la scène des cartes, focus clavier). */
  formRevealed: boolean;
  revealForm: () => void;
  hideForm: () => void;
}

export const useContactForm = create<ContactFormState>()(
  subscribeWithSelector((set) => ({
    formRevealed: false,
    revealForm: () => set({ formRevealed: true }),
    hideForm: () => set({ formRevealed: false }),
  })),
);

export const revealForm = () => useContactForm.getState().revealForm();
