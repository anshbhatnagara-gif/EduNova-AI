import type { HTMLAttributes, ReactNode } from 'react';
import type { FeatureAccent } from '../../types/theme';

type GlowTone = FeatureAccent | 'none';
type PaddingScale = 'sm' | 'md' | 'lg';

interface GlassCardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  hoverable?: boolean;
  glowTone?: GlowTone;
  padding?: PaddingScale;
}

const PADDING_CLASSES: Record<PaddingScale, string> = {
  sm: 'p-4 sm:p-5',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

const GLOW_STRIP: Record<GlowTone, string> = {
  violet: 'from-violet-500/35 via-purple-400/20 to-transparent',
  cyan: 'from-sky-400/35 via-cyan-300/15 to-transparent',
  indigo: 'from-indigo-400/35 via-violet-400/20 to-transparent',
  fuchsia: 'from-fuchsia-400/35 via-purple-400/20 to-transparent',
  none: '',
};

export function GlassCard({
  children,
  hoverable = false,
  glowTone = 'none',
  padding = 'md',
  className = '',
  ...rest
}: GlassCardProps) {
  return (
    <div
      className={`relative overflow-hidden rounded-2xl glass-surface ${
        hoverable ? 'glass-card-hover' : ''
      } ${PADDING_CLASSES[padding]} ${className}`}
      {...rest}
    >
      {glowTone !== 'none' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r ${GLOW_STRIP[glowTone]}`}
        />
      )}
      {children}
    </div>
  );
}
