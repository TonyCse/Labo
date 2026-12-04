import * as THREE from 'three';
import { FLASK_INNER_PROFILE, FLASK_OUTER_PROFILE, type ProfilePoint } from './flask.constants';

// Géométries de révolution construites à partir des profils mesurés sur le modèle
// (cf. scripts/prepare-flask.mjs). Elles servent de fallback procédural et de
// formes auxiliaires (liquide, liseré néon, zone de survol).

type Profile = readonly ProfilePoint[];

const toVectors = (profile: Profile) => profile.map(([r, y]) => new THREE.Vector2(r, y));

/** Paroi extérieure seule : zone de survol, coque du liseré néon, silhouette. */
export function createOuterShellGeometry(segments = 96): THREE.LatheGeometry {
  return new THREE.LatheGeometry(toVectors(FLASK_OUTER_PROFILE), segments);
}

/**
 * Fiole procédurale à double paroi (fallback du GLB) : section fermée parcourue
 * paroi extérieure (bas → haut) puis paroi intérieure (haut → bas) ; la lèvre fait la jonction.
 */
export function createGlassGeometry(segments = 128): THREE.LatheGeometry {
  const outer = toVectors(FLASK_OUTER_PROFILE);
  const inner = toVectors(FLASK_INNER_PROFILE).reverse();
  return new THREE.LatheGeometry([...outer, ...inner], segments);
}

/** Coupe un profil (y croissant) à la hauteur maxY, en interpolant le dernier point. */
function cutProfile(profile: Profile, maxY: number): ProfilePoint[] {
  const out: ProfilePoint[] = [];
  for (let i = 0; i < profile.length; i++) {
    const [r, y] = profile[i];
    if (y <= maxY) {
      out.push([r, y]);
      continue;
    }
    const [pr, py] = profile[Math.max(i - 1, 0)];
    const t = (maxY - py) / (y - py || 1);
    out.push([pr + (r - pr) * t, maxY]);
    break;
  }
  return out;
}

/** Décale un profil intérieur vers la cavité (normale 2D orientée vers l'axe / le centre). */
function offsetInward(profile: ProfilePoint[], margin: number): ProfilePoint[] {
  return profile.map(([r, y], i) => {
    const [r0, y0] = profile[Math.max(i - 1, 0)];
    const [r1, y1] = profile[Math.min(i + 1, profile.length - 1)];
    const dx = r1 - r0;
    const dy = y1 - y0;
    const len = Math.hypot(dx, dy) || 1;
    // Profil parcouru vers le haut : (-dy, dx) pointe vers la cavité
    const nr = -dy / len;
    const ny = dx / len;
    return [i === 0 ? 0 : Math.max(r + nr * margin, 0), y + ny * margin] as const;
  });
}

/**
 * Volume du liquide : paroi intérieure décalée de `margin`, coupée à `topY` puis fermée.
 * La surface libre est découpée dans le shader : le volume doit rester fermé pour que
 * ses faces arrière dessinent le « couvercle » du liquide.
 */
export function createLiquidGeometry({
  margin,
  topY,
  segments = 96,
}: {
  margin: number;
  topY: number;
  segments?: number;
}): THREE.LatheGeometry {
  const profile = offsetInward(cutProfile(FLASK_INNER_PROFILE, topY), margin);
  const [, lastY] = profile[profile.length - 1];
  profile.push([0, lastY]);
  return new THREE.LatheGeometry(toVectors(profile), segments);
}
