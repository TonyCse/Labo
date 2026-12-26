import { GLASS_MAP } from './glass.constants';

// Chargement du canvas après la première image (2026-12-26, Lighthouse) : tout ce qui est demandé avant elle
// (code du canvas, three, modèle de la fiole, carte du verre : 0,75 Mo) entre dans le LCP simulé de
// Lighthouse, sur un réseau bridé (6 s sur téléphone, 1,25 s sur bureau). Sur un vrai navigateur, la
// première image (trame, accroche) passe bien avant l'hydratation : rien n'attend. Sans three (bundle principal).

/** Modèle de la fiole (`FLASK_MODEL_URL` de `components/flask/FlaskModel.tsx`, qui importe three). */
const FLASK_URL = '/models/flask/flask.glb';
/** Au plus : onglet caché (aucune image), navigateur sans `paint` observable. */
const PAINT_WAIT = 2500;

/** Rappelle `run` une fois la première image contenant du contenu peinte ; renvoie l'annulation. */
export function afterFirstPaint(run: () => void): () => void {
  let done = false;
  let observer: PerformanceObserver | undefined;
  let frame = 0;
  const go = () => {
    if (done) return;
    done = true;
    observer?.disconnect();
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    run();
  };
  const timer = window.setTimeout(go, PAINT_WAIT);
  const painted = () => performance.getEntriesByType('paint').some((e) => e.name === 'first-contentful-paint');
  if (painted()) go();
  else if (typeof PerformanceObserver !== 'undefined' && PerformanceObserver.supportedEntryTypes?.includes('paint')) {
    observer = new PerformanceObserver(() => {
      if (painted()) go();
    });
    observer.observe({ type: 'paint', buffered: true });
  } else {
    // Sans Paint Timing : deux images
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(go);
    });
  }
  return () => {
    done = true;
    observer?.disconnect();
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
  };
}

let preloaded = false;

/** Modèle de la fiole et carte du verre du bouton demandés d'avance (repris par leurs chargeurs : même mode). */
export function preloadArrival() {
  if (preloaded) return;
  preloaded = true;
  const add = (href: string, as: string) => {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.href = href;
    link.as = as;
    link.crossOrigin = 'anonymous';
    document.head.appendChild(link);
  };
  add(FLASK_URL, 'fetch');
  add(GLASS_MAP.url, 'image');
}
