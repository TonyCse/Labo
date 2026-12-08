'use client';

import gsap from 'gsap';
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { seededRandom } from '@/lib/math';
import { scrollRuntime } from '@/lib/scroll';
import type { ContactEvents } from '../../contactEvents';
import { balloonColor, SPLASH_RAYS, splashRays, useBalloon, type PopInfo } from './balloonState';

// Taches de l'explosion (DOM) : SVG « gooey » (flou + seuil alpha) plein écran, derrière le
// panneau du contact. Tache centrale à lobes, gouttes en étoile (mêmes directions que les gouttes
// 3D), traits de vitesse, reflets, coulures lentes. Elles restent sous le formulaire et suivent son
// panneau quand on descend au pied de page.

interface Viewport {
  width: number;
  height: number;
}

interface SplatShape {
  cx: number;
  cy: number;
  r: number;
  lobes: { x: number; y: number; rx: number; ry: number; angle: number }[];
  drops: { x: number; y: number; head: number; tear: boolean; angle: number; distance: number }[];
  drips: { x: number; y: number; width: number; length: number; delay: number; duration: number }[];
  lines: { x1: number; y1: number; x2: number; y2: number }[];
}

const DEG = 180 / Math.PI;

/** Forme de la tache, tirée de l'explosion (centre relatif au centre de l'écran). */
function buildShape(pop: PopInfo, popId: number, viewport: Viewport): SplatShape {
  const short = Math.min(viewport.width, viewport.height);
  const r = Math.min(Math.max(pop.r, short * 0.3, 90), short * 0.42);
  const cx = pop.x - viewport.width / 2;
  const cy = pop.y - viewport.height / 2;
  const random = seededRandom(popId * 131 + 17);
  const rays = splashRays(SPLASH_RAYS);
  // Repère SVG : y vers le bas (les angles 3D sont en y vers le haut)
  const lobes = rays
    .filter((_, i) => i % 2 === 0)
    .map((ray) => {
      const length = r * (0.3 + random() * 0.22);
      return {
        x: Math.cos(ray.angle) * r * 0.78,
        y: -Math.sin(ray.angle) * r * 0.78,
        rx: length,
        ry: length * (0.42 + random() * 0.2),
        angle: -ray.angle * DEG,
      };
    });
  const drops = rays.map((ray) => ({
    x: Math.cos(ray.angle) * ray.distance * r,
    y: -Math.sin(ray.angle) * ray.distance * r,
    head: r * (ray.tear ? ray.size * 0.5 : ray.size * 0.55),
    tear: ray.tear,
    angle: -ray.angle * DEG,
    distance: ray.distance,
  }));
  // Coulures : sous la tache centrale, et sous les grosses gouttes de la moitié basse
  const drips: SplatShape['drips'] = [];
  const dripCount = 3 + Math.floor(random() * 2);
  for (let i = 0; i < dripCount; i++) {
    const a = Math.PI * (0.32 + (0.36 * (i + random() * 0.6)) / dripCount);
    drips.push({
      x: Math.cos(a) * r * 0.8,
      y: Math.sin(a) * r * 0.78,
      width: r * (0.05 + random() * 0.035),
      length: r * (0.45 + random() * 0.65),
      delay: 0.7 + random() * 1.6,
      duration: 6 + random() * 6,
    });
  }
  drops
    .filter((drop) => drop.tear && drop.y > r * 0.4 && drop.head > r * 0.07)
    .slice(0, 2)
    .forEach((drop) =>
      drips.push({
        x: drop.x,
        y: drop.y + drop.head * 0.4,
        width: drop.head * 0.55,
        length: r * (0.25 + random() * 0.4),
        delay: 1.2 + random() * 1.8,
        duration: 7 + random() * 5,
      }),
    );
  // Traits de vitesse (encre), entre les branches
  const lines = rays
    .filter((_, i) => i % 3 === 1)
    .map((ray) => {
      const a = ray.angle + Math.PI / SPLASH_RAYS;
      const from = r * (1.12 + random() * 0.2);
      const to = from + r * (0.22 + random() * 0.18);
      return {
        x1: Math.cos(a) * from,
        y1: -Math.sin(a) * from,
        x2: Math.cos(a) * to,
        y2: -Math.sin(a) * to,
      };
    });
  return { cx, cy, r, lobes, drops, drips, lines };
}

/** Goutte en larme : tête ronde loin du centre, queue effilée vers lui (repère local : x = sortie). */
function tearPath(head: number) {
  const tail = head * 2.6;
  return `M ${head * 0.15} ${-head} A ${head} ${head} 0 1 1 ${head * 0.15} ${head} Q ${-tail * 0.45} ${head * 0.32} ${-tail} 0 Q ${-tail * 0.45} ${-head * 0.32} ${head * 0.15} ${-head} Z`;
}

export function Splats({ events, reducedMotion }: { events: ContactEvents; reducedMotion: boolean }) {
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [shown, setShown] = useState<{ pop: PopInfo; id: number } | null>(() => {
    const { pop, popId } = useBalloon.getState();
    return pop ? { pop, id: popId } : null;
  });
  const [leaving, setLeaving] = useState(false);
  const svg = useRef<SVGSVGElement>(null);
  const splat = useRef<SVGGElement>(null);
  const filterId = `balloon-goo-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;

  useEffect(() => {
    const measure = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Explosion annoncée : la tache se pose ; réinitialisée : elle s'efface puis disparaît
  useEffect(() => {
    let timer = 0;
    const off = useBalloon.subscribe(
      (s) => s.pop,
      (pop) => {
        window.clearTimeout(timer);
        if (pop) {
          setLeaving(false);
          setShown({ pop, id: useBalloon.getState().popId });
          return;
        }
        setLeaving(true);
        timer = window.setTimeout(() => setShown(null), 420);
      },
    );
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, []);

  const shape = useMemo(
    () => (shown && viewport ? buildShape(shown.pop, shown.id, viewport) : null),
    [shown, viewport],
  );
  const color = useMemo(() => (shown ? balloonColor() : '#FF4FA3'), [shown]);

  // Éclaboussure (une fois par explosion), puis coulures lentes
  useEffect(() => {
    const root = splat.current;
    if (!root || !shape || !shown) return;
    const instant = shown.pop.instant || reducedMotion;
    const ctx = gsap.context(() => {
      const drips = gsap.utils.toArray<SVGGElement>('.splat-drip', root);
      drips.forEach((drip, i) => {
        const d = shape.drips[i];
        const stem = drip.querySelector('rect');
        const bulb = drip.querySelector('circle');
        if (!stem || !bulb || !d) return;
        const final = reducedMotion ? d.length * 0.7 : d.length;
        const at = { length: instant ? final * 0.4 : 0 };
        const apply = () => {
          stem.setAttribute('height', at.length.toFixed(1));
          bulb.setAttribute('cy', (at.length + d.width * 0.1).toFixed(1));
        };
        apply();
        if (reducedMotion) {
          at.length = final;
          apply();
          return;
        }
        gsap.to(at, { length: final, duration: d.duration, delay: instant ? 0 : d.delay, ease: 'sine.inOut', onUpdate: apply });
      });
      if (instant) return;
      const timeline = gsap.timeline();
      // Repères : centres des boîtes englobantes (la tache est à peu près symétrique)
      timeline.from('.splat-center', { scale: 0.5, transformOrigin: '50% 50%', duration: 0.75, ease: 'elastic.out(1, 0.5)' }, 0);
      timeline.from('.splat-lobe', { scale: 0.2, transformOrigin: '50% 50%', duration: 0.5, ease: 'expo.out', stagger: 0.012 }, 0.02);
      gsap.utils.toArray<SVGGElement>('.splat-drop', root).forEach((drop, i) => {
        const d = shape.drops[i];
        timeline.from(
          drop,
          { x: d.x * 0.18, y: d.y * 0.18, scale: 0.35, duration: 0.3 + d.distance * 0.12, ease: 'expo.out' },
          0.01,
        );
      });
      timeline.from('.splat-shine', { opacity: 0, duration: 0.4 }, 0.25);
      timeline.fromTo('.splat-lines', { opacity: 0, scale: 0.7, transformOrigin: '50% 50%' }, { opacity: 1, scale: 1, duration: 0.12, ease: 'power2.out' }, 0.04);
      timeline.to('.splat-lines', { opacity: 0, scale: 1.3, duration: 0.45, ease: 'power1.in' }, 0.28);
    }, root);
    return () => ctx.revert();
  }, [shape, shown, reducedMotion]);

  // Envoi refusé : la tache tremble
  useEffect(
    () =>
      events.subscribe((event) => {
        const root = splat.current;
        if (event.type !== 'submitError' || !root || reducedMotion) return;
        gsap.fromTo(
          root.querySelector('.splat-body'),
          { scale: 1 },
          { scale: 1.035, transformOrigin: '50% 50%', duration: 0.07, yoyo: true, repeat: 5, ease: 'sine.inOut' },
        );
      }),
    [events, reducedMotion],
  );

  // Au pied de page, la tache part avec le panneau du contact
  useEffect(() => {
    const element = svg.current;
    if (!element || !shown) return;
    const follow = () => {
      const offset = Math.max(scrollRuntime.contact - 1, 0) * window.innerHeight;
      element.style.translate = offset > 0 ? `0 ${(-offset).toFixed(1)}px` : '';
    };
    follow();
    gsap.ticker.add(follow);
    return () => gsap.ticker.remove(follow);
  }, [shown]);

  if (!shape || !viewport) return null;
  const { width, height } = viewport;
  const blur = Math.min(Math.max(shape.r * 0.045, 5), 13);

  return (
    <svg
      ref={svg}
      className="balloon-splats"
      data-leaving={leaving}
      data-instant={shown?.pop.instant || reducedMotion}
      viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
      aria-hidden="true"
      style={{ '--splat': color } as CSSProperties}
    >
      <defs>
        <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation={blur} />
          <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" />
        </filter>
        <filter id={`${filterId}-drip`} x="-200%" y="-20%" width="500%" height="140%" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation={Math.max(blur * 0.45, 2.5)} />
          <feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -8" />
        </filter>
      </defs>
      <g ref={splat} transform={`translate(${shape.cx.toFixed(1)} ${shape.cy.toFixed(1)})`}>
        <g className="splat-body">
          <g filter={`url(#${filterId})`} fill="var(--splat)">
            <g className="splat-center">
              <circle r={shape.r * 0.84} />
              {shape.lobes.map((lobe, i) => (
                <ellipse
                  key={i}
                  className="splat-lobe"
                  rx={lobe.rx}
                  ry={lobe.ry}
                  transform={`translate(${lobe.x.toFixed(1)} ${lobe.y.toFixed(1)}) rotate(${lobe.angle.toFixed(1)})`}
                />
              ))}
            </g>
            {shape.drops.map((drop, i) => (
              <g key={i} className="splat-drop" transform={`translate(${drop.x.toFixed(1)} ${drop.y.toFixed(1)})`}>
                {drop.tear ? (
                  <path d={tearPath(drop.head)} transform={`rotate(${drop.angle.toFixed(1)})`} />
                ) : (
                  <circle r={drop.head} />
                )}
              </g>
            ))}
          </g>
          {shape.drips.map((drip, i) => (
            <g
              key={i}
              className="splat-drip"
              filter={`url(#${filterId}-drip)`}
              fill="var(--splat)"
              transform={`translate(${drip.x.toFixed(1)} ${drip.y.toFixed(1)})`}
            >
              <ellipse cx={0} cy={-drip.width * 0.6} rx={drip.width * 1.5} ry={drip.width * 1.1} />
              <rect x={-drip.width / 2} y={-drip.width * 0.4} width={drip.width} height={0} rx={drip.width / 2} />
              <circle cx={0} cy={0} r={drip.width * 0.82} />
            </g>
          ))}
          <g className="splat-shine" fill="#fff">
            <ellipse
              rx={shape.r * 0.2}
              ry={shape.r * 0.075}
              transform={`translate(${(-shape.r * 0.44).toFixed(1)} ${(-shape.r * 0.5).toFixed(1)}) rotate(-42)`}
              opacity={0.7}
            />
            <circle cx={-shape.r * 0.2} cy={-shape.r * 0.69} r={shape.r * 0.035} opacity={0.75} />
            {shape.drops
              .filter((drop) => drop.head > shape.r * 0.05)
              .map((drop, i) => (
                <ellipse
                  key={i}
                  rx={drop.head * 0.32}
                  ry={drop.head * 0.17}
                  transform={`translate(${(drop.x - drop.head * 0.32).toFixed(1)} ${(drop.y - drop.head * 0.38).toFixed(1)}) rotate(-40)`}
                  opacity={0.7}
                />
              ))}
          </g>
        </g>
        <g className="splat-lines" opacity={0} stroke="currentColor" strokeWidth={Math.max(shape.r * 0.012, 2)} strokeLinecap="round">
          {shape.lines.map((line, i) => (
            <line key={i} x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} />
          ))}
        </g>
      </g>
    </svg>
  );
}
