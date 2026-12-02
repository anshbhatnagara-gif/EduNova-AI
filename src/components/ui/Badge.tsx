import type { ReactNode } from 'react';

type BadgeVariant = 'purple' | 'cyan' | 'neutral';

interface BadgeProps {
  children: ReactNode;
  variant?: BadgeVariant;
  icon?: ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  purple:
    'border-violet-400/25 bg-violet-500/12 text-violet-200 shadow-[0_0_24px_-8px_rgba(139,92,246,0.6)]',
  cyan:
    'border-sky-400/25 bg-sky-500/10 text-sky-200 shadow-[0_0_24px_-8px_rgba(56,189,248,0.5)]',
  neutral:
    'border-white/12 bg-white/[0.05] text-slate-200',
};

export function Badge({
  children,
  variant = 'purple',
  icon,
  className = '',
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium tracking-wide backdrop-blur-md ${VARIANT_CLASSES[variant]} ${className}`}
    >
      {icon && <span className="shrink-0 text-current">{icon}</span>}
      <span>{children}</span>
    </span>
  );
}
