// Généré par `npm run bizarre:halftone` (scripts/prepare-halftone.mjs) depuis
// docs/da-v3/bizarre-bleu.png : ne pas modifier à la main.
// Amas de trame : première colonne et rangée sur la grille du fond, centre (px de la maquette,
// moyenne pondérée par l'aire des points), rayons en dixièmes de px (un caractère par point).

export const HALFTONE_PITCH = 18.3;
export const HALFTONE_OFFSET = [17.8, 9.7] as const;
export const HALFTONE_ALPHABET = '.123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#';

export const HALFTONE_MAPS = [
  {
    col: 19,
    row: 5,
    x: 503.7,
    y: 212.9,
    rows: [
      '................',
      '...6MPOLNKK.....',
      '..HJVdYLMLKML...',
      '..NQlojjljeXY...',
      '.MPiqtoqqppmqLL.',
      '.PPUorooppoljNQ.',
      '.RNVnqonoollnQW.',
      '.OMNlonmmlllpOO.',
      '.JKOlnoklkikZLO.',
      '..LJlomkljikjMD.',
      '...IQZSNRPOQO...',
      '....MbQMNMLIN...',
      '.....NNLNLM7....',
      '................',
    ],
  },
  {
    col: 7,
    row: 13,
    x: 202.3,
    y: 303.9,
    rows: [
      '.......',
      '...N...',
      '..RfOF.',
      '.MZuVL.',
      '..PjRM.',
      '...OC..',
      '.......',
    ],
  },
  {
    col: 64,
    row: 13,
    x: 1290.1,
    y: 311.2,
    rows: [
      '...........',
      '.....KLM...',
      '...NcUYdM..',
      '.HKZppooZL.',
      '..MWjmmjZN.',
      '...MUQTUKA.',
      '...ELLOKI..',
      '...........',
    ],
  },
  {
    col: 81,
    row: 27,
    x: 1573.3,
    y: 573.4,
    rows: [
      '.........',
      '....F....',
      '..OHaQJ..',
      '.FVhonNI.',
      '.FVlrnSK.',
      '.8UZdaNC.',
      '...ENOC..',
      '...M.....',
      '.........',
    ],
  },
] as const;
