/**
 * Icônes des verbes du curseur (et de la pastille fantôme) : une par verbe, seule celle du verbe
 * courant s'affiche (`data-icon`, CSS). Animées en CSS (`.lab-cursor__icon`), immobiles en mouvement
 * réduit. Trait 1,6 sur une grille de 20.
 */
export function CursorIcons() {
  const stroke = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  } as const;
  return (
    <span className="lab-cursor__icon" aria-hidden="true">
      {/* Secouer : deux ondes qui tremblent */}
      <svg data-icon="secouer" viewBox="0 0 20 20" {...stroke}>
        <path d="M3 8c2-3 4-3 6 0s4 3 6 0M3 13c2-3 4-3 6 0s4 3 6 0" />
      </svg>
      {/* Activer : flamme qui vacille (fiole en surchauffe) */}
      <svg data-icon="activer" viewBox="0 0 20 20" {...stroke}>
        <path d="M10 2.5c.6 3 3.8 4.6 3.8 8.6a3.8 3.8 0 0 1-7.6 0c0-2.1 1-3.3 1.9-4.2.2 1.5.9 2.3 1.8 2.6.6-2.4.4-4.6.1-7Z" />
      </svg>
      {/* Glisser : flèches de déplacement qui poussent */}
      <svg data-icon="glisser" viewBox="0 0 20 20" {...stroke}>
        <path d="M10 2.5v15M2.5 10h15M10 2.5 7.8 4.7M10 2.5l2.2 2.2M10 17.5l-2.2-2.2M10 17.5l2.2-2.2M2.5 10l2.2-2.2M2.5 10l2.2 2.2M17.5 10l-2.2-2.2M17.5 10l-2.2 2.2" />
      </svg>
      {/* Verser : goutte qui tombe */}
      <svg data-icon="verser" viewBox="0 0 20 20" {...stroke}>
        <path d="M10 3c2.6 3.4 4.6 5.9 4.6 8.4a4.6 4.6 0 0 1-9.2 0C5.4 8.9 7.4 6.4 10 3Z" />
      </svg>
      {/* Gonfler : ballon qui respire */}
      <svg data-icon="gonfler" viewBox="0 0 20 20" {...stroke}>
        <path d="M10 2.5c3 0 5 2.4 5 5.3 0 3.4-2.8 6-5 6s-5-2.6-5-6c0-2.9 2-5.3 5-5.3Z" />
        <path d="M10 13.8 9 15.2h2Z M10 15.2c0 1.1.9 1.6.3 2.8" />
      </svg>
      {/* Attraper : main ouverte, fermée pendant la saisie */}
      <svg data-icon="attraper" viewBox="0 0 20 20" {...stroke}>
        <path d="M6.2 10.6V6.4a1.1 1.1 0 0 1 2.2 0v3.4M8.4 9.8V4.6a1.1 1.1 0 0 1 2.2 0v5.2M10.6 9.8V5.4a1.1 1.1 0 0 1 2.2 0v4.6M12.8 10V7a1.1 1.1 0 0 1 2.2 0v4.6c0 3.4-2.2 5.9-5.2 5.9-2.4 0-3.7-1.2-4.8-3.3l-1.4-2.6a1.1 1.1 0 0 1 1.8-1.2l1 1.4" />
      </svg>
      <svg data-icon="saisir" viewBox="0 0 20 20" {...stroke}>
        <path d="M5.6 9.6a1.4 1.4 0 0 1 2.8 0v.6M8.4 9.2a1.4 1.4 0 0 1 2.8 0v.8M11.2 9.4a1.4 1.4 0 0 1 2.8 0v.6M14 10a1.3 1.3 0 0 1 2.6 0v1.8c0 3.3-2.3 5.7-5.4 5.7-3.2 0-5.6-2.2-5.6-5.4V9.6" />
      </svg>
      {/* Retourner : carte qui pivote */}
      <svg data-icon="retourner" viewBox="0 0 20 20" {...stroke}>
        <rect x="5.5" y="3" width="9" height="14" rx="1.4" />
        <path d="M8.2 7.2h3.6M8.2 12.8h3.6" />
      </svg>
      {/* Défiler : flèche qui descend */}
      <svg data-icon="defiler" viewBox="0 0 20 20" {...stroke}>
        <path d="M10 3v13M5.5 11.5 10 16l4.5-4.5" />
      </svg>
    </span>
  );
}
