import type { LucideIcon } from 'lucide-react';
import { ACCENT_ICON_CLASSES } from '../../data/accentStyles';
import type { FeatureAccent } from '../../types/theme';
import { GlassCard } from './GlassCard';

interface StatCardProps {
  label: string;
  value: string;
  caption: string;
  icon: LucideIcon;
  accent?: FeatureAccent;
}

export function StatCard({
  label,
  value,
  caption,
  icon: Icon,
  accent = 'violet',
}: StatCardProps) {
  return (
    <GlassCard hoverable glowTone={accent} padding="md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            {label}
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-white sm:text-3xl">
            {value}
          </p>
        </div>
        <span
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${ACCENT_ICON_CLASSES[accent]}`}
        >
          <Icon className="h-5 w-5" />
        </span>
      </div>
      <p className="mt-3 text-xs text-slate-400">{caption}</p>
    </GlassCard>
  );
}
