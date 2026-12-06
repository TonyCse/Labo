/**
 * État du nouvel univers partagé entre le DOM et le canvas, sans module three.
 * Facteurs de défilement écrits par le canvas (SpaceController) à chaque frame ; regard et
 * humeur des yeux demandés par le DOM (formulaire de contact).
 */
export const universeRuntime = {
  /** Lumière du tunnel qui fonce vers nous, voile blanc, apparition de l'univers, arrivée du contact (0 → 1). */
  rush: 0,
  whiteout: 0,
  reveal: 0,
  contact: 0,
  /** Point que les yeux doivent regarder (px CSS), jusqu'à `until` (horloge performance.now()). */
  look: { x: 0, y: 0, until: 0 },
  /** Réaction ponctuelle des yeux (envoi réussi, erreur de saisie), datée. */
  mood: { kind: 'none' as EyeMood, at: 0 },
};

export type EyeMood = 'none' | 'happy' | 'surprised';

/** Les yeux regardent ce point de l'écran (px CSS) pendant `duration` ms. */
export function lookAt(x: number, y: number, duration = 2600) {
  universeRuntime.look.x = x;
  universeRuntime.look.y = y;
  universeRuntime.look.until = performance.now() + duration;
}

/** Les yeux réagissent (sourire, surprise). */
export function setEyeMood(kind: EyeMood) {
  universeRuntime.mood.kind = kind;
  universeRuntime.mood.at = performance.now();
}

/** Un point à regarder est-il demandé en ce moment ? */
export const isLookRequested = () => performance.now() < universeRuntime.look.until;

/** Âge de la dernière réaction (s). */
export const moodAge = () => (performance.now() - universeRuntime.mood.at) / 1000;
