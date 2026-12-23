# Labo

> **Licence commerciale Ratfern à acheter avant mise en ligne.** La police Ratfern Heavy (mot BIZARRE de
> `/bizarre`, puis mots du manifeste) n'est gratuite que pour un usage personnel.

Expérience web immersive d'agence de communication, sur le thème du laboratoire en verre.
Next.js 16 · React Three Fiber · GSAP · Lenis.

## Démarrer

```bash
npm install
npm run dev        # http://localhost:3000  (ajouter ?debug pour les réglages)
```

Pages : `/` (Labo, le parcours complet) et `/bizarre` (Bizarre Studio, univers 1, en validation ; non indexée).
Planche de validation de `/bizarre` : `?focus=fond|typo|bouton|fiole|page` (liste possible : `typo,fiole`),
`?color=jaune|lilas|bleu|noir`, `?overlay=1` (maquette par-dessus, opacité, différence), `?freeze=1`, `?debug`.

Autres scripts : `npm run build`, `npm run lint`, `npm run typecheck`, `npm run flask:prepare`
(régénère le modèle optimisé et ses constantes).

## Crédits

- Modèle 3D : « Simple Lab Round Bottom Flask » par [Lxnely_Andy](https://sketchfab.com/lxnely_andy),
  licence Sketchfab Standard.
- Polices : Unbounded, Instrument Sans, Geist Mono (SIL Open Font License, via Fontsource).
