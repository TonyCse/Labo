/**
 * Variante « yeux » : regard et humeur demandés par le DOM (formulaire), lus par le canvas.
 * Sans module three. Le formulaire ne les appelle pas directement : voir `eyesForm.ts`.
 */
export const eyesRuntime = {
  /** Point que les yeux doivent regarder (px CSS), jusqu'à `until` (horloge performance.now()). */
  look: { x: 0, y: 0, until: 0 },
  /** Réaction ponctuelle des yeux (envoi réussi, erreur de saisie), datée. */
  mood: { kind: 'none' as EyeMood, at: 0 },
  /** Clin d'œil demandé (horloge performance.now() ; 0 : aucun). */
  winkAt: 0,
};

export type EyeMood = 'none' | 'happy' | 'surprised';

/** Les yeux regardent ce point de l'écran (px CSS) pendant `duration` ms. */
export function lookAt(x: number, y: number, duration = 2600) {
  eyesRuntime.look.x = x;
  eyesRuntime.look.y = y;
  eyesRuntime.look.until = performance.now() + duration;
}

/** Les yeux réagissent (sourire, surprise). */
export function setEyeMood(kind: EyeMood) {
  eyesRuntime.mood.kind = kind;
  eyesRuntime.mood.at = performance.now();
}

/** Clin d'œil du grand œil dans `delay` ms. */
export function requestWink(delay = 0) {
  eyesRuntime.winkAt = performance.now() + delay;
}

/** Le clin d'œil demandé est-il dû ? (consommé une seule fois) */
export function consumeWink(): boolean {
  if (eyesRuntime.winkAt === 0 || performance.now() < eyesRuntime.winkAt) return false;
  eyesRuntime.winkAt = 0;
  return true;
}

/** Un point à regarder est-il demandé en ce moment ? */
export const isLookRequested = () => performance.now() < eyesRuntime.look.until;

/** Âge de la dernière réaction (s). */
export const moodAge = () => (performance.now() - eyesRuntime.mood.at) / 1000;
