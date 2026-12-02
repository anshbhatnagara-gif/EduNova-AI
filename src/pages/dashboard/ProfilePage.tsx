import { useState, type FormEvent } from 'react';
import { BookOpen, GraduationCap, Mail, User } from 'lucide-react';
import { PreviewBanner } from '../../components/dashboard/PreviewBanner';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { GlassCard } from '../../components/ui/GlassCard';
import { Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAuth } from '../../context/AuthContext';
import { getUserFullName } from '../../utils/userDisplay';

export function ProfilePage() {
  const { user } = useAuth();
  const fullName = getUserFullName(user) ?? 'EduNova Student';
  const email = user?.email ?? 'Not available';

  const [displayName, setDisplayName] = useState(
    fullName === 'EduNova Student' ? '' : fullName,
  );
  const [academicFocus, setAcademicFocus] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSavedNotice(true);
  };

  return (
    <>
      <PageHeader
        eyebrow="Personal • Student Identity"
        icon={User}
        title="My Profile"
        description="View your authenticated account details and academic focus preferences."
      />

      <PreviewBanner message="Your account identity is synced from Supabase Authentication. Extended academic profile preferences will persist once database tables are configured." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard
          glowTone="violet"
          padding="lg"
          className="lg:col-span-5 flex flex-col gap-5"
        >
          <div className="flex items-center gap-4">
            <span className="inline-flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-violet-400/35 bg-gradient-to-br from-violet-600/30 to-indigo-600/20 text-violet-200">
              <User className="h-7 w-7" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold text-white">
                {fullName}
              </h2>
              <p className="truncate text-xs text-slate-400">{email}</p>
              <Badge variant="purple" className="mt-2">
                Active Session
              </Badge>
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-white/10 pt-4 text-sm text-slate-300">
            <div className="flex items-center gap-2.5">
              <Mail className="h-4 w-4 shrink-0 text-violet-300" />
              <span className="truncate text-slate-300">Email: {email}</span>
            </div>
            <div className="flex items-center gap-2.5">
              <GraduationCap className="h-4 w-4 text-violet-300" />
              <span className="text-slate-400">Program: Not set</span>
            </div>
            <div className="flex items-center gap-2.5">
              <BookOpen className="h-4 w-4 text-violet-300" />
              <span className="text-slate-400">Enrolled Subjects: 0</span>
            </div>
          </div>
        </GlassCard>

        <GlassCard
          glowTone="indigo"
          padding="lg"
          className="lg:col-span-7"
        >
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <h2 className="text-base font-bold text-white">
              Learner Preferences (UI Preview)
            </h2>

            <Input
              id="profile-display-name"
              label="Preferred Display Name"
              placeholder="Enter display name preview..."
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              icon={<User className="h-4 w-4" />}
            />

            <Input
              id="profile-academic-focus"
              label="Primary Field of Study"
              placeholder="e.g., Computer Science, Biology, Economics"
              value={academicFocus}
              onChange={(event) => setAcademicFocus(event.target.value)}
              icon={<GraduationCap className="h-4 w-4" />}
            />

            <Button type="submit" variant="primary" size="md" className="w-fit">
              Preview Save Profile
            </Button>

            {savedNotice && (
              <p role="status" className="text-xs text-sky-200">
                Frontend UI preview only — no profile changes were stored.
              </p>
            )}
          </form>
        </GlassCard>
      </div>
    </>
  );
}
