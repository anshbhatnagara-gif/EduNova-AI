import type { ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { Logo } from '../ui/Logo';
import { AuthEducationIllustration } from './AuthEducationIllustration';

export interface AuthFeedback {
  type: 'error' | 'success' | 'info';
  message: string;
}

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  feedback?: AuthFeedback | null;
  children: ReactNode;
}

const AMBIENT_STARS = [
  { top: '8%', left: '12%', size: 'h-1 w-1', tone: 'bg-white/75' },
  { top: '14%', left: '28%', size: 'h-1.5 w-1.5', tone: 'bg-violet-300/80' },
  { top: '22%', left: '78%', size: 'h-1 w-1', tone: 'bg-sky-300/75' },
  { top: '10%', left: '88%', size: 'h-1.5 w-1.5', tone: 'bg-white/60' },
  { top: '42%', left: '6%', size: 'h-1 w-1', tone: 'bg-violet-200/70' },
  { top: '65%', left: '93%', size: 'h-1.5 w-1.5', tone: 'bg-sky-300/75' },
  { top: '84%', left: '16%', size: 'h-1 w-1', tone: 'bg-violet-300/70' },
  { top: '88%', left: '74%', size: 'h-1 w-1', tone: 'bg-white/70' },
];

const FEEDBACK_STYLES: Record<AuthFeedback['type'], string> = {
  error:
    'border-rose-400/40 bg-rose-500/15 text-rose-100',
  success:
    'border-emerald-400/40 bg-emerald-500/15 text-emerald-100',
  info:
    'border-violet-400/35 bg-violet-600/20 text-slate-200',
};

export function AuthLayout({
  title,
  subtitle,
  feedback,
  children,
}: AuthLayoutProps) {
  const activeFeedback: AuthFeedback = feedback ?? {
    type: 'info',
    message:
      'Secured with Supabase Authentication. Enter your account details below to continue.',
  };

  const FeedbackIcon =
    activeFeedback.type === 'error'
      ? AlertCircle
      : activeFeedback.type === 'success'
        ? CheckCircle2
        : Info;

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-x-clip bg-[#04071d] px-4 py-8 text-slate-100 sm:px-6 lg:px-8">
      {/* Ambient Cosmic Backdrop, Stars & Neon Ribbons */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_65%_at_20%_25%,rgba(139,92,246,0.24),transparent_65%),radial-gradient(ellipse_70%_65%_at_82%_70%,rgba(37,99,235,0.28),transparent_65%)]" />

        {/* Sweeping Neon Ribbons */}
        <svg
          viewBox="0 0 1440 900"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full opacity-75"
        >
          <defs>
            <linearGradient
              id="auth-ribbon-top"
              x1="0%"
              y1="30%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor="#9333EA" stopOpacity="0.65" />
              <stop offset="50%" stopColor="#6366F1" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.7" />
            </linearGradient>
            <linearGradient
              id="auth-ribbon-bottom"
              x1="0%"
              y1="100%"
              x2="100%"
              y2="60%"
            >
              <stop offset="0%" stopColor="#A855F7" stopOpacity="0.7" />
              <stop offset="55%" stopColor="#4F46E5" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#2563EB" stopOpacity="0.7" />
            </linearGradient>
          </defs>
          <path
            d="M-80 260 C 320 40, 820 220, 1520 -40"
            stroke="url(#auth-ribbon-top)"
            strokeWidth="3.5"
            fill="none"
          />
          <path
            d="M-80 860 C 420 700, 960 920, 1540 670"
            stroke="url(#auth-ribbon-bottom)"
            strokeWidth="4"
            fill="none"
          />
        </svg>

        {AMBIENT_STARS.map((star, index) => (
          <span
            key={index}
            style={{ top: star.top, left: star.left }}
            className={`absolute rounded-full ${star.size} ${star.tone} shadow-[0_0_8px_currentColor]`}
          />
        ))}
      </div>

      {/* Centered Glowing Two-Column Glassmorphism Card */}
      <div className="relative z-10 w-full max-w-[960px] rounded-[24px] bg-gradient-to-br from-violet-400/75 via-indigo-400/50 to-sky-400/75 p-[1.5px] shadow-[0_0_65px_-14px_rgba(139,92,246,0.6),0_0_80px_-18px_rgba(37,99,235,0.5)]">
        <div className="relative grid grid-cols-1 overflow-hidden rounded-[22.5px] bg-gradient-to-br from-[#0e1237]/92 via-[#090d2a]/95 to-[#071135]/95 backdrop-blur-2xl md:grid-cols-12">
          {/* Left Panel: Educational AI Illustration + Slogan */}
          <section
            aria-label="EduNova AI Overview"
            className="relative flex flex-col justify-between overflow-hidden border-b border-white/12 bg-gradient-to-b from-[#11153f]/75 via-[#0b0e30]/85 to-[#160b3d]/90 px-7 py-8 sm:px-9 sm:py-10 md:col-span-5 md:border-b-0 md:border-r md:border-white/15"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-16 -left-16 h-56 w-56 rounded-full bg-purple-600/35 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-purple-600/20 via-indigo-600/5 to-transparent"
            />

            <div className="relative z-10 flex flex-1 items-center justify-center">
              <AuthEducationIllustration />
            </div>

            <div className="relative z-10 mt-6">
              <h2 className="font-display text-[1.75rem] font-extrabold leading-[1.15] tracking-tight text-white sm:text-[1.95rem]">
                Learn Smarter.
                <br />
                Achieve{' '}
                <span className="bg-gradient-to-r from-[#a855f7] via-[#9333ea] to-[#818cf8] bg-clip-text text-transparent">
                  More.
                </span>
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-300/90">
                Your Intelligent
                <br />
                Learning Companion.
              </p>
            </div>
          </section>

          {/* Right Panel: Brand Logo + Heading + Feedback/Info + Auth Form */}
          <main className="relative flex flex-col justify-center overflow-hidden px-6 py-8 sm:px-10 sm:py-10 md:col-span-7 lg:px-12 lg:py-11">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-blue-600/20 blur-3xl"
            />

            <div className="relative z-10 mx-auto flex w-full max-w-[420px] flex-col gap-5">
              <div className="flex flex-col items-center text-center">
                <Logo
                  size="lg"
                  variant="graduation"
                  to="/login"
                  ariaLabel="EduNova AI"
                />

                <h1 className="mt-5 font-display text-3xl font-extrabold tracking-tight text-white sm:text-[2.15rem]">
                  {title}
                </h1>
                <p className="mt-1.5 text-sm text-slate-300/90">{subtitle}</p>
              </div>

              <div
                role={activeFeedback.type === 'error' ? 'alert' : 'status'}
                className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-xs leading-relaxed shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] ${FEEDBACK_STYLES[activeFeedback.type]}`}
              >
                <FeedbackIcon className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{activeFeedback.message}</span>
              </div>

              {children}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
}
