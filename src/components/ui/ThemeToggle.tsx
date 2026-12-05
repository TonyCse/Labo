'use client';

import { useTheme } from 'next-themes';
import { useSyncExternalStore } from 'react';
import { GlassButton } from './GlassButton';

const noopSubscribe = () => () => {};

/** Bascule clair / sombre. Avant hydratation, l'icône reste neutre (thème inconnu côté serveur). */
export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
  const dark = mounted && resolvedTheme === 'dark';
  const label = dark ? 'Passer en mode clair' : 'Passer en mode sombre (néon)';

  return (
    <GlassButton
      icon
      refract
      aria-label={label}
      title={label}
      aria-pressed={mounted ? dark : undefined}
      onClick={() => setTheme(dark ? 'light' : 'dark')}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        {/* Soleil */}
        <g
          className="origin-center transition-[opacity,transform] duration-500 ease-[var(--ease-glass)]"
          style={{ opacity: dark ? 0 : 1, transform: dark ? 'rotate(-60deg) scale(0.6)' : 'none' }}
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.8v2.1M12 19.1v2.1M2.8 12h2.1M19.1 12h2.1M5.5 5.5l1.5 1.5M17 17l1.5 1.5M5.5 18.5 7 17M17 7l1.5-1.5" />
        </g>
        {/* Lune néon */}
        <g
          className="origin-center transition-[opacity,transform] duration-500 ease-[var(--ease-glass)]"
          style={{ opacity: dark ? 1 : 0, transform: dark ? 'none' : 'rotate(60deg) scale(0.6)' }}
        >
          <path
            d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1Z"
            stroke="url(#moon-neon)"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <defs>
            <linearGradient id="moon-neon" x1="4" y1="20" x2="20" y2="4" gradientUnits="userSpaceOnUse">
              <stop stopColor="#00F0FF" />
              <stop offset="1" stopColor="#FF2BD6" />
            </linearGradient>
          </defs>
        </g>
      </svg>
    </GlassButton>
  );
}
