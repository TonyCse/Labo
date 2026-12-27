import { burstReleased, burstRuntime, burstShape, stepBurst } from './burst';
import { MANIFESTO_WORDS, type BizarreTuning } from './config';
import { writeStyle as write } from './domWrite';
import { kickFlask } from './flask/motion';
import { heroLayout } from './layout';
import {
  activeWord,
  captionShare,
  endScreens,
  manifestoScreens,
  pageScreens,
  pressureShare,
  recipeShare,
  resistZone,
  WORD_COUNT,
  wordCenter,
  wordPhase,
  wordShift,
  wordTravel,
} from './manifesto';
import { isPillBench, SCROLL_KEY } from './params';
import { pillRuntime, stepPills } from './pills';
import { popDuration, popRuntime, stepPop } from './balloon/pop';
import { castleRuntime, stepCastle } from './castle';
import { BALLOON_WALK, inflatedAt, portalRuntime, portalShape, stepPortal } from './portal';
import { BURST_STAGE, useBizarre } from './store';
import { useBizarreTuning } from './tuning';

// Défilement de /bizarre (sans three). La page défile pour de vrai (barre masquée, toucher natif,
// clavier) au-dessus d'un espaceur ; tout ce qui se voit est fixe et suit une valeur lissée : BIZARRE
// qui part vers le haut (accroche et bouton s'effacent sur place ; le repère de gauche devient la
// timeline du manifeste), mots du manifeste et leurs légendes, puis la formule (pastilles, `pills.ts`) quand le dernier mot sort par le haut, enfin la fiole
// qui monte en pression et éclate (`burst.ts`) : son liquide forme le mot de la fin ; enfin le zoom dans
// le trou de son R et le tunnel (`portal.ts`).
// Un pas par image, partagé : la boucle du DOM et celle du canvas (avant ses useFrame) appellent
// `stepScroll` avec l'horodatage de l'image, le premier calcule, l'autre lit (DOM et canvas en phase).
// Composition en 100svh (comme le CSS), canvas en 100lvh : sur téléphone, quand la barre d'adresse se
// replie, le bas de l'écran reste couvert et les mots entrent par le vrai bas de l'écran.

interface WordState {
  /** Phase du trajet (-1 sous l'écran, 0 posé, 1 au-dessus). */
  u: number;
  /** Décalage vertical depuis la pose (px, positif vers le bas). */
  shift: number;
  visible: boolean;
}

export const scrollRuntime = {
  /** Défilement lissé et cible (px), en écrans de composition ; vitesse (écrans / s, lissée). */
  y: 0,
  target: 0,
  screens: 0,
  velocity: 0,
  /** Hauteur de composition (100svh), hauteur du canvas (100lvh), largeur (px). */
  compose: 0,
  view: 0,
  width: 0,
  /** Accroche et bouton de l'accueil : montée (px, négatif : vers le haut) et opacité. */
  heroRise: 0,
  heroFade: 1,
  /** Mot 0 = BIZARRE, puis les mots du manifeste. */
  words: Array.from({ length: WORD_COUNT }, (_, i): WordState => ({ u: 0, shift: 0, visible: i === 0 })),
  /** Formule parue (0 → 1). */
  recipe: 0,
  /** Accueil quitté (0 → 1) : lentille du liquide. Soulèvement visé de la fiole (rayons). */
  away: 0,
  lift: 0,
  stamp: -1,
  started: false,
};

interface Dom {
  hero: HTMLElement | null;
  mark: HTMLElement | null;
  heroWord: HTMLElement | null;
  /** BIZARRE de l'affiche de l'arrivée (sous le canvas, `dom/ArrivalPoster.tsx`) : même décalage. */
  posterWord: HTMLElement | null;
  spacer: HTMLElement | null;
  page: HTMLElement | null;
  probe: HTMLElement | null;
  lines: (HTMLElement | null)[];
  titles: (HTMLElement | null)[];
  recipeLine: HTMLElement | null;
  pressureLine: HTMLElement | null;
  finalTitle: HTMLElement | null;
  finalLine: HTMLElement | null;
  tunnelList: HTMLElement | null;
  /** Crédit du croiseur du demi-tour (licence CC BY-NC-SA : affiché avec lui). */
  /** Château de cartes : phrase « Construisons ensemble », carte du formulaire (repli sans WebGL). */
  castlePhrase: HTMLElement | null;
  formCard: HTMLElement | null;
}

let dom: Dom | null = null;
let touch = false;
/** Doigt posé ; dernier geste (ms) ; dernière position écrite par la résistance (px, NaN : aucune). */
let held = false;
let lastInput = Number.NEGATIVE_INFINITY;
let pushed = Number.NaN;
/** Position de la page (px) au pas précédent, après la retenue de l'éclatement ; dernière retenue (ms). */
let lastRaw = Number.NaN;
let lastHold = Number.NEGATIVE_INFINITY;
/** Mot de la fin formé depuis (ms ; NaN : pas formé). */
let formedAt = Number.NaN;
let lastKick = Number.NEGATIVE_INFINITY;
/** Écran dans le tunnel : en-tête et curseur en clair (`html[data-bz-night]`). */
let night = false;
/** Étape écrite sur le repère (timeline du manifeste). */
let markStep = -1;
/** Partie de la page où l'on est (`html[data-bz-section]`, pastille du menu du téléphone). */
let section: NavTarget | null = null;
/**
 * Défilement doux en cours (bouton « Explorer le lab », navigation) : départ, arrivée (px), début (ms), durée ;
 * `nav` : trajet de la navigation (en route, l'éclatement et le zoom ne retiennent rien).
 */
let glide: { from: number; to: number; start: number; duration: number; nav: boolean } | null = null;
function measure() {
  const r = scrollRuntime;
  r.width = window.innerWidth;
  r.compose = dom?.page?.clientHeight || window.innerHeight;
  r.view = Math.max(r.compose, dom?.probe?.clientHeight || window.innerHeight);
  r.target = window.scrollY;
}

function smoothstep(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Pas du défilement pour l'image `timestamp` (ms, horodatage du rAF) ; sans effet s'il est déjà fait. */
export function stepScroll(timestamp: number) {
  const r = scrollRuntime;
  if (!dom || timestamp === r.stamp) return;
  const dt = r.stamp < 0 ? 0 : Math.min(0.1, Math.max(0, (timestamp - r.stamp) / 1000));
  r.stamp = timestamp;
  const state = useBizarre.getState();
  const m = useBizarreTuning.getState().manifesto;
  const compose = Math.max(r.compose, 1);

  // Défilement doux : la page défile pour de vrai (sinueuse, lente au départ et à l'arrivée), puis le
  // lissage habituel ; le moindre geste l'interrompt. Trajet de la navigation : rien ne retient la page en
  // route, l'éclatement et le zoom passent à leur état final (comme au premier pas), jusqu'à l'arrivée
  const nav = glide !== null && glide.nav;
  if (glide) {
    if (glide.start < 0) glide.start = timestamp;
    const k = Math.min(1, (timestamp - glide.start) / glide.duration);
    const y = glide.from + (glide.to - glide.from) * (0.5 - 0.5 * Math.cos(Math.PI * k));
    window.scrollTo(0, y);
    r.target = y;
    if (k >= 1) glide = null;
  }

  // Résistance avant l'éclatement : arrêtée dans la zone des fêlures, la page est repoussée vers son
  // début (comme un ressort qu'on n'a pas fini de bander) ; jamais pendant un geste ni juste après
  const b = useBizarreTuning.getState().burst;
  const still = state.freeze || state.reducedMotion;
  const zone = resistZone(m);
  const zoneStart = zone.start * compose;
  const zoneEnd = zone.end * compose;
  const inZone = !still && r.started && !burstRuntime.past && r.target > zoneStart && r.target < zoneEnd;
  if (inZone && !glide && !held && b.pushBack > 0 && timestamp - lastInput > b.pushDelay * 1000) {
    const y = zoneStart + (r.target - zoneStart) * Math.exp(-b.pushBack * dt);
    if (r.target - y > 0.02) {
      window.scrollTo(0, y);
      pushed = window.scrollY;
      r.target = pushed;
    }
  }

  // Éclatement en cours : la page ne dépasse pas le début du zoom tant que le mot n'est pas lisible (le
  // tunnel ne prend pas d'avance : arrivé avant, on y entrait en voyant défiler ses mots), puis tant que le
  // défilement continue (l'élan d'un geste fait pour le liquide ne plonge pas dans le R) ; le défilement
  // vers le bas y pousse le liquide, qui se répand plus vite
  const formed = burstReleased(b);
  if (!formed) formedAt = Number.NaN;
  else if (Number.isNaN(formedAt)) formedAt = timestamp;
  // Une fois le mot lisible, l'élan du geste est retenu au plus `holdMax` s : un défilement qui continue
  // (molette qu'on tourne encore, inertie du pavé tactile) plonge ensuite dans le R (sinon : bloqué tant
  // qu'il ne s'arrêtait pas)
  const settling = formed && timestamp - lastHold < Math.max(b.holdRelease, 0) * 1000 && timestamp - formedAt < Math.max(b.holdMax, 0) * 1000;
  const bursting = !still && !nav && r.started && burstRuntime.past && (!formed || settling) && burstRuntime.hold < 0;
  if (bursting) {
    const down = Number.isNaN(lastRaw) ? 0 : Math.max(0, r.target - lastRaw) / compose;
    if (down > 0 && !formed) burstRuntime.boost = Math.min(Math.max(b.boostMax, 0), burstRuntime.boost + down * b.scrollBoost);
    const holdY = manifestoScreens(m) * compose;
    if (r.target > holdY + 0.5) {
      lastHold = timestamp;
      window.scrollTo(0, holdY);
      pushed = holdY;
      // Toucher sur certains navigateurs : le défilement programmé attend la fin du geste ; on retient
      // quand même ce qui se voit
      lastRaw = window.scrollY;
      r.target = holdY;
    } else lastRaw = r.target;
  } else lastRaw = r.target;

  // Lissage (inertie, plus visqueuse vers le bout de la zone) ; gel, mouvement réduit et première image :
  // la position tout de suite
  const instant = !r.started || still;
  const previous = r.y;
  const viscous = inZone && !nav ? 1 - Math.min(Math.max(b.drag, 0), 0.95) * smoothstep(zoneStart, zoneEnd, r.target) : 1;
  const rate = (touch ? m.smoothTouch : m.smooth) * viscous;
  r.y = instant ? r.target : r.target + (r.y - r.target) * Math.exp(-rate * dt);
  if (Math.abs(r.y - r.target) < 0.05) r.y = r.target;
  r.screens = r.y / compose;
  const speed = dt > 0 ? (r.y - previous) / compose / dt : 0;
  r.velocity = instant ? 0 : r.velocity + (speed - r.velocity) * (1 - Math.exp(-10 * dt));
  r.away = smoothstep(0.04, 0.45, r.screens);
  r.lift = Math.min(m.liftMax, Math.max(-m.liftMax, r.velocity * m.lift));

  // Mots : BIZARRE part de sa pose déjà lancé (phase `heroStart`), les suivants suivent leur trajet
  const layout = heroLayout(r.width, compose);
  const { down, up } = wordTravel(layout, r.view);
  const travel = Math.max(m.travel, 0.05);
  const first = r.words[0];
  first.u = m.heroStart + r.screens / travel;
  first.shift = wordShift(first.u, down, up, m.hold) - wordShift(m.heroStart, down, up, m.hold);
  first.visible = first.u < 1;
  // Accroche et bouton : effacés sur place en montant un peu (comme les légendes du manifeste)
  const heroPhase = r.screens / travel;
  r.heroFade = 1 - smoothstep(m.heroFadeFrom, Math.max(m.heroFadeTo, m.heroFadeFrom + 0.01), heroPhase);
  r.heroRise = -Math.min(1, heroPhase / Math.max(m.heroFadeTo, 0.01)) * m.captionRise;
  for (let i = 1; i < WORD_COUNT; i++) {
    const w = r.words[i];
    w.u = wordPhase(i, r.screens, m);
    w.shift = wordShift(w.u, down, up, m.hold);
    w.visible = Math.abs(w.u) < 1;
  }

  // Fin : pression, éclatement (avant `started` : au rechargement, déjà joué ou pas) ; chaque poussée
  // vers le bas dans la zone tend la fiole
  const pressure = pressureShare(r.screens, m);
  stepBurst(dt, pressure, r.started && !nav);
  if (inZone && !nav && r.y > previous) burstRuntime.strain = Math.min(1, burstRuntime.strain + ((r.y - previous) / compose) * b.strain);
  // Puis le zoom dans le trou du R et le tunnel, une fois le mot lisible et le portail prêt à être dessiné
  // (canvas paru : sans WebGL, rien n'attend)
  const portal = useBizarreTuning.getState().portal;
  stepPortal(dt, r.screens, m, portal, burstReleased(b), state.ready && !portalRuntime.ready, instant || nav);
  // Puis, le ballon gonflé au maximum, l'aiguille qui le crève
  const tuning = useBizarreTuning.getState();
  stepPop(dt, portalRuntime.exit >= inflatedAt(portal) - 1e-3, instant, tuning.balloon);
  // Enfin le château de cartes, une fois le mot CONTACT posé (éclatement du ballon joué en entier ; sans
  // WebGL, pas de ballon : dès le début de sa plage)
  const popped = (popRuntime.armed && popRuntime.t >= popDuration(tuning.balloon) - 1e-3) || document.documentElement.hasAttribute('data-bz-nogl');
  stepCastle(dt, r.screens - endScreens(tuning), popped, instant, tuning.castle);

  // Mot actif : coloris de la fiole, secousse et gerbe à chaque changement (pas au chargement)
  const word = activeWord(r.screens, state.word, m);
  if (word !== state.word) {
    useBizarre.setState({ word });
    if (r.started && m.kick && !state.freeze && !state.reducedMotion && timestamp - lastKick > m.kickGap * 1000) {
      kickFlask();
      lastKick = timestamp;
    }
  }
  r.started = true;

  // Repère de gauche : timeline du manifeste (étape du mot actif, puis la formule ; au-delà, la fin : il
  // s'efface)
  const step = Math.min(useBizarre.getState().word, BURST_STAGE);
  if (step !== markStep && dom.mark) {
    markStep = step;
    dom.mark.style.setProperty('--step', String(step));
  }

  // DOM : accueil (caché une fois sorti : plus de focus clavier hors de l'écran), légendes, mots du
  // repli sans WebGL
  write(dom.hero, 'transform', r.heroRise === 0 ? '' : `translate3d(0, ${r.heroRise.toFixed(2)}px, 0)`);
  write(dom.hero, 'opacity', r.heroFade >= 1 ? '' : r.heroFade.toFixed(3));
  write(dom.hero, 'visibility', r.heroFade <= 0 ? 'hidden' : '');
  write(dom.heroWord, 'transform', first.shift === 0 ? '' : `translate3d(0, ${first.shift.toFixed(2)}px, 0)`);
  write(dom.posterWord, 'transform', first.shift === 0 ? '' : `translate3d(0, ${first.shift.toFixed(2)}px, 0)`);
  // Sorti par le haut, il n'est plus dessiné par la scène : l'affiche non plus (sinon son bas, plus bas
  // que la boîte du mot, restait en haut de l'écran jusqu'à l'arrivée)
  write(dom.posterWord, 'visibility', first.visible ? '' : 'hidden');
  for (let i = 1; i < WORD_COUNT; i++) {
    const w = r.words[i];
    // Légende : monte en paraissant, immobile tant qu'elle est pleine, monte encore en partant
    const share = captionShare(w.u, w.shift, layout, m);
    const rise = (w.u < 0 ? 1 - share : share - 1) * m.captionRise;
    write(dom.lines[i - 1], 'opacity', share.toFixed(3));
    write(dom.lines[i - 1], 'transform', `translate3d(0, ${rise.toFixed(2)}px, 0)`);
    write(dom.titles[i - 1], 'transform', `translate3d(0, ${w.shift.toFixed(2)}px, 0)`);
  }

  // Formule : pastilles sous la fiole ; consigne à la place des légendes, une fois celle du dernier mot
  // partie avec lui (seconde moitié de l'apparition), jusqu'à la montée en pression
  r.recipe = recipeShare(r.screens, m);
  const pressureIn = smoothstep(0.02, 0.14, pressure);
  const line = smoothstep(0.45, 1, r.recipe) * (1 - pressureIn);
  const lineRise = r.recipe < 1 ? 1 - line : line - 1;
  write(dom.recipeLine, 'opacity', line.toFixed(3));
  write(dom.recipeLine, 'transform', `translate3d(0, ${(lineRise * m.captionRise).toFixed(2)}px, 0)`);
  // Banc d'essai (?focus=pastilles) : posées d'emblée, quel que soit le défilement
  const bench = isPillBench(state.focus);
  stepPills(dt, bench ? 1 : r.recipe, layout, r.width, compose, bench ? 0 : burstRuntime.leave);

  // Fin : alerte de la pression (partie à l'éclatement), puis le mot (repli sans WebGL) et sa légende
  const shape = burstShape(burstRuntime.t, useBizarreTuning.getState().burst.duration);
  const alert = pressureIn * shape.core;
  const alertRise = burstRuntime.t > 0 ? alert - 1 : 1 - alert;
  write(dom.pressureLine, 'opacity', alert.toFixed(3));
  write(dom.pressureLine, 'transform', `translate3d(0, ${(alertRise * m.captionRise).toFixed(2)}px, 0)`);
  // Liste des mots du tunnel (mouvement réduit, sans WebGL ; lecteurs d'écran) : remplace le mot
  // (sans WebGL, elle reste : pas de ballon ; sinon elle part au relais vers le ballon)
  const drawn = !document.documentElement.hasAttribute('data-bz-nogl');
  const handoff = portalRuntime.handoff;
  // (sans WebGL, elle part quand le château se construit, le mot aussi : la phrase et le formulaire prennent
  // leur place)
  const castleAway = smoothstep(0.1, 0.6, castleRuntime.build);
  const list = smoothstep(0.55, 1, portalRuntime.zoom) * (!drawn ? 1 - castleAway : portalRuntime.paper ? 0 : 1 - smoothstep(0, 0.6, handoff));
  const reveal = (1 - shape.core) * (1 - list) * (1 - castleAway);
  write(dom.finalTitle, 'opacity', reveal.toFixed(3));
  write(dom.finalTitle, 'visibility', reveal <= 0 ? 'hidden' : 'visible');
  const ps = portalShape(portalRuntime.zoom, portal);
  const caption = shape.caption * ps.caption;
  const captionRise = (portalRuntime.zoom > 0 ? caption - 1 : 1 - caption) * m.captionRise;
  write(dom.finalLine, 'opacity', caption.toFixed(3));
  write(dom.finalLine, 'transform', `translate3d(0, ${captionRise.toFixed(2)}px, 0)`);
  write(dom.finalLine, 'visibility', caption <= 0 ? 'hidden' : '');

  // Tunnel (dessiné : pas sans WebGL) : en-tête et curseur en clair, jusqu'à ce que la caméra sorte du col
  // (dedans, la galaxie est sombre ; mouvement réduit : à mi-relais) ; liste des mots en fondu
  const inside = state.reducedMotion ? handoff < 0.5 : portalRuntime.walk < BALLOON_WALK.out;
  const dark = ps.night && inside && drawn;
  if (dark !== night) {
    night = dark;
    document.documentElement.toggleAttribute('data-bz-night', night);
  }
  write(dom.tunnelList, 'opacity', list.toFixed(3));
  write(dom.tunnelList, 'visibility', list <= 0 ? 'hidden' : 'visible');
  writeSection(r.screens, m, portal);

  // Château de cartes : la phrase paraît quand il est presque fini (en montant, comme les légendes) ; sans
  // WebGL, la carte du formulaire paraît d'elle-même (sinon le canvas la pose sur la carte 3D)
  const castle = castleRuntime;
  const phrase = smoothstep(0.7, 1, castle.build);
  write(dom.castlePhrase, 'opacity', phrase.toFixed(3));
  write(dom.castlePhrase, 'transform', `translate3d(0, ${((1 - phrase) * m.captionRise).toFixed(2)}px, 0)`);
  write(dom.castlePhrase, 'visibility', phrase <= 0 ? 'hidden' : 'visible');
  if (!drawn) {
    const card = castle.form ? 1 : 0;
    castle.shown = card;
    write(dom.formCard, 'opacity', String(card));
    write(dom.formCard, 'visibility', card <= 0 ? 'hidden' : 'visible');
    write(dom.formCard, 'pointerEvents', card <= 0 ? 'none' : 'auto');
  }
}

/**
 * Partie où l'on est (2026-12-27, demandé : la pastille du menu du téléphone devant la partie en cours) : WORK
 * jusqu'à la plongée dans le R (accueil, manifeste, formule, EURÊKA), AGENCE à mi-plongée (tunnel, sortie par le
 * ballon), CONTACT dès que le ballon est gonflé au maximum (l'aiguille le crève, les cartes forment CONTACT, puis
 * le château et le formulaire). Écrite seulement quand elle change : `html[data-bz-section]` (CSS) et
 * `aria-current` sur le lien du menu.
 */
function writeSection(screens: number, m: BizarreTuning['manifesto'], portal: BizarreTuning['portal']) {
  const zoom = Math.max(portal.zoomSpan, 0.05);
  const tunnel = manifestoScreens(m) + zoom;
  const next: NavTarget =
    screens >= tunnel + Math.max(portal.tunnelSpan, 0) + inflatedAt(portal) - 1e-3 ? 'contact' : screens >= tunnel - zoom * 0.5 ? 'agence' : 'work';
  if (next === section) return;
  section = next;
  document.documentElement.setAttribute('data-bz-section', next);
  for (const link of document.querySelectorAll<HTMLElement>('.bz-menu__link[data-target]')) {
    if (link.dataset.target === next) link.setAttribute('aria-current', 'location');
    else link.removeAttribute('aria-current');
  }
}

/** Remesure l'écran (le canvas l'appelle avant de tracer ce qui dépend de la composition). */
export function measureScroll() {
  if (dom) measure();
}

/**
 * Défilement doux jusqu'au mot `i` posé (bouton « Explorer le lab » : CRÉATIF ; le coloris de la fiole
 * suit, avec sa secousse). Gel, mouvement réduit : saut direct.
 */
export function glideToWord(i: number) {
  if (!dom) return;
  const state = useBizarre.getState();
  const m = useBizarreTuning.getState().manifesto;
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const to = Math.min(max, Math.round(wordCenter(i, m) * Math.max(scrollRuntime.compose, 1)));
  if (state.freeze || state.reducedMotion || m.glide <= 0) {
    glide = null;
    window.scrollTo(0, to);
    return;
  }
  glide = { from: window.scrollY, to, start: -1, duration: m.glide * 1000, nav: false };
}

export type NavTarget = 'work' | 'agence' | 'contact';

/**
 * Défilement doux d'un lien de la navigation : WORK, en haut du manifeste (CRÉATIF posé, comme « Explorer
 * le lab ») ; AGENCE, au début du tunnel (zoom dans le R fini) ; CONTACT, au bas de la sortie du ballon
 * (l'aiguille le crève à l'arrivée, les cartes forment CONTACT). La page défile pour de vrai : tout ce qui est
 * entre les deux passe. Gel, mouvement réduit : saut direct.
 */
export function glideToSection(target: NavTarget) {
  if (!dom) return;
  const state = useBizarre.getState();
  const tuning = useBizarreTuning.getState();
  const m = tuning.manifesto;
  const compose = Math.max(scrollRuntime.compose, 1);
  const screens =
    target === 'work' ? wordCenter(1, m) : target === 'agence' ? manifestoScreens(m) + Math.max(tuning.portal.zoomSpan, 0.05) : endScreens(tuning);
  const max = document.documentElement.scrollHeight - window.innerHeight;
  const to = Math.max(0, Math.min(max, Math.round(screens * compose)));
  if (state.freeze || state.reducedMotion) {
    glide = null;
    window.scrollTo(0, to);
    return;
  }
  const distance = Math.abs(to - window.scrollY) / compose;
  if (distance < 0.01) return;
  const seconds = Math.min(Math.max(m.navMax, 0.3), Math.max(m.navBase, 0.1) + distance * Math.max(m.navPerScreen, 0));
  glide = { from: window.scrollY, to, start: -1, duration: seconds * 1000, nav: true };
}

/** Hauteur de la composition (100svh) pour le canvas ; avant le branchement : celle du canvas. */
export function composeHeight(canvasHeight: number) {
  return scrollRuntime.compose > 0 ? scrollRuntime.compose : canvasHeight;
}

/** Branche le défilement sur le DOM de la page (BizarreClient) : écouteurs, boucle d'images. */
export function attachScroll() {
  const words = [...document.querySelectorAll<HTMLElement>('[data-bz-word]')];
  dom = {
    hero: document.querySelector<HTMLElement>('.bz-hero'),
    mark: document.querySelector<HTMLElement>('.bz-mark'),
    heroWord: document.querySelector<HTMLElement>('.bz-hero-word'),
    posterWord: document.querySelector<HTMLElement>('.bz-poster__word'),
    spacer: document.querySelector<HTMLElement>('.bz-scroll'),
    page: document.querySelector<HTMLElement>('.bz-page'),
    probe: document.querySelector<HTMLElement>('.bz-lvh'),
    lines: MANIFESTO_WORDS.map((_, i) => words[i]?.querySelector<HTMLElement>('.bz-word__line') ?? null),
    titles: MANIFESTO_WORDS.map((_, i) => words[i]?.querySelector<HTMLElement>('.bz-word__title') ?? null),
    recipeLine: document.querySelector<HTMLElement>('.bz-recipe__line'),
    pressureLine: document.querySelector<HTMLElement>('.bz-burst__pressure'),
    finalTitle: document.querySelector<HTMLElement>('.bz-final__title'),
    finalLine: document.querySelector<HTMLElement>('.bz-final__line'),
    tunnelList: document.querySelector<HTMLElement>('.bz-tunnel__list'),
    castlePhrase: document.querySelector<HTMLElement>('.bz-contact__phrase'),
    formCard: document.querySelector<HTMLElement>('.bz-cardform'),
  };
  const r = scrollRuntime;
  r.stamp = -1;
  r.started = false;
  measure();

  // Longueur de la page selon les réglages (Leva en ?debug)
  const setLength = () => {
    const screens = 1 + pageScreens(useBizarreTuning.getState());
    dom?.spacer?.style.setProperty('--bz-screens', screens.toFixed(3));
  };
  setLength();
  const unsubscribe = useBizarreTuning.subscribe((s, prev) => {
    if (s.manifesto !== prev.manifesto || s.portal !== prev.portal || s.castle !== prev.castle) setLength();
  });

  // Défilement qui ne vient pas de la résistance (inertie du toucher, barre, molette) : un geste
  const onScroll = () => {
    if (!(Math.abs(window.scrollY - pushed) < 1.5)) lastInput = performance.now();
    pushed = Number.NaN;
    r.target = window.scrollY;
  };
  // Tout geste reprend la main sur le défilement doux
  const onPointer = (event: PointerEvent) => {
    touch = event.pointerType !== 'mouse';
    lastInput = performance.now();
    glide = null;
  };
  const onWheel = () => {
    touch = false;
    lastInput = performance.now();
    glide = null;
  };
  const onGesture = () => {
    lastInput = performance.now();
    glide = null;
  };
  const onTouchStart = () => {
    held = true;
    onGesture();
  };
  const onTouchEnd = (event: TouchEvent) => {
    held = event.touches.length > 0;
    lastInput = performance.now();
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('pointerdown', onPointer, { passive: true });
  window.addEventListener('wheel', onWheel, { passive: true });
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('touchcancel', onTouchEnd, { passive: true });
  window.addEventListener('keydown', onGesture);

  // Premier pas tout de suite : position restaurée au rechargement, mot et coloris avant la première image ;
  // transitions du repère une fois cette étape dessinée (pas de déroulé au rechargement)
  markStep = -1;
  stepScroll(performance.now());
  // Rechargée loin du haut : l'accueil, BIZARRE et le repère étaient cachés jusqu'à ce premier pas
  // (`data-bz-deep`, script d'amorçage) ; position gardée pour le prochain rechargement
  document.documentElement.removeAttribute('data-bz-deep');
  const onHide = () => {
    try {
      sessionStorage.setItem(SCROLL_KEY, (window.scrollY / Math.max(r.compose, 1)).toFixed(3));
    } catch {}
  };
  window.addEventListener('pagehide', onHide);
  let live = requestAnimationFrame(() => {
    live = requestAnimationFrame(() => dom?.mark?.classList.add('is-live'));
  });
  let frame = 0;
  const loop = (timestamp: number) => {
    stepScroll(timestamp);
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  if (process.env.NODE_ENV !== 'production') Object.assign(window, { __bizarreScroll: scrollRuntime, __bizarreBurst: burstRuntime, __bizarrePortal: portalRuntime, __bizarrePills: pillRuntime, __bizarreCastle: castleRuntime, __bizarreTuning: useBizarreTuning });

  return () => {
    cancelAnimationFrame(frame);
    cancelAnimationFrame(live);
    dom?.mark?.classList.remove('is-live');
    unsubscribe();
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', measure);
    window.removeEventListener('pointerdown', onPointer);
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('touchstart', onTouchStart);
    window.removeEventListener('touchend', onTouchEnd);
    window.removeEventListener('touchcancel', onTouchEnd);
    window.removeEventListener('keydown', onGesture);
    glide = null;
    held = false;
    pushed = Number.NaN;
    lastRaw = Number.NaN;
    lastHold = Number.NEGATIVE_INFINITY;
    formedAt = Number.NaN;
    night = false;
    document.documentElement.removeAttribute('data-bz-night');
    section = null;
    document.documentElement.removeAttribute('data-bz-section');
    dom = null;
  };
}
