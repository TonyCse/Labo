import type { BizarreTuning } from './config';

// Château de cartes (sans three, partagé par le canvas et le DOM) : après l'éclatement du ballon, une fois
// le mot CONTACT posé, le défilement construit un château avec les cartes (celles du mot d'abord, l'étage du
// bas), puis appelle une carte vierge qui vient se placer devant, face à nous : elle porte le formulaire de
// contact (`dom/Contact.tsx`). À l'envoi, elle se retourne et va couronner le château. Chronologie en écrans
// après la sortie du ballon (`stepCastle`, appelé par le pas du défilement) ; chaque carte part quand le
// défilement passe son seuil et vole en temps réel (`canvas/Cards.tsx`) : réversible en remontant.

type Castle = BizarreTuning['castle'];

export const castleRuntime = {
  /** Défilement (écrans) après l'éclatement du ballon, borné par `cap`. */
  progress: 0,
  /** Avance permise : 0 tant que le mot CONTACT n'est pas posé (éclatement joué), puis croît à `catchUp` / s. */
  cap: 0,
  /** Construction (0 → 1 : part des cartes appelées au château). */
  build: 0,
  /** Carte du formulaire appelée. */
  form: false,
  /** Formulaire envoyé : la carte couronne le château (écrit par le DOM). */
  sent: false,
  /** Formulaire à l'écran (0 → 1, écrit par le canvas : carte posée face à nous). */
  shown: 0,
  /** État final d'emblée (gel, mouvement réduit, premier pas) : pas de vol. */
  snap: false,
  /** Formulaire refusé (champ invalide, échec de l'envoi) : la carte tremble (horodatage, ms ; écrit par le DOM). */
  tremble: -1e9,
};

/** Longueur du château (écrans) : ajoutée au bout de la page. */
export function castleScreens(c: Castle) {
  return Math.max(c.span, 0.1);
}

/**
 * Pas du château. `screens` : défilement lissé après la sortie du ballon (écrans) ; `ready` : mot CONTACT
 * posé (éclatement joué en entier) ; `instant` : gel, mouvement réduit ou premier pas (pas de rattrapage).
 */
export function stepCastle(dt: number, screens: number, ready: boolean, instant: boolean, c: Castle) {
  const r = castleRuntime;
  const span = castleScreens(c);
  const raw = Math.min(span, Math.max(0, screens));
  if (!ready) r.cap = 0;
  else if (instant) r.cap = Number.POSITIVE_INFINITY;
  else r.cap = Math.max(r.cap, r.progress) + dt * Math.max(c.catchUp, 0.05);
  r.progress = Math.min(raw, r.cap);
  const share = r.progress / span;
  r.build = Math.min(1, share / Math.max(c.buildTo, 0.05));
  r.form = share >= Math.min(Math.max(c.formAt, 0), 1) - 1e-4;
  r.snap = instant;
}
