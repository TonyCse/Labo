'use client';

import { ThemeProvider, useTheme } from 'next-themes';
import { useEffect, type ReactNode } from 'react';
import type { ThemeName } from '@/config/experience';
import { useLab } from '@/store/useLab';

/** Reporte le thème résolu (next-themes) dans le store lu par le canvas. */
function ThemeSync() {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    if (resolvedTheme === 'light' || resolvedTheme === 'dark') useLab.getState().setTheme(resolvedTheme as ThemeName);
  }, [resolvedTheme]);
  return null;
}

/** Marque les navigateurs Chromium : seuls à appliquer un filtre SVG en backdrop-filter. */
function BrowserFlags() {
  useEffect(() => {
    const nav = navigator as Navigator & { userAgentData?: { brands: { brand: string }[] } };
    const chromium = nav.userAgentData?.brands.some((b) => b.brand === 'Chromium') ?? false;
    document.documentElement.toggleAttribute('data-chromium', chromium);
  }, []);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="light"
      enableSystem={false}
      storageKey="labo-theme"
      // React avertit quand un rendu client produit un <script> exécutable (cf. docs Next)
      scriptProps={{ type: typeof window === 'undefined' ? 'text/javascript' : 'text/plain' }}
    >
      <ThemeSync />
      <BrowserFlags />
      {children}
    </ThemeProvider>
  );
}
