'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type SyntheticEvent } from 'react';
import { trackSheen } from '@/components/ui/GlassButton';
import { lookAt, setEyeMood } from '@/components/universe/universeRuntime';
import { CONTACT_TOPICS, RECIPE_INGREDIENTS } from '@/config/experience';
import { sendContactRequest } from '@/lib/contact';
import { formulaName, readableInk } from '@/lib/oklch';
import { registerScrollPlugins, scrollRuntime } from '@/lib/scroll';
import { useLab } from '@/store/useLab';
import { syncPhase } from './phase';

// Contact (conclusion du parcours) : formulaire en verre posé dans le nouvel univers. Les yeux
// suivent le champ en cours de saisie, s'étonnent d'une erreur, sourient à l'envoi.
// L'envoi n'est pas encore branché (voir lib/contact.ts).

type Field = 'name' | 'email' | 'message';
type Values = Record<Field | 'company', string>;
type Errors = Partial<Record<Field, string>>;
type Status = 'idle' | 'sending' | 'sent' | 'failed';

const EMPTY: Values = { name: '', email: '', company: '', message: '' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FIELD_ORDER: Field[] = ['name', 'email', 'message'];

function validate(values: Values): Errors {
  const errors: Errors = {};
  if (values.name.trim().length < 2) errors.name = 'Indiquez votre nom.';
  const email = values.email.trim();
  if (!email) errors.email = 'Indiquez votre adresse e-mail.';
  else if (!EMAIL.test(email)) errors.email = 'Cette adresse e-mail semble incomplète (exemple : nom@domaine.fr).';
  if (values.message.trim().length < 10) errors.message = 'Dites-nous-en un peu plus : 10 caractères au moins.';
  return errors;
}

/** Les yeux suivent la saisie : à peu près au niveau du curseur de texte. */
function followTyping(element: HTMLInputElement | HTMLTextAreaElement) {
  const rect = element.getBoundingClientRect();
  const style = getComputedStyle(element);
  const charWidth = parseFloat(style.fontSize) * 0.5;
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const padding = parseFloat(style.paddingLeft);
  const lines = element.value.slice(0, element.selectionStart ?? element.value.length).split('\n');
  const column = lines[lines.length - 1].length;
  const usable = Math.max(rect.width - padding * 2, 1);
  const wraps = Math.floor((column * charWidth) / usable);
  const x = rect.left + padding + ((column * charWidth) % usable);
  const row = element instanceof HTMLTextAreaElement ? lines.length - 1 + wraps : 0;
  const y = element instanceof HTMLTextAreaElement ? rect.top + padding + (row + 0.5) * lineHeight - element.scrollTop : rect.top + rect.height / 2;
  lookAt(x, Math.min(y, rect.bottom - 8), 3200);
}

export function ContactSection() {
  const section = useRef<HTMLElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const recipe = useLab((s) => s.recipe);
  const recipeColor = useLab((s) => s.recipeColor);
  const [values, setValues] = useState<Values>(EMPTY);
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

  useEffect(() => {
    const element = section.current;
    if (!element) return;
    registerScrollPlugins();
    const update = (self: ScrollTrigger) => {
      scrollRuntime.contact = (self.scroll() - self.start) / window.innerHeight;
      syncPhase();
    };
    const trigger = ScrollTrigger.create({
      trigger: element,
      start: 'top bottom',
      end: 'top top',
      onUpdate: update,
      onRefresh: update,
    });
    return () => {
      trigger.kill();
      scrollRuntime.contact = -1;
    };
  }, []);

  // Le résultat de l'envoi reçoit le focus (annoncé par les lecteurs d'écran)
  useEffect(() => {
    if (status === 'sent' || status === 'failed') result.current?.focus({ preventScroll: true });
  }, [status]);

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
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      if (target.type === 'checkbox') {
        const rect = (target.closest('label') ?? target).getBoundingClientRect();
        lookAt(rect.left + rect.width / 2, rect.top + rect.height / 2, 2200);
      } else {
        followTyping(target);
      }
    }
  };

  const onInput = (event: SyntheticEvent<HTMLFormElement>) => {
    const target = event.target;
    if ((target instanceof HTMLInputElement && target.type !== 'checkbox') || target instanceof HTMLTextAreaElement) {
      followTyping(target);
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
      setEyeMood('surprised');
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
      setEyeMood('happy');
    } catch {
      setStatus('failed');
      setEyeMood('surprised');
    }
  };

  const restart = () => {
    setValues(EMPTY);
    setTopics([]);
    setErrors({});
    setAttempted(false);
    setStatus('idle');
    requestAnimationFrame(() => document.getElementById(ids.name)?.focus());
  };

  const describe = (field: Field) => (errors[field] ? `${ids[field]}-error` : undefined);

  const fieldError = (field: Field) =>
    errors[field] ? (
      <p id={`${ids[field]}-error`} className="field-error">
        {errors[field]}
      </p>
    ) : null;

  return (
    <section
      id="contact"
      ref={section}
      aria-labelledby="contact-title"
      className="contact relative flex min-h-svh items-center px-4 pb-12 pt-24 sm:px-8 lg:pt-20"
      style={
        {
          '--formula': recipeColor ?? 'var(--color-neon-cyan)',
          '--formula-ink': recipeColor ? readableInk(recipeColor) : '#0E0E12',
        } as CSSProperties
      }
    >
      <div className="mx-auto grid w-full max-w-[1440px] lg:grid-cols-[minmax(0,1fr)_minmax(0,38rem)]">
        <div
          className="contact-panel glass glass--panel glass--refract lg:col-start-2"
          data-ui
          onPointerMove={trackSheen}
        >
          {status === 'sent' ? (
            <div ref={result} tabIndex={-1} role="status" className="contact-result">
              <p className="micro mb-3">Exp. 005 — Résultat positif</p>
              <h2 id="contact-title" className="font-display text-[clamp(1.6rem,3.4vw,2.6rem)] font-semibold leading-[1.05] tracking-[-0.045em]">
                Réaction réussie{sentTo.name ? `, ${sentTo.name}` : ''}.
              </h2>
              <p className="mt-4 text-[1.02rem] leading-relaxed text-[var(--fg-muted)]">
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
              <p className="micro mb-3">Exp. 005 — Prise de contact</p>
              <h2
                id="contact-title"
                tabIndex={-1}
                className="font-display text-[clamp(1.6rem,3vw,2.35rem)] font-semibold leading-[1.05] tracking-[-0.045em] text-balance"
              >
                Parlons de votre prochaine réaction.
              </h2>
              <p className="mt-3 max-w-[30rem] text-[1rem] leading-relaxed text-[var(--fg-muted)]">
                Quelques lignes suffisent. Les champs marqués d’un astérisque sont obligatoires.
              </p>

              <form
                noValidate
                className="mt-6 grid gap-4"
                onSubmit={onSubmit}
                onFocus={onFocus}
                onInput={onInput}
                aria-describedby={status === 'failed' ? `${uid}-failed` : undefined}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="field">
                    <label htmlFor={ids.name} className="field-label">
                      Nom <span aria-hidden="true">*</span>
                    </label>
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
                    {fieldError('name')}
                  </div>
                  <div className="field">
                    <label htmlFor={ids.email} className="field-label">
                      E-mail <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id={ids.email}
                      name="email"
                      type="email"
                      inputMode="email"
                      autoComplete="email"
                      required
                      className="field-input"
                      value={values.email}
                      aria-invalid={errors.email ? true : undefined}
                      aria-describedby={describe('email')}
                      onChange={(event) => setValue('email', event.target.value)}
                    />
                    {fieldError('email')}
                  </div>
                </div>

                <div className="field">
                  <label htmlFor={ids.company} className="field-label">
                    Entreprise ou projet <span className="field-optional">(facultatif)</span>
                  </label>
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

                <fieldset className="field">
                  <legend className="field-label mb-2.5">
                    Ce qui vous amène <span className="field-optional">(plusieurs choix possibles)</span>
                  </legend>
                  <div className="flex flex-wrap gap-2">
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

                <div className="field">
                  <label htmlFor={ids.message} className="field-label">
                    Votre message <span aria-hidden="true">*</span>
                  </label>
                  <textarea
                    id={ids.message}
                    name="message"
                    required
                    rows={4}
                    className="field-input"
                    value={values.message}
                    aria-invalid={errors.message ? true : undefined}
                    aria-describedby={describe('message')}
                    onChange={(event) => setValue('message', event.target.value)}
                  />
                  {fieldError('message')}
                </div>

                {formula && (
                  <p className="micro flex items-center gap-2.5">
                    <span className="formula-swatch" />
                    <span>
                      Formule jointe : n° {formula.code} — <span className="text-[var(--fg)]">{formula.name}</span>
                    </span>
                  </p>
                )}

                {status === 'failed' && (
                  <div ref={result} tabIndex={-1} role="alert" id={`${uid}-failed`} className="field-error text-[0.95rem]">
                    L’envoi a échoué. Vérifiez votre connexion, puis réessayez.
                  </div>
                )}

                <div className="flex flex-col-reverse items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="max-w-[19rem] text-[0.8rem] leading-snug text-[var(--fg-muted)]">
                    Vos coordonnées servent uniquement à vous répondre.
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
          )}
        </div>
      </div>
    </section>
  );
}
