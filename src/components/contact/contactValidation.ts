// Validation du formulaire de contact, partagée par toutes les variantes (sans dépendance).

export type Field = 'name' | 'email' | 'message';
export type Values = Record<Field | 'company', string>;
export type Errors = Partial<Record<Field, string>>;

export const EMPTY_VALUES: Values = { name: '', email: '', company: '', message: '' };
/** Ordre de lecture : le premier champ en erreur reçoit le focus. */
export const FIELD_ORDER: Field[] = ['name', 'email', 'message'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validate(values: Values): Errors {
  const errors: Errors = {};
  // Messages courts : ils tiennent à côté du libellé, même en colonne étroite
  if (values.name.trim().length < 2) errors.name = 'À compléter';
  const email = values.email.trim();
  if (!email) errors.email = 'À compléter';
  else if (!EMAIL.test(email)) errors.email = 'Invalide';
  if (values.message.trim().length < 10) errors.message = '10 caractères minimum';
  return errors;
}
