import { Manifesto } from '@/components/sections/Manifesto';
import { FormulaLabel, ShakeButton } from '@/components/ui/HeroControls';

/** Annotation de laboratoire reliée à la fiole par un filet (décor, ignorée des lecteurs d'écran). */
function LabNote({ lines, align }: { lines: string[]; align: 'left' | 'right' }) {
  return (
    <div className={`flex items-center gap-3 ${align === 'right' ? 'flex-row-reverse text-right' : ''}`} aria-hidden="true">
      <div className="flex flex-col gap-1">
        {lines.map((line) => (
          <span key={line} className="micro">
            {line}
          </span>
        ))}
      </div>
      <span className="h-px w-16 bg-[var(--fg-faint)] xl:w-24" />
      <span className="size-1.5 rounded-full border border-[var(--fg-muted)]" />
    </div>
  );
}

export default function Home() {
  return (
    <main id="contenu">
      <section id="top" aria-labelledby="hero-title" className="relative h-svh min-h-[600px] overflow-hidden">
        {/* Annotations autour de la fiole (grands écrans) */}
        <div className="pointer-events-none absolute left-[7%] top-[34%] hidden lg:block">
          <LabNote align="left" lines={['Fiole à ballon — 500 ml', 'Borosilicate 3.3']} />
        </div>
        <div className="pointer-events-none absolute right-[7%] top-[52%] hidden lg:block">
          <LabNote align="right" lines={['T° 21,4 °C', 'Agitation : manuelle']} />
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 mx-auto flex max-w-[1440px] flex-col gap-6 px-5 pb-7 sm:px-8 sm:pb-9 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[36rem]">
            <p className="micro mb-4">Exp. 001 — Laboratoire de communication</p>
            <h1
              id="hero-title"
              className="font-display text-[clamp(2rem,4.2vw,3.5rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-balance"
            >
              Des idées en ébullition.
            </h1>
            <p className="mt-4 max-w-[27rem] text-[0.98rem] leading-relaxed text-[var(--fg-muted)] sm:text-[1.05rem]">
              Stratégie, design et technologie, mélangés jusqu’à la bonne réaction.
            </p>
          </div>

          <div className="pointer-events-auto flex flex-col items-start gap-3 lg:items-end" data-ui>
            <FormulaLabel />
            <p className="micro">
              <span className="hidden pointer-fine:inline">Survol : ébullition · Clic : secousse</span>
              <span className="pointer-fine:hidden">Touchez la fiole : secousse</span>
            </p>
            <ShakeButton />
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-8 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-3 lg:flex" aria-hidden="true">
          <span className="micro">Défiler</span>
          <span className="relative h-10 w-px overflow-hidden bg-[var(--fg-faint)]">
            <span className="absolute inset-x-0 top-0 h-1/2 animate-[scroll-cue_2.4s_var(--ease-glass)_infinite] bg-[var(--fg)]" />
          </span>
        </div>
      </section>

      <Manifesto />

      {/* Fin provisoire du parcours : les scènes 3 à 5 (recette, explosion, nouvel univers) arrivent */}
      <section id="suite" aria-labelledby="suite-title" className="relative flex h-svh min-h-[560px] items-end">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-5 pb-7 sm:px-8 sm:pb-9 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-[34rem]">
            <p className="micro mb-4">Exp. 002 — En cours de formulation</p>
            <h2
              id="suite-title"
              className="font-display text-[clamp(1.8rem,3.6vw,3rem)] font-semibold leading-[1.04] tracking-[-0.045em] text-balance"
            >
              La recette arrive bientôt.
            </h2>
            <p className="mt-4 max-w-[27rem] text-[0.98rem] leading-relaxed text-[var(--fg-muted)] sm:text-[1.05rem]">
              Ingrédients, dosage, réaction : la suite de l’expérience se prépare au labo.
            </p>
          </div>
          <a href="#top" className="glass glass--pill glass-button self-start lg:self-end" data-ui>
            Revenir au début
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M6 10V2M2.5 5.5 6 2l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </a>
        </div>
      </section>
    </main>
  );
}
