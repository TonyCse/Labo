import { BZ_QUALITY, FLASK_BALL, PAGE_BG, REF, WORD, type BizarreTuning } from '../config';
import { HALFTONE_ALPHABET, HALFTONE_MAPS, HALFTONE_OFFSET, HALFTONE_PITCH } from '../halftone.constants';
import { BALL_ABOVE_BASELINE, LIP_ABOVE_BALL, PORTRAIT, PORTRAIT_RATIO } from '../layout';

// Affiche de l'arrivée (`ArrivalPoster`) : la trame du fond et BIZARRE au repos (t = 0), tracés en 2D.
// `paintArrival` ne dépend de rien hors d'elle-même (ni import, ni constante du module : tout arrive par
// `spec`) : sérialisée (`toString`) dans un script en ligne (`arrivalScript`, posé par BizarrePage juste
// après l'affiche), elle la trace pendant l'analyse du HTML, avant le premier rendu (le mot dès que sa
// police est là) ; ArrivalPoster l'appelle ensuite (redimensionnement, police arrivée après l'hydratation),
// sans retracer ce qui l'est déjà. Elle recopie la composition de `heroLayout` / `clusterAnchors`
// (layout.ts), la trame de `backgroundColor` (canvas/backgroundGlsl.ts, sans traînée) et la première bande
// de `drawWordAtlas` (canvas/wordTexture.ts), le niveau de qualité de `detectQualityTier` (lib/quality.ts)
// pour la résolution : les garder alignés (ArrivalPoster compare la composition en dev).

export interface ArrivalSpec {
  ref: { width: number; height: number };
  box: { left: number; right: number; capTop: number; baseline: number };
  ball: { x: number; y: number; radius: number };
  portrait: typeof PORTRAIT & { ratio: number; lip: number };
  ballAboveBaseline: number;
  /** Bornes du rapport de pixels du canvas, par niveau de qualité. */
  dpr: { high: readonly [number, number]; medium: readonly [number, number]; low: readonly [number, number] };
  dots: Pick<BizarreTuning['dots'], 'pitch' | 'offsetX' | 'offsetY' | 'baseRadius' | 'baseColor' | 'inkColor'>;
  clusters: Pick<BizarreTuning['clusters'], 'dotScale' | 'size' | 'minScale'>;
  halftone: {
    pitch: number;
    offset: readonly [number, number];
    alphabet: string;
    maps: ReadonlyArray<{ col: number; row: number; x: number; y: number; rows: readonly string[] }>;
  };
  word: {
    text: string;
    family: string;
    weight: number;
    tracking: number;
    fit: 'box' | 'width';
    fade: ReadonlyArray<readonly [number, number]>;
    ink: string;
    paper: string;
    maxDpr: number;
  };
  /**
   * Mode sombre (`html[data-bz-dark]`, posé par le script d'amorçage) : papier (fond de `<html>` sous la trame),
   * points de base, points des amas, encre du mot (`dark` des réglages, comme DotField et `wordTone`).
   */
  dark: Pick<BizarreTuning['dark'], 'paper' | 'base' | 'ink' | 'word'>;
}

/** Réglages de l'affiche (ceux du fond et du mot ; `tuning` : réglages vivants, sinon ceux par défaut). */
export function arrivalSpec(tuning: Pick<BizarreTuning, 'dots' | 'clusters' | 'dark'>): ArrivalSpec {
  const { dots, clusters, dark } = tuning;
  return {
    ref: { width: REF.width, height: REF.height },
    box: { ...WORD.box },
    ball: { x: FLASK_BALL.x, y: FLASK_BALL.y, radius: FLASK_BALL.radius },
    portrait: { ...PORTRAIT, ratio: PORTRAIT_RATIO, lip: LIP_ABOVE_BALL },
    ballAboveBaseline: BALL_ABOVE_BASELINE,
    dpr: { high: BZ_QUALITY.high.dpr, medium: BZ_QUALITY.medium.dpr, low: BZ_QUALITY.low.dpr },
    dots: {
      pitch: dots.pitch,
      offsetX: dots.offsetX,
      offsetY: dots.offsetY,
      baseRadius: dots.baseRadius,
      baseColor: dots.baseColor,
      inkColor: dots.inkColor,
    },
    clusters: { dotScale: clusters.dotScale, size: clusters.size, minScale: clusters.minScale },
    halftone: { pitch: HALFTONE_PITCH, offset: HALFTONE_OFFSET, alphabet: HALFTONE_ALPHABET, maps: HALFTONE_MAPS },
    word: {
      text: WORD.text,
      family: WORD.family,
      weight: WORD.weight,
      tracking: WORD.tracking,
      fit: WORD.fit,
      fade: WORD.fade,
      ink: WORD.ink,
      paper: PAGE_BG,
      maxDpr: WORD.maxDpr,
    },
    dark: { paper: dark.paper, base: dark.base, ink: dark.ink, word: dark.word },
  };
}

/** Ce que l'affiche a posé (comparé en dev à `heroLayout` / `clusterAnchors`). */
export interface ArrivalPainted {
  width: number;
  compose: number;
  layout: { portrait: boolean; baseline: number; wordLeft: number; wordWidth: number; capHeight: number; flask: { x: number; y: number; radius: number } };
  anchors: { x: number; y: number }[];
  scale: number;
}

type PosterRoot = HTMLElement & { bzDots?: string; bzWord?: string };

/**
 * Trace l'affiche dans `root` (`.bz-poster`) : la trame, et le mot si `withWord` (sa police chargée).
 * Ne retrace pas ce qui l'est déjà à la même taille. AUCUNE référence hors de la fonction (cf. en-tête).
 */
export function paintArrival(spec: ArrivalSpec, root: HTMLElement, withWord: boolean): ArrivalPainted | null {
  const el = root as PosterRoot;
  const dotCanvas = el.querySelector<HTMLCanvasElement>('.bz-poster__dots');
  const wordCanvas = el.querySelector<HTMLCanvasElement>('.bz-poster__word canvas');
  const probe = el.querySelector<HTMLElement>('.bz-poster__svh');
  const rect = el.getBoundingClientRect();
  const width = rect.width;
  const height = rect.height;
  const compose = (probe && probe.getBoundingClientRect().height) || window.innerHeight;
  if (!dotCanvas || !wordCanvas || width < 1 || height < 1 || compose < 1) return null;

  // Rapport de pixels du canvas de la scène (niveau de qualité détecté, bornes `dpr`) : même netteté
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ?? 8;
  const cores = nav.hardwareConcurrency ?? 8;
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const small = Math.min(window.screen.width, window.screen.height) < 820;
  const bounds = memory <= 3 || cores <= 4 ? spec.dpr.low : coarse || small ? spec.dpr.medium : spec.dpr.high;
  const dpr = Math.min(bounds[1], Math.max(bounds[0], window.devicePixelRatio || 1));

  // Composition (`heroLayout`)
  const { ref, box, ball, portrait: P } = spec;
  const sx = width / ref.width;
  const sy = compose / ref.height;
  const portrait = width / Math.max(compose, 1) <= P.ratio;
  const refWordWidth = box.right - box.left;
  const wordWidth = refWordWidth * sx;
  const capHeight = wordWidth * ((box.baseline - box.capTop) / refWordWidth);
  let radius: number;
  let baseline: number;
  let ballY: number;
  if (portrait) {
    radius = Math.min(width * P.flaskWidth, (compose - P.header - P.bottom - P.buttonGap - P.buttonHalf) / (P.lip + 1 + P.taglineGap));
    const below = P.taglineGap * radius + P.buttonGap + P.buttonHalf;
    ballY = (P.header + compose - P.bottom) / 2 + ((P.lip - 1) * radius - below) / 2;
    baseline = ballY + P.capTop * radius + capHeight;
  } else {
    radius = ball.radius * Math.max(Math.min(sx, sy), sy * 0.45);
    baseline = box.baseline * sy;
    ballY = baseline - spec.ballAboveBaseline * radius;
  }
  const layout = { portrait, baseline, wordLeft: box.left * sx, wordWidth, capHeight, flask: { x: ball.x * sx, y: ballY, radius } };

  // Centres des amas (`clusterAnchors`)
  const { dots, clusters, halftone: H } = spec;
  const maps = H.maps;
  const scale = Math.min(1.6, Math.max(clusters.minScale, Math.min(sx, sy))) * clusters.size;
  let anchors: { x: number; y: number }[];
  if (!portrait) {
    anchors = maps.map((map) => ({ x: map.x * sx, y: map.y * sy }));
  } else {
    const halfHeight = (i: number) => (maps[i].rows.length * H.pitch * scale) / 2;
    const buttonBottom = ballY + radius * (1 + P.taglineGap) + P.buttonGap + P.buttonHalf + 11;
    anchors = [
      { x: width * 0.27, y: P.header + halfHeight(0) + 8 },
      { x: (layout.flask.x - radius) / 2, y: ballY - radius * 0.35 },
      { x: (layout.flask.x + radius + width) / 2, y: ballY - radius * 0.6 },
      { x: width * 0.8, y: Math.min(compose - halfHeight(3), (buttonBottom + compose) / 2) },
    ];
  }
  const painted = { width, compose, layout, anchors, scale };
  // Mode sombre : teintes de nuit (le papier est le fond de <html>, sous la trame)
  const dark = document.documentElement.hasAttribute('data-bz-dark');

  const hex = (color: string) => {
    const n = Number.parseInt(color.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const smoothstep = (a: number, b: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };

  // Trame (`backgroundColor` à t = 0) : grille du fond, carte des amas lue comme sa texture (bilinéaire,
  // bords répétés), disques à énergie conservée sous le pixel
  const dotsKey = [width, height, compose, dpr, dark, JSON.stringify(dots), JSON.stringify(clusters)].join('|');
  if (el.bzDots !== dotsKey) {
    el.bzDots = dotsKey;
    const cols = Math.ceil((ref.width - H.offset[0]) / H.pitch) + 2;
    const rows = Math.ceil((ref.height - H.offset[1]) / H.pitch) + 2;
    const data = new Float32Array(cols * rows);
    for (const map of maps) {
      map.rows.forEach((line, j) => {
        for (let i = 0; i < line.length; i++) data[(map.row + j) * cols + map.col + i] = H.alphabet.indexOf(line[i]) / 10;
      });
    }
    const at = (x: number, y: number) => data[Math.min(rows - 1, Math.max(0, y)) * cols + Math.min(cols - 1, Math.max(0, x))];
    const sample = (gx: number, gy: number) => {
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const fx = gx - x0;
      const fy = gy - y0;
      const top = at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx;
      const bottom = at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx;
      return top * (1 - fy) + bottom * fy;
    };
    // Cadres des amas dans la maquette (`CLUSTER_BOXES` du fond)
    const boxes = maps.map((map) => [
      H.offset[0] + (map.col - 0.5) * H.pitch,
      H.offset[1] + (map.row - 0.5) * H.pitch,
      H.offset[0] + (map.col + map.rows[0].length - 0.5) * H.pitch,
      H.offset[1] + (map.row + map.rows.length - 0.5) * H.pitch,
    ]);

    dotCanvas.width = Math.max(1, Math.round(width * dpr));
    dotCanvas.height = Math.max(1, Math.round(height * dpr));
    // Canvas logiciel (`willReadFrequently`) : un canvas accéléré attend le processus GPU à sa création, et
    // pendant l'analyse du HTML tout le premier rendu avec lui (0,5 à 0,9 s s'il compile encore les
    // shaders de la page précédente)
    const ctx = dotCanvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.setTransform(dotCanvas.width / width, 0, 0, dotCanvas.height / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const base = hex(dark ? spec.dark.base : dots.baseColor);
      const ink = hex(dark ? spec.dark.ink : dots.inkColor);
      // Disque antialiasé : sous la taille d'un pixel, agrandi et éclairci (énergie conservée)
      const aa = 1 / dpr;
      const disc = (x: number, y: number, r: number) => {
        const shown = Math.max(r, 0.75 * aa);
        ctx.moveTo(x + shown, y);
        ctx.arc(x, y, shown, 0, Math.PI * 2);
        return Math.min(1, (r * r) / (shown * shown));
      };
      const pitch = dots.pitch;
      const i0 = Math.floor(-dots.offsetX / pitch) - 1;
      const i1 = Math.ceil((width - dots.offsetX) / pitch) + 1;
      const j0 = Math.floor(-dots.offsetY / pitch) - 1;
      const j1 = Math.ceil((height - dots.offsetY) / pitch) + 1;
      // Points de base (tous pareils) en un seul tracé ; points des amas un par un
      let baseAlpha = 1;
      ctx.beginPath();
      const inked: number[] = [];
      for (let j = j0; j <= j1; j++) {
        const y = dots.offsetY + j * pitch;
        for (let i = i0; i <= i1; i++) {
          const x = dots.offsetX + i * pitch;
          let h = 0;
          for (let k = 0; k < maps.length; k++) {
            const rx = maps[k].x + (x - anchors[k].x) / scale;
            const ry = maps[k].y + (y - anchors[k].y) / scale;
            const b = boxes[k];
            if (rx < b[0] || ry < b[1] || rx > b[2] || ry > b[3]) continue;
            const r = sample((rx - H.offset[0]) / H.pitch, (ry - H.offset[1]) / H.pitch);
            if (r > 0) h = Math.max(h, r);
          }
          if (smoothstep(0.15, 0.5, h) > 0) inked.push(x, y, h);
          else baseAlpha = disc(x, y, dots.baseRadius);
        }
      }
      ctx.globalAlpha = baseAlpha;
      ctx.fillStyle = `rgb(${base[0]}, ${base[1]}, ${base[2]})`;
      ctx.fill();
      for (let n = 0; n < inked.length; n += 3) {
        const h = inked[n + 2];
        const k = smoothstep(0.15, 0.5, h);
        const r = dots.baseRadius + (h * clusters.dotScale - dots.baseRadius) * k;
        ctx.beginPath();
        ctx.globalAlpha = disc(inked[n], inked[n + 1], r);
        ctx.fillStyle = `rgb(${Math.round(base[0] + (ink[0] - base[0]) * k)}, ${Math.round(base[1] + (ink[1] - base[1]) * k)}, ${Math.round(base[2] + (ink[2] - base[2]) * k)})`;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  // BIZARRE : la première bande de l'atlas des mots (même corps, étirement, dégradé, résolution)
  const W = spec.word;
  const res0 = Math.min(dpr, W.maxDpr);
  const wordKey = [width, compose, res0, dark].join('|');
  if (withWord && el.bzWord !== wordKey) {
    const ctx = wordCanvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      el.bzWord = wordKey;
      ctx.font = `${W.weight} 100px ${W.family}`;
      ctx.letterSpacing = `${W.tracking * 100}px`;
      const m = ctx.measureText(W.text);
      const k = wordWidth / (m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
      const capAscent = m.actualBoundingBoxAscent * k;
      const stretch = (W.fit === 'box' ? capHeight : capAscent) / capAscent;
      const size = 100 * k;
      const ascent = m.actualBoundingBoxAscent * k;
      const descent = Math.max(0, m.actualBoundingBoxDescent * k);
      const pad = Math.ceil(4 + size * 0.02);
      const cssWidth = wordWidth + 2 * pad;
      const cssHeight = (ascent + descent) * stretch + 2 * pad;
      // Atlas de 8192 texels au plus, écart de 4 sous la bande
      const res = Math.min(res0, (8192 - 2) / cssWidth, (8192 - 4) / cssHeight);
      wordCanvas.width = Math.ceil(cssWidth * res);
      wordCanvas.height = Math.ceil(cssHeight * res);
      // Redimensionner remet le contexte à zéro : police et transformation après
      ctx.setTransform(res, 0, 0, res * stretch, 0, 0);
      ctx.font = `${W.weight} ${size}px ${W.family}`;
      ctx.letterSpacing = `${W.tracking * size}px`;
      ctx.textBaseline = 'alphabetic';
      const line = pad / stretch + ascent;
      const gradient = ctx.createLinearGradient(0, line - capAscent, 0, line);
      const a = hex(dark ? spec.dark.word : W.ink);
      const b = hex(dark ? spec.dark.paper : W.paper);
      for (const [stop, alpha] of W.fade) {
        const c = [0, 1, 2].map((n) => Math.round(b[n] * (1 - alpha) + a[n] * alpha));
        gradient.addColorStop(stop, `rgb(${c[0]}, ${c[1]}, ${c[2]})`);
      }
      ctx.fillStyle = gradient;
      ctx.fillText(W.text, pad + m.actualBoundingBoxLeft * k, line);
      const style = wordCanvas.style;
      style.left = `${layout.wordLeft - pad}px`;
      style.top = `${baseline - ascent * stretch - pad}px`;
      style.width = `${cssWidth}px`;
      style.height = `${cssHeight}px`;
    }
  }
  return painted;
}

/**
 * Script en ligne qui trace l'affiche pendant l'analyse du HTML (posé juste après elle) : la trame tout
 * de suite, le mot quand sa police est chargée (s'il n'est pas déjà tracé par ArrivalPoster). Une erreur
 * n'empêche rien : ArrivalPoster trace alors l'affiche à l'hydratation.
 */
export function arrivalScript(spec: ArrivalSpec) {
  const font = `${spec.word.weight} 100px ${spec.word.family}`;
  return `(function(){try{var S=${JSON.stringify(spec)};var R=document.querySelector('.bz-poster');if(!R)return;var P=(${paintArrival.toString()});P(S,R,false);var F=document.fonts;if(F&&F.load)F.load(${JSON.stringify(font)},S.word.text).then(function(){if(!R.bzWord)P(S,R,true)},function(){})}catch(e){}})();`;
}
