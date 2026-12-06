/** Pied de page : signature, crédit du modèle 3D, retour au début. */
export function Footer() {
  return (
    <footer className="relative px-5 pb-8 pt-6 sm:px-8">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-4 border-t border-[var(--fg-faint)] pt-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="micro">© 2026 Labo — Laboratoire de communication</p>
        <p className="micro">Fiole 3D : « Simple Lab Round Bottom Flask », Lxnely_Andy (Sketchfab)</p>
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
