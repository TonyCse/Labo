'use client';

import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type SyntheticEvent } from 'react';
import { trackSheen } from '@/components/ui/GlassButton';
import { lookAt, setEyeMood } from '@/components/universe/universeRuntime';
import { contactArriveFactor, contactContentFactor } from '@/components/universe/universeTimeline';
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
  // Messages courts : ils tiennent à côté du libellé, même en colonne étroite
  if (values.name.trim().length < 2) errors.name = 'À compléter';
  const email = values.email.trim();
  if (!email) errors.email = 'À compléter';
  else if (!EMAIL.test(email)) errors.email = 'Invalide';
  if (values.message.trim().length < 10) errors.message = '10 caractères minimum';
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
  const panel = useRef<HTMLDivElement>(null);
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
      // Départ une demi-hauteur d'écran plus tôt (`top 150%`) : 0 reste « haut de la section en bas de l'écran »
      const progress = (self.scroll() - self.start) / window.innerHeight - 0.5;
      scrollRuntime.contact = progress;
      syncPhase();
      // Le panneau ne monte pas avec la page : on compense le défilement et il se matérialise
      // presque sur place (fondu, net, léger envol), puis son contenu en cascade (CSS, --content)
      const el = panel.current;
      if (el) {
        const arrive = contactArriveFactor(progress);
        const hold = (1 - Math.min(Math.max(progress, 0), 1)) * window.innerHeight;
        el.style.opacity = arrive.toFixed(3);
        el.style.translate = `0 ${((1 - arrive) * 56 - hold).toFixed(1)}px`;
        el.style.scale = (0.96 + 0.04 * arrive).toFixed(4);
        el.style.filter = arrive < 0.999 ? `blur(${((1 - arrive) * 12).toFixed(2)}px)` : '';
        el.style.setProperty('--content', contactContentFactor(progress).toFixed(3));
      }
    };
    const trigger = ScrollTrigger.create({
      trigger: element,
      start: 'top 150%',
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

  return (
    <section
      id="contact"
      ref={section}
      aria-labelledby="contact-title"
      className="contact relative flex min-h-svh items-center"
      style={
        {
          '--formula': recipeColor ?? 'var(--color-neon-cyan)',
          '--formula-ink': recipeColor ? readableInk(recipeColor) : '#0E0E12',
        } as CSSProperties
      }
    >
      <div className="mx-auto grid w-full max-w-[1440px] lg:grid-cols-[minmax(0,1fr)_minmax(0,38rem)]">
        <div
          ref={panel}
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
              <div className="contact-head">
                <p className="micro">
                  Exp. 005<span className="max-sm:hidden"> — Prise de contact</span>
                </p>
                {formula && (
                  <p className="micro flex items-center gap-2">
                    <span className="formula-swatch" />
                    <span>
                      <span className="max-sm:sr-only">Formule </span>n° {formula.code} —{' '}
                      <span className="text-[var(--fg)]">{formula.name}</span>
                    </span>
                  </p>
                )}
              </div>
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
                  {fieldHead('company', 'Entreprise ou projet', true)}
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

                <div className="field">
                  {fieldHead('message', 'Votre message')}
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
          )}
        </div>
      </div>
    </section>
  );
}
