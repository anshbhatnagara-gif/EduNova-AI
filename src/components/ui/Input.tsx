import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  labelIcon?: ReactNode;
  id: string;
  icon?: ReactNode;
  rightSlot?: ReactNode;
  hint?: string;
  tone?: 'dark' | 'light';
}

export function Input({
  label,
  labelIcon,
  id,
  icon,
  rightSlot,
  hint,
  tone = 'dark',
  className = '',
  ...rest
}: InputProps) {
  const isLight = tone === 'light';

  const inputClasses = isLight
    ? 'border-white/25 bg-[#eef2ff] text-slate-900 placeholder:text-slate-500 shadow-[inset_0_1px_2px_rgba(15,23,42,0.08)] focus:border-violet-400 focus:ring-violet-400/40'
    : 'border-white/12 bg-[#070b20]/80 text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:ring-violet-400/30';

  const iconColor = isLight ? 'text-slate-600' : 'text-slate-400';

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-100"
      >
        {labelIcon && <span className="text-slate-200">{labelIcon}</span>}
        <span>{label}</span>
      </label>

      <div className="relative flex items-center">
        {icon && (
          <span className={`pointer-events-none absolute left-3.5 ${iconColor}`}>
            {icon}
          </span>
        )}
        <input
          id={id}
          className={`w-full rounded-xl border py-3 text-sm transition-colors focus:outline-none focus:ring-2 ${inputClasses} ${
            icon ? 'pl-10' : 'pl-3.5'
          } ${rightSlot ? 'pr-11' : 'pr-3.5'} ${className}`}
          {...rest}
        />
        {rightSlot && (
          <span className="absolute right-2.5 flex items-center">{rightSlot}</span>
        )}
      </div>

      {hint && <p className="text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  id: string;
  hint?: string;
}

export function Textarea({
  label,
  id,
  hint,
  className = '',
  ...rest
}: TextareaProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className="text-xs font-semibold tracking-wide text-slate-200"
      >
        {label}
      </label>
      <textarea
        id={id}
        className={`w-full rounded-xl border border-white/12 bg-[#070b20]/80 p-3.5 text-sm text-white placeholder:text-slate-500 transition-colors focus:border-violet-400/60 focus:outline-none focus:ring-2 focus:ring-violet-400/30 ${className}`}
        {...rest}
      />
      {hint && <p className="text-xs text-slate-400">{hint}</p>}
    </div>
  );
}
