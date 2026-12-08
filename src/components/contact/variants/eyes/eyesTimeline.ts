import { smoothstep } from '@/components/tunnel/tunnelTimeline';
import { UNIVERSE_VH } from '@/config/experience';

// Variante « yeux » : repères propres à sa scène (progression `scrollRuntime.universe`, en écrans).

/** Fin de la pause épinglée de la scène des yeux. */
export const UNIVERSE_END = UNIVERSE_VH / 100;
/** Les yeux s'ouvrent une fois le voile presque dissipé. */
export const WAKE_AT = 0.72;

/** Le message de l'univers monte et s'efface (progression du contact). */
export const universeExitFactor = (contact: number) => smoothstep(contact, -0.2, 0.22);
