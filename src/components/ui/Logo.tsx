import { useId } from 'react';
import { Link } from 'react-router-dom';

interface LogoProps {
  showTagline?: boolean;
  onClick?: () => void;
  size?: 'sm' | 'md' | 'lg';
  to?: string;
  ariaLabel?: string;
  variant?: 'spark' | 'graduation';
}

export function Logo({
  showTagline = false,
  onClick,
  size = 'md',
  to = '/login',
  ariaLabel = 'EduNova AI',
  variant = 'spark',
}: LogoProps) {
  const gradientId = useId();
  const secondaryGradId = useId();

  const iconBoxSize =
    size === 'sm'
      ? 'h-8 w-8 rounded-lg'
      : size === 'lg'
        ? 'h-12 w-12 rounded-xl'
        : 'h-10 w-10 rounded-xl';
  const wordSize =
    size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl sm:text-[1.75rem]' : 'text-xl';

  return (
    <Link
      to={to}
      onClick={onClick}
      className="group inline-flex items-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050816] rounded-xl"
      aria-label={ariaLabel}
    >
      {variant === 'graduation' ? (
        <span className="relative flex h-11 w-11 shrink-0 items-center justify-center transition-transform duration-300 group-hover:scale-105">
          <svg
            viewBox="0 0 48 48"
            fill="none"
            className="h-11 w-11 drop-shadow-[0_0_16px_rgba(124,58,237,0.65)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id={gradientId}
                x1="6"
                y1="6"
                x2="42"
                y2="24"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#38BDF8" />
                <stop offset="50%" stopColor="#8B5CF6" />
                <stop offset="100%" stopColor="#C084FC" />
              </linearGradient>
              <linearGradient
                id={secondaryGradId}
                x1="8"
                y1="24"
                x2="40"
                y2="42"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#6366F1" />
                <stop offset="100%" stopColor="#38BDF8" />
              </linearGradient>
            </defs>
            {/* Graduation Cap Top */}
            <path
              d="M24 6L42 15L24 24L6 15L24 6Z"
              fill={`url(#${gradientId})`}
            />
            {/* Open Book Wings Below */}
            <path
              d="M9 22C15 23 20 26 24 31C28 26 33 23 39 22V32C33 34 28 37 24 41C20 37 15 34 9 32V22Z"
              fill={`url(#${secondaryGradId})`}
            />
            {/* Tassel & Spark */}
            <path
              d="M38 17V27"
              stroke="#A78BFA"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="38" cy="28.5" r="2" fill="#7DD3FC" />
            <circle cx="34" cy="9" r="1.4" fill="#EDE9FE" />
          </svg>
        </span>
      ) : (
        <span
          className={`relative flex ${iconBoxSize} shrink-0 items-center justify-center bg-gradient-to-br from-violet-500 via-purple-600 to-indigo-700 p-[1px] shadow-[0_0_24px_-4px_rgba(124,58,237,0.7)] transition-transform duration-300 group-hover:scale-105`}
        >
          <span className="flex h-full w-full items-center justify-center rounded-[inherit] bg-[#0a0f29]/90">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              className="h-5 w-5 text-violet-200"
              aria-hidden="true"
            >
              <path
                d="M12 2.5L14.3 8.9L20.5 11.2L14.3 13.5L12 19.9L9.7 13.5L3.5 11.2L9.7 8.9L12 2.5Z"
                fill={`url(#${gradientId})`}
              />
              <circle cx="18.5" cy="5.5" r="1.4" fill="#7DD3FC" />
              <defs>
                <linearGradient
                  id={gradientId}
                  x1="3.5"
                  y1="2.5"
                  x2="20.5"
                  y2="19.9"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop stopColor="#EDE9FE" />
                  <stop offset="0.55" stopColor="#A78BFA" />
                  <stop offset="1" stopColor="#38BDF8" />
                </linearGradient>
              </defs>
            </svg>
          </span>
        </span>
      )}

      <span className="flex flex-col leading-tight">
        <span
          className={`font-display ${wordSize} font-extrabold tracking-tight text-white`}
        >
          EduNova{' '}
          <span
            className={
              variant === 'graduation'
                ? 'bg-gradient-to-r from-violet-400 to-purple-500 bg-clip-text text-transparent'
                : 'bg-gradient-to-r from-violet-300 via-purple-300 to-sky-300 bg-clip-text text-transparent'
            }
          >
            AI
          </span>
        </span>
        {showTagline && (
          <span className="text-[11px] font-medium tracking-wide text-slate-400">
            Your Intelligent Learning Companion.
          </span>
        )}
      </span>
    </Link>
  );
}
