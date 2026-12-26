import '@fontsource/megrim/400.css';
import '@fontsource/yellowtail/400.css';
import '@fontsource-variable/unbounded';
import type { Metadata, Viewport } from 'next';
import { BOOT_SCRIPT } from '@/features/bizarre/params';
import '@/features/bizarre/bizarre.css';

// Layout racine de /bizarre (Bizarre Studio, univers 1), indépendant de celui du Labo : ni canvas,
// ni en-tête, ni défilement du parcours. Page non indexée tant qu'elle est en validation.

export const metadata: Metadata = {
  title: 'Bizarre Studio — Des idées en ébullition',
  description: 'Bizarre Studio, agence de communication : des idées en ébullition.',
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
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
        {/* Modèle de la fiole (FLASK_MODEL_URL) demandé dès le HTML : la scène paraît quand il est là.
            `fetch` + crossOrigin : même mode que le chargeur de three, la réponse préchargée est reprise. */}
        <link rel="preload" href="/models/flask/flask.glb" as="fetch" crossOrigin="anonymous" />
        <link rel="preload" href="/bizarre/glass-button.png" as="image" crossOrigin="anonymous" />
        {/* Ratfern Heavy (mots géants : BIZARRE, manifeste, EURÊKA), servie par cdnfonts : gratuite pour un
            usage personnel seulement, licence commerciale à acheter (puis police auto-hébergée) avant la
            mise en ligne. Une seule graisse (850). */}
        <link rel="preconnect" href="https://fonts.cdnfonts.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.cdnfonts.com/css/ratfern" precedence="default" />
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
