/**
 * Pilules DOM des mots du tunnel (ordre de TUNNEL_WORDS), enregistrées par la section et
 * positionnées par le canvas à chaque frame (projection de leur point d'ancrage sur la paroi).
 * Sans module three : importable côté DOM.
 */
export const tunnelRuntime = {
  pills: [] as (HTMLElement | null)[],
  /** Largeur et hauteur de chaque pilule à l'échelle 1 (px CSS), relevées par un ResizeObserver. */
  sizes: [] as { width: number; height: number }[],
  /** Haut du bloc de textes du bas (px depuis le haut de l'écran) : les pilules restent au-dessus. */
  textTop: 0,
  /** Part de l'écran encore couverte par la peinture de l'explosion (0 à 1), écrite par ColorExplosion. */
  paintCover: 0,
};
