// Sans WebGL : les deux yeux du storyboard en SVG (même dessin que le shader, sans animation).

const TOP = 0.6;
const BOTTOM = 0.42;
const LINE = 0.05;

const lid = (x: number, h: number) => h * (1 - x * x);

/** Rayons en éventail autour des paupières (mêmes règles que le shader, repère SVG : y vers le bas). */
function rays(count: number, extent: number, h: number, origin: number, from: number, to: number, gap: number) {
  return Array.from({ length: count }, (_, i) => {
    const x = -extent + (2 * extent * i) / (count - 1);
    const y = lid(x, h);
    const dx = x;
    const dy = y - origin;
    const norm = Math.hypot(dx, dy);
    const length = from + (to - from) * (1 - Math.abs(x) / extent);
    const ax = x + (dx / norm) * gap;
    const ay = y + (dy / norm) * gap;
    return { x1: ax, y1: -ay, x2: ax + (dx / norm) * length, y2: -(ay + (dy / norm) * length) };
  });
}

const RAYS = [
  ...rays(6, 0.74, TOP, -0.95, 0.17, 0.27, LINE * 2.4 + 0.08),
  ...rays(5, 0.6, -BOTTOM, 0.85, 0.11, 0.17, LINE * 2.2 + 0.07),
];
const ALMOND = `M -1 0 Q 0 ${-2 * TOP} 1 0 Q 0 ${2 * BOTTOM} -1 0 Z`;

function Eye({ id, color, className }: { id: string; color: string; className: string }) {
  return (
    <svg viewBox="-1.45 -1.3 2.9 2.6" className={className} aria-hidden="true">
      <defs>
        <clipPath id={id}>
          <path d={ALMOND} />
        </clipPath>
      </defs>
      <path d={ALMOND} className="universe-fallback__white" />
      <g clipPath={`url(#${id})`}>
        <circle r="0.4" fill={color} />
        <circle r="0.4" fill="none" stroke="currentColor" strokeWidth={LINE * 1.1} />
        <circle r="0.15" fill="currentColor" className="universe-fallback__pupil" />
        <rect x="-0.25" y="-0.24" width="0.13" height="0.08" rx="0.04" fill="#fff" transform="rotate(-30 -0.19 -0.2)" />
      </g>
      <path d={ALMOND} fill="none" stroke="currentColor" strokeWidth={LINE * 2} strokeLinejoin="round" />
      <g stroke="currentColor" strokeWidth={LINE * 1.4} strokeLinecap="round">
        {RAYS.map((ray, i) => (
          <line key={i} {...ray} />
        ))}
      </g>
    </svg>
  );
}

export function UniverseFallback({ color }: { color: string | null }) {
  const iris = color ?? '#9B5CFF';
  return (
    <div className="universe-fallback pointer-events-none inset-0" aria-hidden="true">
      <Eye id="eye-fallback-a" color={iris} className="universe-fallback__eye universe-fallback__eye--a" />
      <Eye id="eye-fallback-b" color={iris} className="universe-fallback__eye universe-fallback__eye--b" />
    </div>
  );
}
