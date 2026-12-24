import type { CSSProperties } from 'react';
import { BizarreClient } from './BizarreClient';
import { BZ_TUNING } from './config';
import { Burst } from './dom/Burst';
import { ExploreButton } from './dom/ExploreButton';
import { FlaskKey } from './dom/FlaskKey';
import { Header } from './dom/Header';
import { ExpeMark, Tagline } from './dom/Hero';
import { Manifesto } from './dom/Manifesto';
import { Recipe } from './dom/Recipe';
import { manifestoScreens } from './manifesto';

// Accueil de Bizarre Studio (univers 1) : DOM rendu côté serveur au-dessus du canvas. Tout ce qui se
// voit est fixe ; la page défile au-dessus d'un espaceur (`.bz-scroll`) et `scroll.ts` emporte BIZARRE
// (`.bz-hero-word`, repli sans WebGL), efface l'accueil (`.bz-hero`), pose les mots du manifeste puis
// la formule (pastilles à glisser dans la fiole) ; enfin la fiole éclate et son liquide forme un mot.

export function BizarrePage() {
  const screens = 1 + manifestoScreens(BZ_TUNING.manifesto);
  return (
    <>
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
          <div className="bz-hero">
            <ExpeMark />
            <Tagline />
            <ExploreButton />
          </div>
          <Manifesto />
          <Recipe />
          <Burst />
        </main>
      </div>
      <div className="bz-scroll" aria-hidden="true" style={{ '--bz-screens': screens.toFixed(3) } as CSSProperties} />
      <div className="bz-lvh" aria-hidden="true" />
    </>
  );
}
