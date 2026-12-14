import '@fontsource-variable/geist-mono';
import '@fontsource-variable/unbounded';
import type { Metadata, Viewport } from 'next';
import { ExperienceClient } from '@/components/canvas/ExperienceClient';
import { Cursor } from '@/components/ui/Cursor';
import { CursorGhost } from '@/components/ui/CursorGhost';
import { GlassFilters } from '@/components/ui/GlassFilters';
import { Header } from '@/components/ui/Header';
import { Loader } from '@/components/ui/Loader';
import { Providers } from '@/components/ui/Providers';
import { ScrollGauge } from '@/components/ui/ScrollGauge';
import { SmoothScroll } from '@/components/ui/SmoothScroll';
import './globals.css';

export const metadata: Metadata = {
  title: 'Labo — laboratoire de communication',
  description:
    'Labo formule des marques qui réagissent : stratégie, design et technologie mélangés jusqu’à la bonne réaction.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F8F8F6' },
    { media: '(prefers-color-scheme: dark)', color: '#050507' },
  ],
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body>
        <noscript>
          <style>{'.lab-loader{display:none!important}'}</style>
        </noscript>
        <Providers>
          <a
            href="#contenu"
            className="glass glass--pill sr-only z-[95] px-4 py-2 focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
          >
            Aller au contenu
          </a>
          <GlassFilters />
          <SmoothScroll />
          <ExperienceClient />
          <Header />
          {children}
          <Cursor />
          <CursorGhost />
          <ScrollGauge />
          <Loader />
        </Providers>
      </body>
    </html>
  );
}
