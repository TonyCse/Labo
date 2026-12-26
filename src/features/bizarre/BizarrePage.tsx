import type { CSSProperties } from 'react';
import { BizarreClient } from './BizarreClient';
import { BZ_TUNING } from './config';
import { Burst } from './dom/Burst';
import { Contact } from './dom/Contact';
import { ExploreButton } from './dom/ExploreButton';
import { FlaskKey } from './dom/FlaskKey';
import { Header } from './dom/Header';
import { ExpeMark, Tagline } from './dom/Hero';
import { ArrivalPoster } from './dom/ArrivalPoster';
import { arrivalScript, arrivalSpec } from './dom/arrivalPaint';
import { Manifesto } from './dom/Manifesto';
import { Recipe } from './dom/Recipe';
import { Tunnel } from './dom/Tunnel';
import { pageScreens } from './manifesto';

// Accueil de Bizarre Studio (univers 1) : DOM rendu côté serveur au-dessus du canvas. Tout ce qui se
// voit est fixe ; la page défile au-dessus d'un espaceur (`.bz-scroll`) et `scroll.ts` emporte BIZARRE
// (`.bz-hero-word`, repli sans WebGL), efface l'accueil (`.bz-hero`), pose les mots du manifeste (le
// repère de gauche, `ExpeMark`, en est la timeline) puis la formule (pastilles à glisser dans la fiole) ;
// enfin la fiole éclate, son liquide forme un mot, la caméra plonge dans le trou de son R et traverse un
// tunnel (ses mots : `Tunnel`), en sort par le col d'un ballon qui gonfle et éclate : des cartes à jouer
// en jaillissent et forment CONTACT (`Contact`).

export function BizarrePage() {
  const screens = 1 + pageScreens(BZ_TUNING);
  return (
    <>
      {/* Fond et BIZARRE dès le premier rendu, sous le canvas (qui paraît par-dessus une fois prêt) ; tracée
          par le script `bz-poster`, après l'accueil */}
      <ArrivalPoster />
      <BizarreClient />
      <div className="bz-page">
        <Header />
        <main className="bz-main">
          <div className="bz-hero-word">
            {/* Le mot visible est dans la scène WebGL (vu au travers de la fiole) ; repli sans WebGL en CSS */}
            <h1 className="bz-title" data-bz-part="typo">
              Bizarre
            </h1>
          </div>
          <FlaskKey />
          <ExpeMark />
          <div className="bz-hero">
            <Tagline />
            <ExploreButton />
          </div>
          {/* Affiche tracée pendant l'analyse du HTML (synchrone : elle est là au premier rendu). Posée après
              l'accueil : le navigateur peint au premier script rencontré ; placée juste après l'affiche, la
              première image n'avait que la trame et l'accroche attendait la fin des scripts de la page
              (LCP de Lighthouse à 1,25 s sur bureau, 6 s sur téléphone) */}
          <script id="bz-poster" dangerouslySetInnerHTML={{ __html: arrivalScript(arrivalSpec(BZ_TUNING)) }} />
          <Manifesto />
          <Recipe />
          <Burst />
          <Tunnel />
          <Contact />
        </main>
      </div>
      <div className="bz-scroll" aria-hidden="true" style={{ '--bz-screens': screens.toFixed(3) } as CSSProperties} />
      <div className="bz-lvh" aria-hidden="true" />
    </>
  );
}
