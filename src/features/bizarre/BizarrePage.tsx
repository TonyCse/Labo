import { BizarreClient } from './BizarreClient';
import { Header } from './dom/Header';
import { ExploreButton } from './dom/ExploreButton';
import { ExpeMark, FlaskPlaceholder, Tagline } from './dom/Hero';

// Accueil de Bizarre Studio (univers 1) : DOM rendu côté serveur au-dessus du canvas.

export function BizarrePage() {
  return (
    <>
      <BizarreClient />
      <div className="bz-page">
        <Header />
        <main className="bz-main">
          {/* Le mot visible est dans la scène WebGL (réfracté par la fiole) ; repli sans WebGL en CSS */}
          <h1 className="bz-title" data-bz-part="typo">
            Bizarre
          </h1>
          <ExpeMark />
          <FlaskPlaceholder />
          <Tagline />
          <ExploreButton />
        </main>
      </div>
    </>
  );
}
