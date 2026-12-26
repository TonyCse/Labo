import * as THREE from 'three';
import { seededRandom } from '@/lib/math';
import { TUNNEL_WORDS } from '../config';
import { writeStyle as write } from '../domWrite';
import { pathPoint, smoothstep, tunnelView, type TunnelTuning } from './path';

// Grands mots du tunnel de la fin (DOM, `dom/Tunnel.tsx`), comme ceux de l'accueil : nés au loin en
// vapeur (graisse fine, floue, translucide), condensés lettre par lettre dans un ordre tiré au sort
// jusqu'à la graisse maximale, grandis par la perspective, puis traversés par la caméra (flou, fondu).
// La condensation de l'accueil est une chronologie GSAP ; ici les mêmes courbes, écrites seulement quand
// elles changent (pas de GSAP dans /bizarre). Un mot déjà paru garde sa couche (caché par l'opacité seule) :
// sinon, en remontant, il réapparaît tout près de la caméra et sa couche, immense, se rastérise d'un coup
// (50 à 80 ms). Chauffe au chargement (`warm`) : la première apparition faisait compiler au GPU de Chrome
// (Graphite) les pipelines des mots flous en 3D, 30 à 80 ms par image. Lignes figées sur l'état condensé
// (`lockLines`) : l'espacement de la vapeur faisait passer RÉSEAUX SOCIAUX à la ligne en pleine
// condensation (couche redimensionnée puis rastérisée : 80 ms).

/** Graisses extrêmes d'Unbounded (police variable) : vapeur → condensé. */
const VAPOR = 200;
const SOLID = 900;
/** Part de la condensation pendant laquelle les lettres démarrent l'une après l'autre. */
const SPAN = 0.62;

interface WordDom {
  el: HTMLElement;
  text: HTMLElement | null;
  chars: HTMLElement[];
  /** Rang de chaque lettre dans l'ordre de condensation. */
  rank: number[];
  note: HTMLElement | null;
  condense: number;
  shown: boolean;
}

let words: WordDom[] = [];

/** Chauffe en cours : image courante du balayage (-1 : aucune). */
let warmFrame = -1;
let warmRaf = 0;
/** Image d'amorce de la chauffe jouée (mots minuscules, cf. `warm`). */
let seeded = false;
/** Images du balayage : condensation à petite échelle, puis traversée (grandi et flou). */
const WARM_FRAMES = 40;

/** Branche les mots du DOM (une fois le canvas monté) ; renvoie de quoi les débrancher. */
export function attachTunnelWords() {
  const elements = [...document.querySelectorAll<HTMLElement>('[data-bz-tunnel-word]')];
  words = elements.map((el, i) => {
    const chars = [...el.querySelectorAll<HTMLElement>('.bz-tunnel__char')];
    const random = seededRandom(17 + i * 31);
    const keys = chars.map((_, j) => ({ j, key: random() })).sort((a, b) => a.key - b.key);
    const rank = new Array<number>(chars.length);
    keys.forEach(({ j }, r) => {
      rank[j] = r;
    });
    return { el, text: el.querySelector<HTMLElement>('.bz-tunnel__text'), chars, rank, note: el.querySelector<HTMLElement>('.bz-tunnel__note'), condense: -1, shown: true };
  });
  let cancelled = false;
  const relock = () => words.forEach(lockLines);
  relock();
  window.addEventListener('resize', relock);
  document.fonts
    .load('900 1em "Unbounded Variable"')
    .catch(() => undefined)
    .then(() => {
      if (cancelled) return;
      relock();
      if (warmFrame >= 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      warmFrame = 0;
      words[0]?.el.parentElement?.classList.add('is-warm');
      warmRaf = requestAnimationFrame(warm);
    });
  return () => {
    cancelled = true;
    window.removeEventListener('resize', relock);
    stopWarm();
    hideTunnelWords();
    words = [];
  };
}

/**
 * Une image de la chauffe : tous les mots au centre, à 0,4 % d'opacité et aux couleurs du papier (`is-warm`,
 * lueurs comprises : à 1 % et dans leurs couleurs, les dix mots superposés se voyaient), dans les états qu'ils
 * prendront (condensation, perspective, grandissement, flou). Mêmes tracés, mêmes pipelines. Image d'amorce
 * (`seeded`) : les mots minuscules. Un texte ne compte pour le LCP qu'à sa première image, à la taille qu'il y
 * a : à leur taille, invisibles, ils devenaient le plus grand élément de la page, peint une à deux secondes
 * après le reste (LCP de Lighthouse à 1,3 à 2,6 s au lieu de 0,4).
 */
function warm() {
  const seed = !seeded;
  seeded = true;
  const k = warmFrame / (WARM_FRAMES - 1);
  const half = Math.min(1, k * 2);
  const cross = Math.max(0, k * 2 - 1);
  const scale = seed ? 0.01 : k < 0.5 ? THREE.MathUtils.lerp(0.55, 1, half) : 4.6 ** cross;
  const blur = 14 * cross;
  for (const w of words) {
    w.shown = true;
    condense(w, half);
    // Amorce : la légende aussi (sinon peinte pour la première fois plus tard, grande), recalculée ensuite
    if (seed) {
      write(w.note, 'opacity', '1');
      w.condense = -1;
    }
    write(w.el, 'visibility', 'visible');
    write(w.el, 'opacity', '0.004');
    write(
      w.el,
      'transform',
      `translate3d(${(window.innerWidth / 2).toFixed(1)}px, ${(window.innerHeight / 2).toFixed(1)}px, 0) translate(-50%, -50%) rotateX(${(4 - 8 * k).toFixed(2)}deg) rotateY(${(6 - 12 * k).toFixed(2)}deg) scale(${scale.toFixed(3)})`,
    );
    write(w.el, 'filter', blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : '');
  }
  if (!seed) warmFrame++;
  if (warmFrame < WARM_FRAMES) warmRaf = requestAnimationFrame(warm);
  else stopWarm();
}

function stopWarm() {
  cancelAnimationFrame(warmRaf);
  if (warmFrame >= 0 && warmFrame < WARM_FRAMES + 1) {
    warmFrame = WARM_FRAMES + 1;
    for (const w of words) hide(w);
    words[0]?.el.parentElement?.classList.remove('is-warm');
  }
}

/**
 * Lignes du mot figées sur son état condensé (graisse 900, espacement serré) : sur une ligne s'il y tient
 * (`is-line`, la vapeur plus large déborde des deux côtés), sinon une partie par ligne (`is-stacked`).
 */
function lockLines(w: WordDom) {
  const text = w.text;
  if (!text) return;
  text.classList.remove('is-line', 'is-stacked');
  const spacing = text.style.letterSpacing;
  const weights = w.chars.map((char) => char.style.fontVariationSettings);
  text.style.letterSpacing = '-0.035em';
  for (const char of w.chars) char.style.fontVariationSettings = "'wght' 900";
  const wrapped = text.offsetHeight;
  text.style.whiteSpace = 'nowrap';
  const single = text.offsetHeight;
  text.style.whiteSpace = '';
  text.style.letterSpacing = spacing;
  w.chars.forEach((char, j) => {
    char.style.fontVariationSettings = weights[j];
  });
  text.classList.add(wrapped <= single + 1 ? 'is-line' : 'is-stacked');
}

const easeInOut = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);
const easeOut = (k: number) => 1 - (1 - k) * (1 - k);

/** Condensation d'un mot (0 vapeur → 1 condensé). */
function condense(w: WordDom, c: number) {
  if (Math.abs(w.condense - c) < 0.001) return;
  w.condense = c;
  write(w.text, 'letterSpacing', `${THREE.MathUtils.lerp(0.34, -0.035, easeOut(c)).toFixed(4)}em`);
  const step = w.chars.length > 1 ? SPAN / (w.chars.length - 1) : 0;
  w.chars.forEach((char, j) => {
    const e = easeInOut(Math.min(1, Math.max(0, (c - w.rank[j] * step) / (1 - SPAN))));
    write(char, 'fontVariationSettings', `'wght' ${Math.round(VAPOR + (SOLID - VAPOR) * e)}`);
    write(char, 'opacity', e >= 1 ? '' : (0.5 + 0.5 * e).toFixed(3));
    write(char, 'filter', e >= 1 ? '' : `blur(${(7 * (1 - e)).toFixed(2)}px)`);
    write(char, 'transform', e >= 1 ? '' : `translateY(${(8 * (1 - e)).toFixed(2)}%)`);
  });
  const k = easeOut(Math.min(1, Math.max(0, (c - 0.75) / 0.25)));
  write(w.note, 'opacity', k.toFixed(3));
  write(w.note, 'transform', `translate3d(0, ${(10 * (1 - k)).toFixed(2)}px, 0)`);
}

function hide(w: WordDom) {
  if (!w.shown) return;
  w.shown = false;
  write(w.el, 'opacity', '0');
}

export function hideTunnelWords() {
  if (warmFrame >= 0 && warmFrame < WARM_FRAMES) return;
  for (const w of words) hide(w);
}

const anchor = new THREE.Vector3();

/**
 * Place les mots pour la caméra du tunnel (`camera`, écran `width` × `height` px) ; `visible` : part du
 * tunnel à l'écran (0 pendant le zoom). Mouvement réduit : cachés (la liste du DOM les montre).
 */
export function placeTunnelWords(camera: THREE.PerspectiveCamera, width: number, height: number, visible: number, t: TunnelTuning) {
  if (warmFrame >= 0 && warmFrame < WARM_FRAMES) stopWarm();
  TUNNEL_WORDS.forEach((word, i) => {
    const w = words[i];
    if (!w) return;
    const s = word.at * t.travel;
    const d = s - tunnelView.s;
    const opacity = visible * smoothstep(d, t.wordsGone, t.wordsFade) * (1 - smoothstep(d, t.wordsBorn - 0.5, t.wordsBorn));
    if (opacity < 0.01 || d <= 0) {
      hide(w);
      return;
    }
    condense(w, 1 - smoothstep(d, t.wordsRest, t.wordsBorn));
    pathPoint(s, t, anchor).applyMatrix4(camera.matrixWorldInverse);
    if (anchor.z > -0.05) {
      hide(w);
      return;
    }
    anchor.applyMatrix4(camera.projectionMatrix);
    const cx = width / 2;
    const cy = height / 2;
    const x = THREE.MathUtils.lerp(cx + (anchor.x * width) / 2, cx, t.wordsCenter);
    const y = THREE.MathUtils.lerp(cy - (anchor.y * height) / 2, cy, t.wordsCenter);
    const scale = t.wordsRest / d;
    const blur = (1 - smoothstep(d, t.wordsGone, t.wordsFade)) * 14;
    const tiltY = ((x - cx) / width) * 24;
    const tiltX = (-(y - cy) / height) * 18;
    w.shown = true;
    write(w.el, 'visibility', 'visible');
    write(w.el, 'opacity', opacity.toFixed(3));
    write(
      w.el,
      'transform',
      `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
    );
    write(w.el, 'filter', blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : '');
  });
}
