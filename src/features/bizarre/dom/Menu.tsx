'use client';

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type RefObject } from 'react';
import type { NavTarget } from '../scroll';
import { useBizarre } from '../store';

/** Lien de la navigation (partagé par la nav du bureau et le menu du téléphone, `Header.tsx`). */
export interface NavLink {
  target: NavTarget;
  href: string;
  label: string;
  /** Pastille de l'accent devant le mot dans la nav du bureau (WORK, comme la maquette ; le menu du téléphone
   * la pose devant la partie en cours). */
  dot?: boolean;
}

/** Au-delà, la nav du bureau reprend sa place (`bizarre.css`) : le menu se referme. */
const PHONE = '(max-width: 40rem)';

/**
 * Chauffe : la première ouverture coûtait deux images de 50 à 83 ms et la première fermeture une (téléphone,
 * CPU ÷ 4 : le GPU prépare le verre flouté qui se déplie ; ni le dépli seul ni le flou seul ne coûtent). Le panneau,
 * inerte, à 0,4 % d'opacité, déplié comme à l'ouverture, sans fondu (`data-warm`, `bz-menu-warm` : première image
 * minuscule, un texte compte pour le LCP à sa première image), pendant `WARM_TIME` ms, `WARM_DELAY` ms après
 * l'arrivée de la scène, sur du temps libre (coût : quatre à six images de 33 à 100 ms, fiole posée ; posé d'abord
 * immobile, une seule image de 150 ms). Jouée à `ready`, elle ajoutait des images lentes à l'arrivée ; posée
 * pendant le chargement, le GPU compilait le flou quand la sonde WebGL crée son contexte, qui l'attendait (4 ms →
 * 95 ms, + 200 ms de TBT dans Lighthouse). Rend l'arrêt : ouvrir le menu entre-temps l'interrompt.
 */
const WARM_DELAY = 3200;
const WARM_TIME = 900;

function useMenuWarmup(panel: RefObject<HTMLElement | null>) {
  const stopRef = useRef(() => {});
  useEffect(() => {
    const el = panel.current;
    const html = document.documentElement;
    if (!el || useBizarre.getState().ready || !window.matchMedia(PHONE).matches) return;
    const menu = el.parentElement;
    let on = false;
    let done = false;
    let delay = 0;
    let idle = 0;
    let end = 0;
    const show = () => {
      el.style.setProperty('opacity', '0.004');
      el.style.setProperty('visibility', 'visible');
      on = true;
    };
    const hide = () => {
      if (!on) return;
      on = false;
      el.style.removeProperty('opacity');
      el.style.removeProperty('visibility');
      menu?.removeAttribute('data-warm');
    };
    const stop = () => {
      done = true;
      window.clearTimeout(delay);
      window.clearTimeout(end);
      window.clearTimeout(safety);
      if (idle && 'cancelIdleCallback' in window) window.cancelIdleCallback(idle);
      unsubscribe();
      hide();
    };
    stopRef.current = stop;
    const later = (run: () => void) => {
      if ('requestIdleCallback' in window) idle = window.requestIdleCallback(run, { timeout: 1000 });
      else run();
    };
    const unfold = () => {
      if (done) return;
      if (html.hasAttribute('data-bz-nogl')) return stop();
      show();
      menu?.setAttribute('data-warm', '');
      end = window.setTimeout(stop, WARM_TIME);
    };
    const unsubscribe = useBizarre.subscribe((s) => {
      if (!s.ready || delay || done) return;
      // Déplié sur le canvas paru, une fois l'arrivée passée
      delay = window.setTimeout(() => later(unfold), WARM_DELAY);
    });
    const safety = window.setTimeout(stop, 25000);
    return stop;
  }, [panel]);
  return stopRef;
}

/**
 * Menu du téléphone (2026-12-27, demandé : « un menu burger en mobile pour work agence contact ») : bouton à deux
 * traits et pastille de l'accent qui se croisent en X ; panneau de Liquid Glass (le verre de la pastille du
 * curseur, en CSS) qui se déplie depuis le bouton comme une goutte (étiré en largeur d'abord, puis en hauteur,
 * rebond), mots qui montent un à un ; la pastille de l'accent devant la partie où l'on est (WORK, AGENCE, CONTACT :
 * `writeSection` de `scroll.ts`). Un lien : défilement doux jusqu'à sa partie (`onGo`, comme la nav), le menu
 * se referme. Échap, appui hors du panneau, passage au bureau : refermé (Échap : le focus revient au bouton).
 * Gel, mouvement réduit : sans animation. Chauffé, invisible, après l'arrivée (`useMenuWarmup`).
 */
export function Menu({ links, onGo }: { links: NavLink[]; onGo: (event: MouseEvent<HTMLAnchorElement>, target: NavTarget) => void }) {
  const [open, setOpen] = useState(false);
  // Jamais ouvert : ni dépli ni repli (au chargement, le panneau est simplement caché)
  const [seen, setSeen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const stopWarm = useMenuWarmup(panel);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      close();
      button.current?.focus();
    };
    const media = window.matchMedia(PHONE);
    const change = () => {
      if (!media.matches) close();
    };
    window.addEventListener('keydown', key);
    media.addEventListener('change', change);
    return () => {
      window.removeEventListener('keydown', key);
      media.removeEventListener('change', change);
    };
  }, [open]);

  const toggle = () => {
    stopWarm.current();
    setSeen(true);
    setOpen((value) => !value);
  };

  const state = open ? 'open' : seen ? 'closed' : 'idle';
  return (
    <>
      <button
        ref={button}
        type="button"
        className="bz-burger"
        data-state={state}
        aria-expanded={open}
        aria-controls="bz-menu"
        aria-label={open ? 'Fermer le menu' : 'Menu'}
        onClick={toggle}
      >
        <span className="bz-burger__line" aria-hidden="true" />
        <span className="bz-burger__line" aria-hidden="true" />
        <span className="bz-burger__dot" aria-hidden="true" />
      </button>
      <div className="bz-menu" data-state={state}>
        {/* Appui hors du panneau : refermé (sans toucher la scène dessous) */}
        <div className="bz-menu__scrim" onPointerDown={() => setOpen(false)} />
        <nav ref={panel} id="bz-menu" className="bz-menu__panel" aria-label="Navigation principale" inert={!open}>
          <ol className="bz-menu__list">
            {links.map((link, i) => (
              <li key={link.target} className="bz-menu__item" style={{ '--i': i } as CSSProperties}>
                <a
                  className="bz-menu__link"
                  href={link.href}
                  data-target={link.target}
                  aria-label={link.label}
                  onClick={(event) => {
                    onGo(event, link.target);
                    if (event.defaultPrevented) setOpen(false);
                  }}
                >
                  <span className="bz-menu__index" aria-hidden="true">
                    {String(i + 1).padStart(3, '0')}
                  </span>
                  <span className="bz-menu__label">
                    {/* Partie en cours (`html[data-bz-section]`, écrite par `scroll.ts`) */}
                    <span className="bz-menu__dot" aria-hidden="true" />
                    {link.label}
                  </span>
                  <svg className="bz-menu__arrow" viewBox="0 0 36 22" aria-hidden="true">
                    <path d="M1 11h33M24 1.5 34 11l-10 9.5" fill="none" stroke="currentColor" strokeWidth="2.8" />
                  </svg>
                </a>
              </li>
            ))}
          </ol>
        </nav>
      </div>
    </>
  );
}
