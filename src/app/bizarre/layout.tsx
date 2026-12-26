import '@fontsource/megrim/400.css';
import '@fontsource/yellowtail/400.css';
import '@fontsource-variable/unbounded';
import type { Metadata, Viewport } from 'next';
import { BOOT_SCRIPT } from '@/features/bizarre/params';
import '@/features/bizarre/bizarre.css';

// Layout racine de /bizarre (Bizarre Studio, univers 1), indépendant de celui du Labo : ni canvas,
// ni en-tête, ni défilement du parcours. Indexable (2026-12-26, demandé : SEO à 100) ; les déploiements de
// prévisualisation de Vercel restent hors index (en-tête `X-Robots-Tag: noindex` posé par Vercel).

export const metadata: Metadata = {
  title: 'Bizarre Studio — Des idées en ébullition',
  description: 'Bizarre Studio, agence de communication : des idées en ébullition.',
};

export const viewport: Viewport = {
  themeColor: '#FEFEFE',
};

export default function BizarreLayout({ children }: LayoutProps<'/bizarre'>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        {/* Attributs de <html> (focus, coloris, gel) avant le premier rendu : pas de flash.
            Script en ligne et synchrone (next/script « beforeInteractive » ne s'exécute qu'après). */}
        <script id="bz-boot" dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        {/* Modèle de la fiole et carte du verre du bouton : préchargés après la première image
            (`preloadArrival` de `features/bizarre/firstPaint.ts`), avec le code du canvas */}
        {/* Ratfern Heavy (mots géants : BIZARRE, manifeste, EURÊKA), servie par cdnfonts : gratuite pour un
            usage personnel seulement, licence commerciale à acheter (puis police auto-hébergée) avant la
            mise en ligne. Une seule graisse (850). Sa règle `@font-face` (celle de la feuille
            https://fonts.cdnfonts.com/css/ratfern, recopiée telle quelle) est écrite ici : la feuille tierce
            bloquait le premier rendu (230 ms) et retenait le script de l'affiche, qui attendait qu'elle soit
            chargée (2026-12-26, Lighthouse). */}
        <style
          id="bz-ratfern"
          dangerouslySetInnerHTML={{
            __html:
              "@font-face{font-family:'Ratfern';font-style:normal;font-weight:850;src:local('Ratfern'),url('https://fonts.cdnfonts.com/s/105597/RatfernHeavy-0Wwez.woff') format('woff')}",
          }}
        />
        <link rel="preconnect" href="https://fonts.cdnfonts.com" crossOrigin="anonymous" />
        {/* Son fichier, demandé dès le HTML (sinon découvert au premier tracé de BIZARRE) : l'affiche de
            l'arrivée et l'atlas du mot l'attendent. Adresse de la feuille de cdnfonts, à suivre jusqu'à
            l'auto-hébergement. */}
        <link
          rel="preload"
          href="https://fonts.cdnfonts.com/s/105597/RatfernHeavy-0Wwez.woff"
          as="font"
          type="font/woff"
          crossOrigin="anonymous"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
