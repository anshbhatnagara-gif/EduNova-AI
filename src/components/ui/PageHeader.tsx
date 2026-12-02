import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from './Badge';

interface PageHeaderProps {
  title: string;
  description: string;
  eyebrow: string;
  icon?: LucideIcon;
  actions?: ReactNode;
}

export function PageHeader({
  title,
  description,
  eyebrow,
  icon: Icon,
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-4 border-b border-white/10 pb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-2.5 min-w-0">
        <Badge
          variant="purple"
          icon={Icon ? <Icon className="h-3.5 w-3.5 text-violet-300" /> : undefined}
          className="w-fit"
        >
          {eyebrow}
        </Badge>
        <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          {title}
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-slate-300/90 sm:text-base">
          {description}
        </p>
      </div>

      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          {actions}
        </div>
      )}
    </div>
  );
}
