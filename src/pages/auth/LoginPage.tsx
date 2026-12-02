import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, LogIn, Mail } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthLayout, type AuthFeedback } from '../../components/auth/AuthLayout';
import { GoogleSignInButton } from '../../components/auth/GoogleSignInButton';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';

export function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [feedback, setFeedback] = useState<AuthFeedback | null>(null);

  const { signIn, signInWithGoogle, isConfigured, oauthError, clearOAuthError } =
    useAuth();
  const navigate = useNavigate();

  const resolvedFeedback: AuthFeedback | null =
    feedback ??
    (oauthError
      ? { type: 'error', message: oauthError }
      : !isConfigured
        ? {
            type: 'error',
            message:
              'Supabase environment variables are missing. Configure your Supabase URL and Publishable Key.',
          }
        : null);

  const isBusy = isSubmitting || isGoogleLoading;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearOAuthError();
    if (!email.trim() || !password) {
      setFeedback({
        type: 'error',
        message: 'Please enter both your email address and password.',
      });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    const { error } = await signIn(email, password);
    setIsSubmitting(false);

    if (error) {
      setFeedback({ type: 'error', message: error });
      return;
    }

    navigate('/dashboard', { replace: true });
  };

  const handleGoogleSignIn = async () => {
    clearOAuthError();
    setFeedback(null);
    setIsGoogleLoading(true);

    const { error } = await signInWithGoogle();
    if (error) {
      setIsGoogleLoading(false);
      setFeedback({ type: 'error', message: error });
    }
  };

  return (
    <AuthLayout
      title="Welcome Back!"
      subtitle="Sign in to continue your learning journey"
      feedback={resolvedFeedback}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Input
          id="login-email"
          type="email"
          tone="light"
          label="Email Address"
          labelIcon={<Mail className="h-3.5 w-3.5" />}
          placeholder="Enter your email address"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          icon={<Mail className="h-4 w-4" />}
          disabled={isBusy}
        />

        <div className="flex flex-col gap-1.5">
          <Input
            id="login-password"
            type={showPassword ? 'text' : 'password'}
            tone="light"
            label="Password"
            labelIcon={<Lock className="h-3.5 w-3.5" />}
            placeholder="Enter your password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            icon={<Lock className="h-4 w-4" />}
            disabled={isBusy}
            rightSlot={
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="rounded-md p-1 text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            }
          />
          <div className="flex justify-end pt-0.5">
            <Link
              to="/forgot-password"
              className="text-xs font-semibold text-violet-300 transition-colors hover:text-violet-200"
            >
              Forgot password?
            </Link>
          </div>
        </div>

        <Button
          type="submit"
          variant="neon"
          size="lg"
          disabled={isBusy}
          leftIcon={<LogIn className="h-4 w-4" />}
          rightIcon={<ArrowRight className="h-4 w-4" />}
          className="mt-1 w-full"
        >
          {isSubmitting ? 'Signing In...' : 'Sign In'}
        </Button>

        <div className="flex items-center gap-3">
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            or
          </span>
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
        </div>

        <GoogleSignInButton
          onClick={handleGoogleSignIn}
          isLoading={isGoogleLoading}
          disabled={isSubmitting}
        />

        <div className="mt-1 flex items-center gap-3">
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
          <p className="text-center text-xs sm:text-sm text-slate-300">
            New to EduNova AI?{' '}
            <Link
              to="/signup"
              className="font-semibold text-violet-300 transition-colors hover:text-violet-200"
            >
              Create an account
            </Link>
          </p>
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
        </div>
      </form>
    </AuthLayout>
  );
}
