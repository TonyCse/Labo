'use client';

import type { HTMLAttributes, ReactNode } from 'react';
import { trackSheen } from './GlassButton';

interface GlassPanelProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  refract?: boolean;
}

/** Plaque de verre (Spatial × Liquid Glass) : dépoli, liseré, reflet au survol. */
export function GlassPanel({ children, refract = false, className = '', ...props }: GlassPanelProps) {
  return (
    <div
      className={['glass glass--panel', refract ? 'glass--refract' : '', className].filter(Boolean).join(' ')}
      onPointerMove={trackSheen}
      {...props}
    >
      {children}
    </div>
  );
}
