import type { Metadata } from 'next';
import Link from 'next/link';

// 404 commune aux deux layouts racines ((labo) et bizarre) : document autonome, sans CSS global
// (il partirait sur toutes les pages), styles en ligne.

export const metadata: Metadata = {
  title: 'Page introuvable',
  robots: { index: false },
};

export default function GlobalNotFound() {
  return (
    <html lang="fr">
      <body
        style={{
          margin: 0,
          minHeight: '100svh',
          display: 'grid',
          placeItems: 'center',
          background: '#F8F8F6',
          color: '#0E0E12',
          fontFamily: 'ui-sans-serif, system-ui, sans-serif',
          fontSize: '18px',
        }}
      >
        <main style={{ textAlign: 'center', padding: '24px' }}>
          <h1 style={{ fontSize: '32px', margin: '0 0 12px' }}>Page introuvable</h1>
          <p style={{ margin: '0 0 24px' }}>Cette expérience n’existe pas (ou plus).</p>
          <Link href="/" style={{ color: 'inherit' }}>
            Retour à l’accueil
          </Link>
        </main>
      </body>
    </html>
  );
}
