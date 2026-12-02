import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router-dom';

export type ButtonVariant = 'primary' | 'neon' | 'secondary' | 'ghost' | 'outline';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface BaseButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  className?: string;
  children: ReactNode;
}

const VARIANT_STYLES: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-r from-violet-600 via-purple-600 to-indigo-600 text-white border border-violet-400/35 shadow-[0_10px_30px_-10px_rgba(124,58,237,0.75)] hover:from-violet-500 hover:via-purple-500 hover:to-indigo-500 hover:shadow-[0_16px_38px_-10px_rgba(139,92,246,0.85)] active:translate-y-0',
  neon:
    'bg-gradient-to-r from-[#8b3dff] via-[#6d4aff] to-[#3b5bfe] text-white border border-violet-300/30 shadow-[0_12px_32px_-8px_rgba(99,102,241,0.8)] hover:from-[#9d5cff] hover:via-[#7c5cff] hover:to-[#4f6dff] hover:-translate-y-0.5 hover:shadow-[0_16px_38px_-8px_rgba(124,58,237,0.9)] active:translate-y-0',
  secondary:
    'bg-white/[0.06] text-slate-100 border border-white/15 backdrop-blur-md hover:bg-white/[0.11] hover:border-violet-300/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]',
  outline:
    'bg-transparent text-violet-200 border border-violet-400/35 hover:bg-violet-500/15 hover:border-violet-300/60',
  ghost:
    'bg-transparent text-slate-200 border border-transparent hover:bg-white/[0.06] hover:text-white',
};

const SIZE_STYLES: Record<ButtonSize, string> = {
  sm: 'px-3.5 py-2 text-xs sm:text-sm gap-1.5 rounded-lg',
  md: 'px-5 py-2.5 text-sm gap-2 rounded-xl',
  lg: 'px-6 py-3.5 text-sm sm:text-base gap-2.5 rounded-xl',
};

function getButtonClasses(
  variant: ButtonVariant,
  size: ButtonSize,
  className: string,
): string {
  return [
    'inline-flex items-center justify-center font-medium transition-all duration-200 cursor-pointer select-none whitespace-nowrap',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050816]',
    'disabled:opacity-50 disabled:pointer-events-none',
    VARIANT_STYLES[variant],
    SIZE_STYLES[size],
    className,
  ].join(' ');
}

export type ButtonProps = BaseButtonProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof BaseButtonProps>;

export function Button({
  variant = 'primary',
  size = 'md',
  leftIcon,
  rightIcon,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={getButtonClasses(variant, size, className)}
      {...rest}
    >
      {leftIcon && <span className="shrink-0">{leftIcon}</span>}
      <span>{children}</span>
      {rightIcon && <span className="shrink-0">{rightIcon}</span>}
    </button>
  );
}

export type ButtonLinkProps = BaseButtonProps &
  Omit<LinkProps, keyof BaseButtonProps>;

export function ButtonLink({
  variant = 'primary',
  size = 'md',
  leftIcon,
  rightIcon,
  className = '',
  children,
  ...rest
}: ButtonLinkProps) {
  return (
    <Link className={getButtonClasses(variant, size, className)} {...rest}>
      {leftIcon && <span className="shrink-0">{leftIcon}</span>}
      <span>{children}</span>
      {rightIcon && <span className="shrink-0">{rightIcon}</span>}
    </Link>
  );
}
