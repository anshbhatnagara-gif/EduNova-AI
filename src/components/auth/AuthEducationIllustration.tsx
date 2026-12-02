import { useId } from 'react';
import { BookOpen, BrainCircuit, TrendingUp } from 'lucide-react';

export function AuthEducationIllustration() {
  const id = useId();
  const topBookGrad = `${id}-top-book`;
  const bottomBookGrad = `${id}-bottom-book`;
  const capTopGrad = `${id}-cap-top`;
  const capBaseGrad = `${id}-cap-base`;
  const ringGrad = `${id}-ring`;

  return (
    <div
      className="relative mx-auto flex w-full max-w-[260px] sm:max-w-[290px] items-center justify-center py-4 select-none"
      aria-hidden="true"
    >
      {/* Ambient Neon Backlight */}
      <div className="pointer-events-none absolute inset-4 rounded-full bg-gradient-to-tr from-purple-600/35 via-violet-500/20 to-blue-500/30 blur-2xl" />

      {/* Floating Neon Holographic Education Icons */}
      <span className="animate-float-slow absolute left-2 top-3 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-300 shadow-[0_0_24px_-4px_rgba(56,189,248,0.65)] backdrop-blur-sm">
        <BookOpen className="h-5 w-5" />
      </span>

      <span className="animate-float-slow absolute right-3 top-2 inline-flex h-12 w-12 items-center justify-center rounded-full border border-indigo-400/35 bg-indigo-500/15 text-sky-300 shadow-[0_0_28px_-4px_rgba(99,102,241,0.75)] backdrop-blur-sm [animation-delay:0.8s]">
        <BrainCircuit className="h-6 w-6" />
      </span>

      <span className="animate-float-slow absolute right-1 top-24 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-blue-400/30 bg-blue-500/10 text-sky-300 shadow-[0_0_22px_-4px_rgba(59,130,246,0.65)] backdrop-blur-sm [animation-delay:1.4s]">
        <TrendingUp className="h-4 w-4" />
      </span>

      {/* 3D Isometric Books, Graduation Cap & Glowing Orbital Ring */}
      <svg
        viewBox="0 0 280 240"
        fill="none"
        className="relative z-10 h-auto w-full drop-shadow-[0_18px_35px_rgba(91,33,182,0.5)]"
      >
        <defs>
          <linearGradient id={bottomBookGrad} x1="45" y1="148" x2="230" y2="205" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#8B5CF6" />
            <stop offset="50%" stopColor="#6D28D9" />
            <stop offset="100%" stopColor="#2563EB" />
          </linearGradient>
          <linearGradient id={topBookGrad} x1="55" y1="118" x2="225" y2="176" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A78BFA" />
            <stop offset="55%" stopColor="#7C3AED" />
            <stop offset="100%" stopColor="#3B82F6" />
          </linearGradient>
          <linearGradient id={capTopGrad} x1="80" y1="55" x2="205" y2="120" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#6366F1" />
            <stop offset="50%" stopColor="#312E81" />
            <stop offset="100%" stopColor="#1E1B4B" />
          </linearGradient>
          <linearGradient id={capBaseGrad} x1="100" y1="95" x2="180" y2="132" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4338CA" />
            <stop offset="100%" stopColor="#1E1B4B" />
          </linearGradient>
          <linearGradient id={ringGrad} x1="22" y1="145" x2="258" y2="165" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C084FC" stopOpacity="0.9" />
            <stop offset="50%" stopColor="#60A5FA" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#A855F7" stopOpacity="0.9" />
          </linearGradient>
        </defs>

        {/* Soft Floor Shadow */}
        <ellipse cx="142" cy="212" rx="88" ry="18" fill="#1E1B4B" opacity="0.65" />

        {/* Back Orbital Ring Arc */}
        <path
          d="M 28 156 C 48 122, 232 122, 252 156"
          stroke={`url(#${ringGrad})`}
          strokeWidth="1.5"
          strokeOpacity="0.45"
          fill="none"
        />

        {/* Bottom Book */}
        <g>
          {/* Bottom cover */}
          <path
            d="M46 168 L138 206 L232 174 L142 140 Z"
            fill="#1E1B4B"
            stroke="#8B5CF6"
            strokeOpacity="0.5"
            strokeWidth="1"
          />
          {/* Pages side */}
          <path
            d="M48 154 L138 190 L226 160 L226 173 L138 203 L48 167 Z"
            fill="#E0E7FF"
          />
          <path
            d="M138 190 L226 160 L226 173 L138 203 Z"
            fill="#C7D2FE"
          />
          {/* Spine & Top Cover */}
          <path
            d="M46 151 L138 188 L230 157 L140 124 Z"
            fill={`url(#${bottomBookGrad})`}
            stroke="#C4B5FD"
            strokeOpacity="0.55"
            strokeWidth="1"
          />
          {/* Glowing Edge Highlight */}
          <path
            d="M46 151 L138 188 L230 157"
            stroke="#A5B4FC"
            strokeWidth="1.5"
            strokeOpacity="0.8"
            fill="none"
          />
        </g>

        {/* Top Book */}
        <g>
          {/* Pages */}
          <path
            d="M54 128 L142 162 L222 135 L222 148 L142 176 L54 141 Z"
            fill="#EEF2FF"
          />
          <path
            d="M142 162 L222 135 L222 148 L142 176 Z"
            fill="#C7D2FE"
          />
          {/* Top Cover */}
          <path
            d="M52 125 L142 160 L224 132 L136 100 Z"
            fill={`url(#${topBookGrad})`}
            stroke="#DDD6FE"
            strokeOpacity="0.7"
            strokeWidth="1"
          />
          {/* Spine accent */}
          <path
            d="M52 125 L52 140 L142 176 L142 160 Z"
            fill="#6D28D9"
            fillOpacity="0.85"
          />
        </g>

        {/* Graduation Cap */}
        <g>
          {/* Cap Crown */}
          <path
            d="M100 94 L100 116 C100 124, 178 124, 178 116 L178 94 Z"
            fill={`url(#${capBaseGrad})`}
            stroke="#6366F1"
            strokeOpacity="0.6"
            strokeWidth="1"
          />
          {/* Mortarboard Top Diamond */}
          <path
            d="M72 88 L140 58 L208 88 L140 118 Z"
            fill={`url(#${capTopGrad})`}
            stroke="#818CF8"
            strokeOpacity="0.75"
            strokeWidth="1.2"
          />
          {/* Cap Center Button */}
          <ellipse cx="140" cy="87" rx="4.5" ry="2.5" fill="#FBBF24" />
          {/* Golden Tassel Cord & Tassel */}
          <path
            d="M140 87 L94 103 L91 124"
            stroke="#FBBF24"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M88 123 L94 123 L97 140 L85 140 Z"
            fill="#F59E0B"
            stroke="#FDE68A"
            strokeWidth="0.8"
          />
        </g>

        {/* Front Glowing Orbital Ring Arc & Sparkles */}
        <path
          d="M 28 156 C 48 192, 232 192, 252 156"
          stroke={`url(#${ringGrad})`}
          strokeWidth="2"
          fill="none"
        />
        <circle cx="38" cy="166" r="2.8" fill="#E9D5FF" />
        <circle cx="242" cy="166" r="2.5" fill="#7DD3FC" />
        <circle cx="144" cy="183" r="2" fill="#F0ABFC" />
        <circle cx="72" cy="64" r="1.8" fill="#C4B5FD" />
        <circle cx="212" cy="112" r="1.8" fill="#7DD3FC" />
      </svg>
    </div>
  );
}
