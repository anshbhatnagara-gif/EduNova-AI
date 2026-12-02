import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Mail } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthLayout, type AuthFeedback } from '../../components/auth/AuthLayout';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<AuthFeedback | null>(null);

  const { sendPasswordReset } = useAuth();

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!email.trim()) {
      setFeedback({
        type: 'error',
        message: 'Please enter the email address associated with your account.',
      });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    const { error } = await sendPasswordReset(email);
    setIsSubmitting(false);

    if (error) {
      setFeedback({ type: 'error', message: error });
      return;
    }

    setFeedback({
      type: 'success',
      message:
        'Password reset link sent! Check your email inbox and follow the link to choose a new password.',
    });
  };

  return (
    <AuthLayout
      title="Forgot Password?"
      subtitle="Enter your email address to receive password reset instructions"
      feedback={feedback}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Input
          id="forgot-email"
          type="email"
          tone="light"
          label="Email Address"
          labelIcon={<Mail className="h-3.5 w-3.5" />}
          placeholder="Enter your email address"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          icon={<Mail className="h-4 w-4" />}
          disabled={isSubmitting}
          hint="We will email you a secure recovery link redirecting back to EduNova AI."
        />

        <Button
          type="submit"
          variant="neon"
          size="lg"
          disabled={isSubmitting}
          leftIcon={<KeyRound className="h-4 w-4" />}
          rightIcon={<ArrowRight className="h-4 w-4" />}
          className="mt-1 w-full"
        >
          {isSubmitting ? 'Sending Link...' : 'Send Reset Instructions'}
        </Button>

        <div className="mt-2 flex items-center gap-3">
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
          <p className="text-center text-xs sm:text-sm text-slate-300">
            Remembered your password?{' '}
            <Link
              to="/login"
              className="font-semibold text-violet-300 transition-colors hover:text-violet-200"
            >
              Back to Sign In
            </Link>
          </p>
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
        </div>
      </form>
    </AuthLayout>
  );
}
