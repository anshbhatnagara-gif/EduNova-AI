import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, Mail, User, UserPlus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthLayout, type AuthFeedback } from '../../components/auth/AuthLayout';
import { GoogleSignInButton } from '../../components/auth/GoogleSignInButton';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';

export function SignupPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [feedback, setFeedback] = useState<AuthFeedback | null>(null);

  const { signUp, signInWithGoogle, isConfigured, oauthError, clearOAuthError } =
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

    if (!fullName.trim() || !email.trim() || !password) {
      setFeedback({
        type: 'error',
        message: 'Please fill in your full name, email address, and password.',
      });
      return;
    }

    if (password.length < 6) {
      setFeedback({
        type: 'error',
        message: 'Password must be at least 6 characters long.',
      });
      return;
    }

    if (password !== confirmPassword) {
      setFeedback({
        type: 'error',
        message: 'Passwords do not match. Please re-enter them carefully.',
      });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    const { error, needsEmailConfirmation } = await signUp(
      fullName,
      email,
      password,
    );
    setIsSubmitting(false);

    if (error) {
      setFeedback({ type: 'error', message: error });
      return;
    }

    if (needsEmailConfirmation) {
      setPassword('');
      setConfirmPassword('');
      setFeedback({
        type: 'success',
        message:
          'Account created! Please check your email inbox to confirm your address before signing in.',
      });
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
      title="Create Account"
      subtitle="Join EduNova AI to begin your personalized learning journey"
      feedback={resolvedFeedback}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5" noValidate>
        <Input
          id="signup-name"
          type="text"
          tone="light"
          label="Full Name"
          labelIcon={<User className="h-3.5 w-3.5" />}
          placeholder="Enter your full name"
          autoComplete="name"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          icon={<User className="h-4 w-4" />}
          disabled={isBusy}
        />

        <Input
          id="signup-email"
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

        <Input
          id="signup-password"
          type={showPassword ? 'text' : 'password'}
          tone="light"
          label="Password"
          labelIcon={<Lock className="h-3.5 w-3.5" />}
          placeholder="Create a password"
          autoComplete="new-password"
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

        <Input
          id="signup-confirm-password"
          type={showPassword ? 'text' : 'password'}
          tone="light"
          label="Confirm Password"
          labelIcon={<Lock className="h-3.5 w-3.5" />}
          placeholder="Confirm your password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          icon={<Lock className="h-4 w-4" />}
          disabled={isBusy}
        />

        <Button
          type="submit"
          variant="neon"
          size="lg"
          disabled={isBusy}
          leftIcon={<UserPlus className="h-4 w-4" />}
          rightIcon={<ArrowRight className="h-4 w-4" />}
          className="mt-1.5 w-full"
        >
          {isSubmitting ? 'Creating Account...' : 'Create Account'}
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
            Already have an account?{' '}
            <Link
              to="/login"
              className="font-semibold text-violet-300 transition-colors hover:text-violet-200"
            >
              Sign in
            </Link>
          </p>
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
        </div>
      </form>
    </AuthLayout>
  );
}
