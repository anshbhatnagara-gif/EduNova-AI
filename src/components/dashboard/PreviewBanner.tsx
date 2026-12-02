import { Info } from 'lucide-react';

interface PreviewBannerProps {
  message: string;
}

export function PreviewBanner({ message }: PreviewBannerProps) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-violet-400/25 bg-violet-500/10 px-4 py-3 text-xs sm:text-sm leading-relaxed text-slate-200">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
      <span>{message}</span>
    </div>
  );
}
