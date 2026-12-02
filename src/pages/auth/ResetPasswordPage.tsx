import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AuthLayout, type AuthFeedback } from '../../components/auth/AuthLayout';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useAuth } from '../../context/AuthContext';

export function ResetPasswordPage() {
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<AuthFeedback | null>(null);

  const { updatePassword, session, isPasswordRecovery } = useAuth();

  const resolvedFeedback: AuthFeedback | null =
    feedback ??
    (!session && !isPasswordRecovery
      ? {
          type: 'info',
          message:
            'Open this page from your Supabase password reset email link to authorize updating your password.',
        }
      : null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (newPassword.length < 6) {
      setFeedback({
        type: 'error',
        message: 'New password must be at least 6 characters long.',
      });
      return;
    }

    if (newPassword !== confirmPassword) {
      setFeedback({
        type: 'error',
        message: 'Passwords do not match. Please confirm your new password.',
      });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);

    const { error } = await updatePassword(newPassword);
    setIsSubmitting(false);

    if (error) {
      setFeedback({ type: 'error', message: error });
      return;
    }

    setNewPassword('');
    setConfirmPassword('');
    setFeedback({
      type: 'success',
      message:
        'Password updated successfully! You can now continue to your dashboard or sign in.',
    });
  };

  return (
    <AuthLayout
      title="Reset Password"
      subtitle="Choose a new password for your EduNova AI account"
      feedback={resolvedFeedback}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Input
          id="reset-new-password"
          type={showPasswords ? 'text' : 'password'}
          tone="light"
          label="New Password"
          labelIcon={<Lock className="h-3.5 w-3.5" />}
          placeholder="Enter your new password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          icon={<Lock className="h-4 w-4" />}
          disabled={isSubmitting}
          rightSlot={
            <button
              type="button"
              onClick={() => setShowPasswords((prev) => !prev)}
              aria-label={showPasswords ? 'Hide passwords' : 'Show passwords'}
              className="rounded-md p-1 text-slate-600 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 cursor-pointer"
            >
              {showPasswords ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          }
        />

        <Input
          id="reset-confirm-password"
          type={showPasswords ? 'text' : 'password'}
          tone="light"
          label="Confirm New Password"
          labelIcon={<Lock className="h-3.5 w-3.5" />}
          placeholder="Confirm your new password"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          icon={<Lock className="h-4 w-4" />}
          disabled={isSubmitting}
        />

        <Button
          type="submit"
          variant="neon"
          size="lg"
          disabled={isSubmitting}
          leftIcon={<ShieldCheck className="h-4 w-4" />}
          rightIcon={<ArrowRight className="h-4 w-4" />}
          className="mt-1 w-full"
        >
          {isSubmitting ? 'Updating Password...' : 'Update Password'}
        </Button>

        <div className="mt-2 flex items-center gap-3">
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
          <p className="text-center text-xs sm:text-sm text-slate-300">
            Ready to sign in?{' '}
            <Link
              to="/login"
              className="font-semibold text-violet-300 transition-colors hover:text-violet-200"
            >
              Return to Sign In
            </Link>
          </p>
          <span className="h-px flex-1 bg-white/12" aria-hidden="true" />
        </div>
      </form>
    </AuthLayout>
  );
}
