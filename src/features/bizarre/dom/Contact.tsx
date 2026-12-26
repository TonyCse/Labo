'use client';

import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type RefObject } from 'react';
import { sendContactRequest } from '@/lib/contact';
import { savedFormula } from '../balloon/palette';
import { castleRuntime } from '../castle';
import { mixSpec } from '../colors';
import { INGREDIENTS, TUNNEL_WORDS } from '../config';
import { useBizarre } from '../store';
import { useBizarreTuning } from '../tuning';

// Après l'éclatement du ballon : le mot CONTACT, formé de cartes à jouer dans la scène WebGL
// (`canvas/Cards.tsx`), puis le château de cartes (2026-12-26, demandé : « les cartes forment un château de
// cartes avec un formulaire de contact sur une carte qui vient se positionner devant et une phrase
// « Construisons ensemble » »). La phrase paraît au-dessus du château (`scroll.ts`, position écrite par le
// canvas : `--bz-castle-x|top`) ; le formulaire est posé sur la carte vierge (cadre `--bz-form-*`, transform et
// opacité écrits par le canvas : il la suit en perspective pendant son vol). Envoi simulé (`lib/contact.ts`,
// à brancher) : la carte part couronner le château, puis la confirmation paraît à sa place. Champ invalide ou
// échec : la carte tremble (`castleRuntime.tremble`). Sans WebGL : le formulaire seul sur le papier.

const TOPICS = [...TUNNEL_WORDS.map((word) => word.text), 'Autre chose'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const EMPTY = { name: '', email: '', company: '', topic: '', message: '' };

type Values = typeof EMPTY;
type Field = 'name' | 'email' | 'message';
type Status = 'idle' | 'sending' | 'sent' | 'error';

function validate(v: Values) {
  const errors: Partial<Record<Field, string>> = {};
  if (!v.name.trim()) errors.name = 'requis';
  if (!v.email.trim()) errors.email = 'requis';
  else if (!EMAIL.test(v.email.trim())) errors.email = 'invalide';
  if (!v.message.trim()) errors.message = 'requis';
  return errors;
}

/** Formule de la recette (pastilles versées par l'utilisateur), jointe au message. */
function formula() {
  const ids = savedFormula();
  if (ids.length === 0) return null;
  const spec = mixSpec(ids);
  const labels = INGREDIENTS.filter((item) => ids.includes(item.id)).map((item) => item.label);
  return { code: labels.join('+'), color: spec.tones.mid, name: labels.join(' · ') };
}

/** Proportions de la carte (57 × 89 mm). */
const CARD_ASPECT = 57 / 89;

/**
 * Chauffe : le formulaire paraît une première fois pendant le chargement (canvas caché), à 0,4 %
 * d'opacité (encre à moins d'un niveau du papier) et inerte, en perspective puis à plat, à sa taille : sinon l'image où la carte arrive coûte 17 ms
 * de plus au GPU de Chrome (premier tracé de ses calques et de son texte contouré ; mesuré). Retirée à `ready`
 * (jamais commencée sans WebGL : la sonde le dit avant ; au plus 15 s).
 */
function useFormWarmup(root: RefObject<HTMLElement | null>, card: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const section = root.current;
    const el = card.current;
    const html = document.documentElement;
    if (!section || !el || useBizarre.getState().ready) return;
    let frame = 0;
    let count = 0;
    let on = false;
    let timer = 0;
    let x = 0;
    let y = 0;
    let unsubscribe = () => {};
    const stop = () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      unsubscribe();
      if (!on) return;
      on = false;
      el.removeAttribute('inert');
      for (const prop of ['opacity', 'visibility', 'transform']) el.style.removeProperty(prop);
      for (const prop of ['--bz-form-w', '--bz-form-h']) section.style.removeProperty(prop);
    };
    const tick = () => {
      count++;
      if (count === 3) {
        // Après la sonde WebGL (deux images après l'hydratation)
        if (html.hasAttribute('data-bz-nogl') || useBizarre.getState().ready) return stop();
        const c = useBizarreTuning.getState().castle;
        const W = window.innerWidth;
        const H = window.innerHeight;
        x = Math.round(W * 0.5);
        y = Math.round(H * 0.1);
        let h = W / H <= 1.2 ? (c.portraitForm * W) / CARD_ASPECT : c.formHeight * H;
        h = Math.round(Math.min(h, H * 0.96));
        section.style.setProperty('--bz-form-w', `${Math.round(h * CARD_ASPECT)}px`);
        section.style.setProperty('--bz-form-h', `${h}px`);
        el.setAttribute('inert', '');
        el.style.setProperty('opacity', '0.004');
        el.style.setProperty('visibility', 'visible');
        // Première image minuscule : un texte ne compte pour le LCP qu'à sa première image, à la taille qu'il y a
        // (à sa taille, invisible, le formulaire devenait le plus grand élément de la page, peint bien après)
        el.style.setProperty('transform', `translate(${x}px, ${y}px) scale(0.01)`);
        on = true;
      } else if (count === 4 && on) {
        el.style.setProperty('transform', `matrix3d(0.92, 0.06, 0, 0.00012, -0.08, 0.96, 0, 0.00004, 0, 0, 1, 0, ${x}, ${y}, 0, 1)`);
      } else if (count === 6 && on) {
        el.style.setProperty('transform', `translate(${x}px, ${y}px)`);
      }
      if (count < 8) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    unsubscribe = useBizarre.subscribe((s) => {
      if (s.ready) stop();
    });
    timer = window.setTimeout(stop, 15000);
    return stop;
  }, [root, card]);
}

/** Index de coin : B de Bizarre au-dessus d'un cœur. */
function Index({ end }: { end?: boolean }) {
  return (
    <span className={end ? 'bz-cardform__index bz-cardform__index--end' : 'bz-cardform__index'} aria-hidden="true">
      <span className="bz-cardform__rank">B</span>
      <svg viewBox="0 0 24 22" className="bz-cardform__suit">
        <path d="M12 21.2C11.3 20.6 1.6 14.2 1.6 7.4 1.6 3.9 4.1 1.4 7.3 1.4c2.1 0 3.7 1.1 4.7 2.8 1-1.7 2.6-2.8 4.7-2.8 3.2 0 5.7 2.5 5.7 6 0 6.8-9.7 13.2-10.4 13.8Z" />
      </svg>
    </span>
  );
}

export function Contact() {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const section = useRef<HTMLElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useFormWarmup(section, card);
  const [values, setValues] = useState<Values>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [status, setStatus] = useState<Status>('idle');

  const change = (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = event.target;
    setValues((v) => ({ ...v, [name]: value }));
    if (name in errors) setErrors((e) => ({ ...e, [name]: undefined }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status === 'sending') return;
    const found = validate(values);
    setErrors(found);
    const first = (['name', 'email', 'message'] as const).find((key) => found[key]);
    if (first) {
      castleRuntime.tremble = performance.now();
      form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setStatus('sending');
    try {
      await sendContactRequest({
        name: values.name.trim(),
        email: values.email.trim(),
        company: values.company.trim(),
        topics: values.topic ? [values.topic] : [],
        message: values.message.trim(),
        formula: formula(),
      });
      setStatus('sent');
      castleRuntime.sent = true;
      // La carte s'en va : le focus ne reste pas sur un champ caché
      if (document.activeElement instanceof HTMLElement && form.current?.contains(document.activeElement)) document.activeElement.blur();
    } catch {
      setStatus('error');
      castleRuntime.tremble = performance.now();
    }
  };

  const again = () => {
    castleRuntime.sent = false;
    setValues(EMPTY);
    setErrors({});
    setStatus('idle');
  };

  const field = (name: Field) => ({
    id: `${id}-${name}`,
    name,
    value: values[name],
    onChange: change,
    required: true,
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? `${id}-${name}-error` : undefined,
  });
  const error = (name: Field) =>
    errors[name] ? (
      <em className="bz-field__error" id={`${id}-${name}-error`}>
        {errors[name]}
      </em>
    ) : null;

  return (
    <section ref={section} className="bz-contact" aria-label="Contact" data-state={status} tabIndex={-1}>
      <h2 className="bz-contact__title">Contact</h2>
      <p className="bz-contact__phrase">Construisons ensemble</p>
      <div ref={card} className="bz-cardform" data-bz-ui="">
        <Index />
        <Index end />
        <form ref={form} className="bz-cardform__form" noValidate onSubmit={submit}>
          <p className="bz-cardform__lead">Un projet, une idée, une envie ? Écrivez-nous.</p>
          <div className="bz-cardform__pair">
            <div className="bz-field">
              <label htmlFor={`${id}-name`}>
                Nom<span className="bz-field__req" aria-hidden="true">*</span>
                {error('name')}
              </label>
              <input type="text" autoComplete="name" {...field('name')} />
            </div>
            <div className="bz-field">
              <label htmlFor={`${id}-email`}>
                E-mail<span className="bz-field__req" aria-hidden="true">*</span>
                {error('email')}
              </label>
              <input type="email" autoComplete="email" inputMode="email" {...field('email')} />
            </div>
          </div>
          <div className="bz-cardform__pair bz-cardform__pair--duo">
            <div className="bz-field">
              <label htmlFor={`${id}-company`}>Société / projet</label>
              <input id={`${id}-company`} name="company" type="text" autoComplete="organization" value={values.company} onChange={change} />
            </div>
            <div className="bz-field">
              <label htmlFor={`${id}-topic`}>Ce qui vous amène</label>
              <select id={`${id}-topic`} name="topic" value={values.topic} onChange={change}>
                <option value="">Choisir…</option>
                {TOPICS.map((topic) => (
                  <option key={topic} value={topic}>
                    {topic}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="bz-field bz-field--grow">
            <label htmlFor={`${id}-message`}>
              Message<span className="bz-field__req" aria-hidden="true">*</span>
              {error('message')}
            </label>
            <textarea rows={3} {...field('message')} />
          </div>
          <div className="bz-cardform__foot">
            <p className="bz-cardform__status" role="status">
              {status === 'error' ? 'Envoi impossible, réessayez.' : status === 'sending' ? 'Envoi…' : ''}
            </p>
            <button type="submit" className="bz-cardform__send" disabled={status === 'sending'}>
              Envoyer
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M4 12h15M13 6l6 6-6 6" />
              </svg>
            </button>
          </div>
        </form>
      </div>
      <div className="bz-contact__done" role="status">
        {status === 'sent' ? (
          <>
            <p className="bz-contact__done-title">Message envoyé</p>
            <p className="bz-contact__done-line">Merci, on revient vers vous très vite.</p>
            <button type="button" className="bz-contact__again" onClick={again}>
              Écrire un autre message
            </button>
          </>
        ) : null}
      </div>
    </section>
  );
}
