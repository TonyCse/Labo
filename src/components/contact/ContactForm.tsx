'use client';

import { useEffect, useId, useRef, useState, type FormEvent, type SyntheticEvent } from 'react';
import { trackSheen } from '@/components/ui/GlassButton';
import { CONTACT_TOPICS, RECIPE_INGREDIENTS } from '@/config/experience';
import { sendContactRequest } from '@/lib/contact';
import { formulaName } from '@/lib/oklch';
import { useLab } from '@/store/useLab';
import { contactEvents, fieldOf } from './contactEvents';
import { EMPTY_VALUES, FIELD_ORDER, validate, type Errors, type Field, type Values } from './contactValidation';

// Formulaire de contact partagé par toutes les variantes (même validation, même envoi). Il ne
// connaît pas la mise en scène : il diffuse focus, saisie, succès et erreur (contactEvents), que
// la variante active écoute. L'envoi n'est pas encore branché (voir lib/contact.ts).
// Rendu en fragment : en-tête, titre, formulaire ou résultat, enfants directs du panneau
// (cascade d'apparition `.contact-panel > *`).

type Status = 'idle' | 'sending' | 'sent' | 'failed';

/** Marge haute de base de la section (rem ou px), hors bande du mot des cartes. */
function basePadding(section: HTMLElement): number {
  const raw = getComputedStyle(section).getPropertyValue('--contact-pad').trim();
  const value = parseFloat(raw);
  if (!Number.isFinite(value)) return 0;
  return raw.endsWith('rem') ? value * parseFloat(getComputedStyle(document.documentElement).fontSize) : value;
}

export function ContactForm() {
  const result = useRef<HTMLDivElement>(null);
  const topicsBox = useRef<HTMLDivElement>(null);
  const recipe = useLab((s) => s.recipe);
  const recipeColor = useLab((s) => s.recipeColor);
  const [values, setValues] = useState<Values>(EMPTY_VALUES);
  const [topics, setTopics] = useState<string[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [attempted, setAttempted] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [sentTo, setSentTo] = useState({ name: '', email: '' });
  const uid = useId();
  const ids = {
    name: `${uid}-name`,
    email: `${uid}-email`,
    company: `${uid}-company`,
    message: `${uid}-message`,
  };

  const code = recipe.map((item) => RECIPE_INGREDIENTS.findIndex((i) => i.id === item.id) + 1).join('');
  const formula = recipeColor ? { code, color: recipeColor, name: formulaName(recipeColor) } : null;

  // Le résultat de l'envoi reçoit le focus (annoncé par les lecteurs d'écran)
  useEffect(() => {
    if (status === 'sent' || status === 'failed') result.current?.focus({ preventScroll: true });
  }, [status]);

  // Formulaire allégé : quand le panneau ne tient pas dans l'écran (texte à 16 px au moins), les
  // sujets, facultatifs, se retirent (`data-lean`). La hauteur pleine se calcule dans les deux états
  // (sujets repliés mais mesurables), sans aller-retour.
  const sent = status === 'sent';
  useEffect(() => {
    const box = topicsBox.current;
    const panel = box?.closest<HTMLElement>('.contact-panel');
    const section = panel?.closest<HTMLElement>('.contact');
    const form = box?.parentElement;
    if (sent || !box || !panel || !section || !form) return;
    let raf = 0;
    const apply = () => {
      const lean = panel.dataset.lean === 'true';
      const gap = parseFloat(getComputedStyle(form).rowGap) || 0;
      const full = panel.offsetHeight + (lean ? box.scrollHeight + gap : 0);
      const room = window.innerHeight - basePadding(section) - parseFloat(getComputedStyle(section).paddingBottom);
      const next = full > room + 0.5;
      if (next !== lean) panel.dataset.lean = String(next);
    };
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(apply);
    };
    apply();
    const observer = new ResizeObserver(schedule);
    observer.observe(panel);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      // data-lean reste posé pendant le message de réussite : le mot des cartes ne bouge pas
    };
  }, [sent]);

  const setValue = (field: keyof Values, value: string) => {
    const next = { ...values, [field]: value };
    setValues(next);
    // Après une première tentative, les erreurs se corrigent au fil de la saisie
    if (attempted) setErrors(validate(next));
  };

  const toggleTopic = (topic: string) =>
    setTopics((current) => (current.includes(topic) ? current.filter((t) => t !== topic) : [...current, topic]));

  const onFocus = (event: SyntheticEvent<HTMLFormElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const field = fieldOf(target);
    if (field) contactEvents.emit({ type: 'focus', field, element: target });
  };

  const onInput = (event: SyntheticEvent<HTMLFormElement>) => {
    const target = event.target;
    if ((target instanceof HTMLInputElement && target.type !== 'checkbox') || target instanceof HTMLTextAreaElement) {
      const field = fieldOf(target);
      if (field) contactEvents.emit({ type: 'input', field, element: target });
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === 'sending') return;
    const found = validate(values);
    setErrors(found);
    setAttempted(true);
    const first = FIELD_ORDER.find((field) => found[field]);
    if (first) {
      contactEvents.emit({ type: 'submitError', reason: 'invalid' });
      document.getElementById(ids[first])?.focus();
      return;
    }
    setStatus('sending');
    try {
      await sendContactRequest({
        name: values.name.trim(),
        email: values.email.trim(),
        company: values.company.trim(),
        topics,
        message: values.message.trim(),
        formula,
      });
      setSentTo({ name: values.name.trim().split(/\s+/)[0], email: values.email.trim() });
      setStatus('sent');
      contactEvents.emit({ type: 'submitSuccess' });
    } catch {
      setStatus('failed');
      contactEvents.emit({ type: 'submitError', reason: 'failed' });
    }
  };

  const restart = () => {
    setValues(EMPTY_VALUES);
    setTopics([]);
    setErrors({});
    setAttempted(false);
    setStatus('idle');
    requestAnimationFrame(() => document.getElementById(ids.name)?.focus());
  };

  const describe = (field: Field) => (errors[field] ? `${ids[field]}-error` : undefined);

  // L'erreur s'affiche dans la ligne du libellé : la hauteur du formulaire ne change pas
  const fieldHead = (field: Field | 'company', label: string, optional = false) => (
    <div className="field-head">
      <label htmlFor={ids[field]} className="field-label">
        {label} {optional ? <span className="field-optional">(facultatif)</span> : <span aria-hidden="true" className="field-required">*</span>}
      </label>
      {field !== 'company' && errors[field] && (
        <p id={`${ids[field]}-error`} className="field-error">
          {errors[field]}
        </p>
      )}
    </div>
  );

  return status === 'sent' ? (
    <div ref={result} tabIndex={-1} role="status" className="contact-result">
      <h2 id="contact-title" className="font-display text-[clamp(1.6rem,3.4vw,2.6rem)] font-semibold leading-[1.05] tracking-[-0.045em]">
        Réaction réussie{sentTo.name ? `, ${sentTo.name}` : ''}.
      </h2>
      <p className="mt-4 text-base lg:text-lg leading-relaxed text-[var(--fg-muted)]">
        Votre message est bien parti. Nous revenons vers vous très vite à l’adresse{' '}
        <span className="text-[var(--fg)]">{sentTo.email}</span>.
      </p>
      {formula && (
        <p className="micro mt-6 flex items-center gap-2.5">
          <span className="formula-swatch" />
          Formule n° {formula.code} — {formula.name} jointe au message
        </p>
      )}
      <button type="button" className="glass glass--pill glass-button mt-8" onClick={restart} onPointerMove={trackSheen}>
        Écrire un autre message
      </button>
    </div>
  ) : (
    <>
      {formula && (
        <div className="contact-head">
          <p className="micro flex items-center gap-2">
            <span className="formula-swatch" />
            <span>
              Formule n° {formula.code} — <span className="text-[var(--fg)]">{formula.name}</span>
            </span>
          </p>
        </div>
      )}
      <h2 id="contact-title" tabIndex={-1} className="contact-title font-display font-semibold text-balance">
        Parlons de votre prochaine réaction.
      </h2>

      <form
        noValidate
        className="contact-form"
        onSubmit={onSubmit}
        onFocus={onFocus}
        onInput={onInput}
        aria-describedby={status === 'failed' ? `${uid}-failed` : undefined}
      >
        <div className="contact-row">
          <div className="field">
            {fieldHead('name', 'Nom')}
            <input
              id={ids.name}
              name="name"
              type="text"
              autoComplete="name"
              required
              className="field-input"
              value={values.name}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={describe('name')}
              onChange={(event) => setValue('name', event.target.value)}
            />
          </div>
          <div className="field">
            {fieldHead('email', 'E-mail')}
            <input
              id={ids.email}
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="nom@domaine.fr"
              required
              className="field-input"
              value={values.email}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={describe('email')}
              onChange={(event) => setValue('email', event.target.value)}
            />
          </div>
        </div>

        <div className="field">
          {fieldHead('company', 'Société / projet', true)}
          <input
            id={ids.company}
            name="company"
            type="text"
            autoComplete="organization"
            className="field-input"
            value={values.company}
            onChange={(event) => setValue('company', event.target.value)}
          />
        </div>

        <div ref={topicsBox} className="contact-topics">
          <fieldset className="field">
            <legend className="field-label field-legend">
              Ce qui vous amène <span className="field-optional">(facultatif)</span>
            </legend>
            <div className="topic-list">
              {CONTACT_TOPICS.map((topic) => (
                <label key={topic} className="topic-chip">
                  <input
                    type="checkbox"
                    name="topics"
                    value={topic}
                    checked={topics.includes(topic)}
                    onChange={() => toggleTopic(topic)}
                  />
                  <span>{topic}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="field">
          {fieldHead('message', 'Message')}
          <textarea
            id={ids.message}
            name="message"
            required
            rows={3}
            data-lenis-prevent
            className="field-input"
            value={values.message}
            aria-invalid={errors.message ? true : undefined}
            aria-describedby={describe('message')}
            onChange={(event) => setValue('message', event.target.value)}
          />
        </div>

        {status === 'failed' && (
          <div ref={result} tabIndex={-1} role="alert" id={`${uid}-failed`} className="field-error">
            L’envoi a échoué. Vérifiez votre connexion, puis réessayez.
          </div>
        )}

        <div className="contact-actions">
          <p className="contact-note">
            <span aria-hidden="true" className="field-required">* </span>Obligatoire. Vos données ne servent qu’à vous répondre.
          </p>
          <button
            type="submit"
            className="glass glass--pill glass-button contact-submit"
            aria-disabled={status === 'sending' || undefined}
            onPointerMove={trackSheen}
          >
            {status === 'sending' ? (
              <>
                <span className="contact-bubbles" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
                Envoi en cours
              </>
            ) : (
              'Envoyer ma formule'
            )}
          </button>
        </div>
      </form>
    </>
  );
}
