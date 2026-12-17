import { CARD_MODEL } from '@/components/contact/variants/cards/cards.constants';

/** Pied de page : signature, crédits des modèles 3D (licence CC BY des cartes : lien exigé), retour au début. */
export function Footer() {
  const cards = CARD_MODEL.credit;
  return (
    <footer className="relative px-5 pb-8 pt-6 sm:px-8">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4 border-t border-[var(--fg-faint)] pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="micro">© 2026 Labo — Laboratoire de communication</p>
        <div className="micro flex flex-col gap-1">
          <p>Fiole 3D : « Simple Lab Round Bottom Flask », Lxnely_Andy (Sketchfab)</p>
          <p>
            Cartes 3D :{' '}
            <a href={cards.source} className="text-[var(--fg)] underline underline-offset-2" rel="noopener" target="_blank">
              « {cards.title} »
            </a>
            , {cards.author} (Sketchfab),{' '}
            <a href={cards.licenseUrl} className="text-[var(--fg)] underline underline-offset-2" rel="license noopener" target="_blank">
              {cards.license}
            </a>
            , retouchées
          </p>
        </div>
        <a href="#top" className="micro inline-flex items-center gap-2 text-[var(--fg)] hover:underline">
          Revenir au début
          <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
            <path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      </div>
    </footer>
  );
}
