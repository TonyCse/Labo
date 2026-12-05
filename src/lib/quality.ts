import type { QualityTier } from '@/config/experience';

/** Estime le niveau de qualité de départ (le PerformanceMonitor l'ajuste ensuite). */
export function detectQualityTier(): QualityTier {
  if (typeof window === 'undefined') return 'high';
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const smallScreen = Math.min(window.screen.width, window.screen.height) < 820;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const memory = nav.deviceMemory ?? 8;
  const cores = navigator.hardwareConcurrency ?? 8;
  if (memory <= 3 || cores <= 4) return 'low';
  if (coarse || smallScreen) return 'medium';
  return 'high';
}

export function lowerTier(tier: QualityTier): QualityTier {
  return tier === 'high' ? 'medium' : 'low';
}

export function raiseTier(tier: QualityTier): QualityTier {
  return tier === 'low' ? 'medium' : 'high';
}

/** WebGL2 disponible ? (sinon : visuel statique + contenu DOM complet). */
export function supportsWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    const ok = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
