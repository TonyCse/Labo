// Bulles de la fiole (sans three) : mousse à la surface, amas de grosses bulles juste dessous, colonne
// qui monte du fond, bulles éparses, quelques gouttes au-dessus de la mousse ; gerbe du clic (bulles
// qui montent du fond, gouttes projetées), goutte à la lèvre (placée par le shader). Tirage
// déterministe (même image à chaque chargement, pour l'overlay et `?freeze`) : c'est la pose de repos ;
// animées, mousse et amas vivent un cycle (arrivée par dessous, montée, éclatement, nouvelle bulle un peu
// plus loin), colonne et éparses éclatent à la surface, les gouttes sautent au-dessus de la mousse (cf.
// FlaskBubbles). Unités du modèle, repère du liquide : origine au centre du ballon, y selon la verticale
// du monde (la surface reste horizontale quand la fiole penche).

export const BUBBLE_KIND = { foam: 0, column: 1, scatter: 2, spray: 3, cluster: 4, burst: 5, burstSpray: 6, lipDrop: 7, fizz: 8 } as const;

export interface BubbleCounts {
  foam: number;
  cluster: number;
  column: number;
  scatter: number;
  spray: number;
  burst: number;
  burstSpray: number;
  /** Micro-bulles qui pétillent sur le dessus de la mousse. */
  fizz: number;
}

export interface BubbleSizes {
  foam: number;
  column: number;
  /** Hauteur de la mousse au-dessus de la surface, demi-largeur de la colonne en haut. */
  foamHeight: number;
  columnSpread: number;
}

export interface BubbleLayout {
  /** x, y, z, rayon. */
  bubbles: Float32Array;
  /**
   * Nature, vitesse de montée (ou d'envol ; mousse et amas : part de la durée de vie), phase (ou
   * retard), oscillation (ou dérive).
   */
  motion: Float32Array;
  count: number;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Bubble {
  x: number;
  y: number;
  z: number;
  r: number;
  kind: number;
  speed: number;
  phase: number;
  wobble: number;
}

/** Tirage avec distance minimale (disque de Poisson) : ajoute à `out` les bulles qui tiennent. */
function poisson(out: Bubble[], count: number, overlap: number, draw: () => Bubble | null) {
  let attempts = 0;
  const start = out.length;
  while (out.length - start < count && attempts < count * 80) {
    attempts++;
    const b = draw();
    if (!b) continue;
    let fits = true;
    for (let i = start; i < out.length; i++) {
      const o = out[i];
      if (Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z) < (o.r + b.r) * overlap) {
        fits = false;
        break;
      }
    }
    if (fits) out.push(b);
  }
}

/**
 * Disposition des bulles pour une cavité de rayon `inner` et une surface à `level`. Mousse : disque de
 * Poisson sur le disque de la surface, plus dense contre le verre (ménisque), empilée sur
 * `foamHeight` ; amas : grosses bulles serrées juste sous la surface, au-dessus de la colonne ;
 * colonne : cône qui s'évase en montant (le vertex shader le resserre vers le fond) ; éparses : volume
 * du liquide.
 */
export function layoutBubbles(inner: number, level: number, counts: BubbleCounts, sizes: BubbleSizes, seed = 7): BubbleLayout {
  const random = mulberry32(seed);
  const list: Bubble[] = [];
  const disc = Math.sqrt(Math.max(inner * inner - level * level, 0.01));

  // Mousse : masse serrée (les bulles se chevauchent un peu), tailles très inégales
  poisson(list, counts.foam, 0.68, () => {
    const r = sizes.foam * (0.45 + 0.85 * random() ** 1.4);
    const rho = (disc - r * 0.9) * Math.sqrt(random()) ** 0.5;
    const angle = random() * Math.PI * 2;
    const x = Math.cos(angle) * rho;
    const z = Math.sin(angle) * rho;
    const y = level + r * 0.35 + sizes.foamHeight * random() ** 1.5;
    // La cavité se resserre au-dessus de la surface : la bulle doit y tenir
    if (Math.hypot(x, y, z) > inner - r * 0.9) return null;
    return { x, y, z, r, kind: BUBBLE_KIND.foam, speed: 0.6 + 0.8 * random(), phase: random(), wobble: 0 };
  });

  // Amas sous la mousse, au-dessus de la colonne
  poisson(list, counts.cluster, 0.85, () => {
    const r = sizes.foam * (0.6 + 0.6 * random());
    const rho = sizes.columnSpread * 1.6 * Math.sqrt(random());
    const angle = random() * Math.PI * 2;
    const y = level - r * 1.1 - 0.12 * random() ** 1.8;
    return { x: Math.cos(angle) * rho, y, z: Math.sin(angle) * rho, r, kind: BUBBLE_KIND.cluster, speed: 0.7 + 0.6 * random(), phase: random(), wobble: 0 };
  });

  // Colonne : position en haut du cône (resserrée vers le fond par le vertex shader)
  for (let i = 0; i < counts.column; i++) {
    const rho = sizes.columnSpread * Math.sqrt(random());
    const angle = random() * Math.PI * 2;
    list.push({
      x: Math.cos(angle) * rho,
      y: 0,
      z: Math.sin(angle) * rho,
      r: sizes.column * (0.45 + random() * 0.75),
      kind: BUBBLE_KIND.column,
      speed: 0.12 + random() * 0.1,
      phase: random(),
      wobble: 0.004 + random() * 0.008,
    });
  }

  // Éparses : petites bulles dans tout le liquide
  for (let i = 0; i < counts.scatter; i++) {
    const rho = Math.sqrt(random()) * 0.42;
    const angle = random() * Math.PI * 2;
    list.push({
      x: Math.cos(angle) * rho,
      y: 0,
      z: Math.sin(angle) * rho,
      r: sizes.column * (0.15 + random() * 0.3),
      kind: BUBBLE_KIND.scatter,
      speed: 0.08 + random() * 0.07,
      phase: random(),
      wobble: 0.003 + random() * 0.004,
    });
  }

  // Gouttes au-dessus de la mousse (animées : sautent du haut de la mousse et y retombent ; vitesse
  // d'envol, dérive)
  for (let i = 0; i < counts.spray; i++) {
    const x = (random() - 0.5) * disc * 1.2;
    const z = (random() - 0.5) * disc * 0.8;
    const y = level + sizes.foamHeight + sizes.foam * (1 + random() * 2.5);
    const r = sizes.column * (0.12 + random() * 0.22);
    const speed = 0.28 + random() * 0.3;
    const wobble = (random() - 0.5) * 0.12;
    if (Math.hypot(x, y, z) > inner * 0.9) continue;
    list.push({ x, y, z, r, kind: BUBBLE_KIND.spray, speed, phase: random(), wobble });
  }

  // Gerbe du clic : petites bulles près du fond, au centre, qui montent vite en s'écartant
  for (let i = 0; i < counts.burst; i++) {
    const rho = 0.2 * Math.sqrt(random());
    const angle = random() * Math.PI * 2;
    list.push({
      x: Math.cos(angle) * rho,
      y: -inner * 0.78 + random() * 0.12,
      z: Math.sin(angle) * rho * 0.8,
      r: sizes.column * (0.35 + random() * 0.7),
      kind: BUBBLE_KIND.burst,
      speed: 0.3 + random() * 0.35,
      phase: random(),
      wobble: 0.006 + random() * 0.012,
    });
  }

  // Gouttes projetées par la gerbe : partent du haut de la mousse et y retombent
  for (let i = 0; i < counts.burstSpray; i++) {
    list.push({
      x: (random() - 0.5) * disc * 1.1,
      y: level + sizes.foamHeight * 0.6,
      z: (random() - 0.5) * disc * 0.7,
      r: sizes.column * (0.14 + random() * 0.26),
      kind: BUBBLE_KIND.burstSpray,
      speed: 0.4 + random() * 0.4,
      phase: random(),
      wobble: (random() - 0.5) * 0.3,
    });
  }

  // Pétillement : micro-bulles sur le dessus de la mousse (animées : naissent et crèvent vite, ailleurs
  // à chaque fois ; vitesse = part de leur durée de vie)
  for (let i = 0; i < counts.fizz; i++) {
    const rho = (disc - sizes.foam) * Math.sqrt(random());
    const angle = random() * Math.PI * 2;
    const x = Math.cos(angle) * rho;
    const z = Math.sin(angle) * rho * 0.9;
    const y = level + sizes.foamHeight * (0.4 + 0.6 * random()) + sizes.foam * 0.6;
    const r = sizes.column * (0.15 + random() * 0.2);
    const speed = 0.6 + 0.8 * random();
    const phase = random();
    if (Math.hypot(x, y, z) > inner - r * 2) continue;
    list.push({ x, y, z, r, kind: BUBBLE_KIND.fizz, speed, phase, wobble: 0 });
  }

  // Goutte à la lèvre (speed 0) et gouttes qui s'en détachent (speed 1 à 4) : position et rayon donnés
  // par le shader
  for (let i = 0; i <= 4; i++) list.push({ x: 0, y: 0, z: 0, r: 0, kind: BUBBLE_KIND.lipDrop, speed: i, phase: 0, wobble: 0 });

  // Du plus loin au plus proche (la caméra regarde vers -z) : mélange correct
  list.sort((a, b) => a.z - b.z);
  const bubbles = new Float32Array(list.length * 4);
  const motion = new Float32Array(list.length * 4);
  list.forEach((b, i) => {
    bubbles.set([b.x, b.y, b.z, b.r], i * 4);
    motion.set([b.kind, b.speed, b.phase, b.wobble], i * 4);
  });
  return { bubbles, motion, count: list.length };
}
