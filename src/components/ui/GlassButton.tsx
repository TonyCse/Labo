'use client';

import type { ComponentProps, PointerEvent, ReactNode } from 'react';

/** Reflet qui suit le pointeur : variable CSS posée directement (aucun re-render). */
export function trackSheen(event: PointerEvent<HTMLElement>) {
  const rect = event.currentTarget.getBoundingClientRect();
  event.currentTarget.style.setProperty('--px', ((event.clientX - rect.left) / rect.width).toFixed(3));
}

interface GlassButtonProps extends ComponentProps<'button'> {
  children: ReactNode;
  icon?: boolean;
  refract?: boolean;
}

export function GlassButton({ children, icon = false, refract = false, className = '', ...props }: GlassButtonProps) {
  const classes = [
    'glass glass--pill glass-button',
    icon ? 'glass-button--icon' : '',
    refract ? 'glass--refract' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button type="button" className={classes} onPointerMove={trackSheen} {...props}>
      {children}
    </button>
  );
}
