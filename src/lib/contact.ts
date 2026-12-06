/** Demande de contact (formulaire de la scène 5). */
export interface ContactRequest {
  name: string;
  email: string;
  company: string;
  topics: string[];
  message: string;
  /** Formule de la recette, jointe au message (fil rouge). */
  formula: { code: string; color: string; name: string } | null;
}

/**
 * Envoi d'une demande de contact. À BRANCHER : pour l'instant rien ne quitte le navigateur,
 * l'envoi est simulé (délai, puis succès). Remplacer le corps par l'appel réel (route API,
 * service d'e-mail…) en gardant la signature : rejeter la promesse en cas d'échec.
 */
export async function sendContactRequest(request: ContactRequest): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 900));
  if (process.env.NODE_ENV !== 'production') {
    console.info('[contact] formulaire non branché : demande simulée', request);
  }
}
