/**
 * Attentes à honorer avant la précompilation des shaders (SceneReady) : par exemple les textes
 * troika, dont le matériau n'est stable qu'après leur première synchronisation.
 */
const pending = new Set<Promise<unknown>>();

/** Enregistre une attente ; renvoie la fonction qui la lève (idempotente). */
export function holdSceneReady(timeoutMs = 5000): () => void {
  let release: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, timeoutMs);
    release = () => {
      window.clearTimeout(timer);
      resolve();
    };
  });
  pending.add(promise);
  void promise.then(() => pending.delete(promise));
  return release;
}

/** Résolue quand toutes les attentes enregistrées (y compris pendant ce tick) sont levées. */
export async function sceneHoldsReleased(): Promise<void> {
  // Une micro-tâche : les effets frères montés dans le même commit ont le temps de s'enregistrer
  await Promise.resolve();
  await Promise.all([...pending]);
}
