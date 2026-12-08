import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { DEFAULT_VARIANT, readyVariant } from './variants/registry';
import type { ContactVariantId } from './variants/types';

// Variante active de la fin du parcours. Source de vérité : le paramètre d'URL `?contact=`
// (prioritaire, réécrit sans saut par history.replaceState), puis localStorage, puis « yeux ».
// Sans three : lu par le DOM (section, sélecteur) comme par le canvas (ContactStage).

const STORAGE_KEY = 'labo:contact-variant';
export const URL_PARAM = 'contact';

/** Sélecteur visible : variable d'environnement, sinon en développement et sur les previews Vercel. */
export const SWITCHER_ENABLED =
  process.env.NEXT_PUBLIC_CONTACT_SWITCHER === 'true' ||
  (process.env.NEXT_PUBLIC_CONTACT_SWITCHER !== 'false' &&
    (process.env.NODE_ENV !== 'production' || process.env.NEXT_PUBLIC_VERCEL_ENV === 'preview'));

interface ContactVariantState {
  variant: ContactVariantId;
  /** Variante de départ connue (après l'hydratation) : le canvas attend ce moment pour monter sa scène. */
  resolved: boolean;
  /** Incrémenté par « Rejouer » (et à chaque changement de variante). */
  replayKey: number;
  /** Formulaire affiché d'office (focus clavier, décision de la variante). */
  formRevealed: boolean;
  revealForm: () => void;
  hideForm: () => void;
}

export const useContactVariant = create<ContactVariantState>()(
  subscribeWithSelector((set) => ({
    variant: DEFAULT_VARIANT,
    resolved: false,
    replayKey: 0,
    formRevealed: false,
    revealForm: () => set({ formRevealed: true }),
    hideForm: () => set({ formRevealed: false }),
  })),
);

function readStorage(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Variante de départ (après l'hydratation : le rendu serveur montre toujours « yeux »).
 * Renvoie vrai si elle vient de l'URL (lien de démo).
 */
export function initContactVariant(): boolean {
  const fromUrl = readyVariant(new URLSearchParams(window.location.search).get(URL_PARAM));
  const variant = fromUrl ?? readyVariant(readStorage()) ?? DEFAULT_VARIANT;
  useContactVariant.setState({ variant, resolved: true });
  return fromUrl !== null;
}

/** Choix de l'utilisateur (sélecteur, raccourci) : mémorisé et reporté dans l'URL. */
export function selectVariant(id: ContactVariantId) {
  if (!readyVariant(id)) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Stockage indisponible (navigation privée stricte) : l'URL suffit
  }
  const url = new URL(window.location.href);
  url.searchParams.set(URL_PARAM, id);
  window.history.replaceState(window.history.state, '', url);
  const state = useContactVariant.getState();
  if (state.variant === id) return;
  useContactVariant.setState({ variant: id, replayKey: state.replayKey + 1, formRevealed: false });
}

/** « Rejouer » : la variante active relance son intro. */
export function replayVariant() {
  const state = useContactVariant.getState();
  useContactVariant.setState({ replayKey: state.replayKey + 1, formRevealed: false });
}
