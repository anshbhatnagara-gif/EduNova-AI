import {
  Activity,
  ArrowRight,
  BookOpen,
  BrainCircuit,
  CalendarDays,
  Clock,
  FileText,
  LayoutDashboard,
  MessageSquare,
  NotebookPen,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { PreviewBanner } from '../../components/dashboard/PreviewBanner';
import { Badge } from '../../components/ui/Badge';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { GlassCard } from '../../components/ui/GlassCard';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatCard } from '../../components/ui/StatCard';
import { useAuth } from '../../context/AuthContext';
import { ACCENT_ICON_CLASSES } from '../../data/accentStyles';
import { QUICK_ACCESS_FEATURES } from '../../data/dashboardNavigation';
import { getUserFirstName } from '../../utils/userDisplay';

export function DashboardHomePage() {
  const { user } = useAuth();
  const firstName = getUserFirstName(user);

  return (
    <>
      <PageHeader
        eyebrow="Student Workspace"
        icon={LayoutDashboard}
        title={`Welcome back, ${firstName}!`}
        description="Review today's workspace status, check study progress, and jump directly into any EduNova AI learning tool."
        actions={
          <ButtonLink
            to="/dashboard/chat"
            variant="primary"
            size="sm"
            rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
          >
            Open AI Chatbot
          </ButtonLink>
        }
      />

      <PreviewBanner message="Signed in with Supabase Auth — study statistics, enrolled courses, and activity logs display honest initial empty states until database tables and AI endpoints are connected." />

      {/* Today's Overview */}
      <section aria-label="Today's Overview">
        <GlassCard glowTone="violet" padding="md">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-4">
              <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-violet-400/35 bg-gradient-to-br from-violet-600/30 to-indigo-600/20 text-violet-200">
                <CalendarDays className="h-5 w-5" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-white">
                    Today&apos;s Overview
                  </h2>
                  <Badge variant="neutral">0 Scheduled Blocks</Badge>
                </div>
                <p className="mt-1 text-sm text-slate-400">
                  No study blocks or deadlines are scheduled for today yet. Visit Study Planner or launch a study tool below.
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2.5">
              <ButtonLink to="/dashboard/planner" variant="secondary" size="sm">
                Open Planner
              </ButtonLink>
              <ButtonLink to="/dashboard/saved" variant="outline" size="sm">
                Saved Resources
              </ButtonLink>
            </div>
          </div>
        </GlassCard>
      </section>

      {/* Study Statistics */}
      <section aria-label="Study Statistics" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-white sm:text-xl">
            Study Statistics
          </h2>
          <span className="text-xs text-slate-400">
            Initial empty state metrics
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            label="Study Sessions"
            value="0"
            caption="No recorded sessions yet"
            icon={MessageSquare}
            accent="violet"
          />
          <StatCard
            label="PDF Documents"
            value="0"
            caption="No documents uploaded yet"
            icon={FileText}
            accent="cyan"
          />
          <StatCard
            label="Generated Notes"
            value="0"
            caption="No study notes saved yet"
            icon={NotebookPen}
            accent="indigo"
          />
          <StatCard
            label="Quizzes Completed"
            value="0"
            caption="No quiz attempts recorded"
            icon={BrainCircuit}
            accent="fuchsia"
          />
        </div>
      </section>

      {/* Quick Access Tools */}
      <section aria-label="Quick Access Tools" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-white sm:text-xl">
            Quick Access Tools
          </h2>
          <span className="text-xs text-slate-400">
            Select a dedicated tool route
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {QUICK_ACCESS_FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <Link
                key={feature.to}
                to={feature.to}
                className="group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 rounded-2xl"
              >
                <GlassCard
                  hoverable
                  glowTone={feature.accent}
                  padding="md"
                  className="flex h-full flex-col justify-between gap-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${ACCENT_ICON_CLASSES[feature.accent]}`}
                    >
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium text-slate-300">
                      {feature.badge}
                    </span>
                  </div>

                  <div>
                    <h3 className="text-base font-semibold text-white group-hover:text-violet-200 transition-colors">
                      {feature.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                      {feature.description}
                    </p>
                  </div>

                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 group-hover:text-violet-200">
                    <span>Open tool</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                  </span>
                </GlassCard>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Study Progress & My Courses & Recent Activities */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard
          glowTone="indigo"
          padding="lg"
          className="lg:col-span-5 flex flex-col justify-between gap-6"
        >
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Study Progress</h2>
              <Sparkles className="h-4 w-4 text-violet-300" />
            </div>
            <p className="text-sm text-slate-400">
              Topic mastery and weekly goal completion will calculate automatically once live sessions are enabled.
            </p>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#070b20]/70 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">
                Weekly Completion
              </span>
              <span className="font-semibold text-slate-400">0% (No data)</span>
            </div>
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              aria-valuenow={0}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Study Progress"
            >
              <div className="h-full w-0 rounded-full bg-gradient-to-r from-violet-500 to-sky-400" />
            </div>
            <p className="text-xs text-slate-400">
              No study activity recorded yet.
            </p>
          </div>

          <ButtonLink
            to="/dashboard/flashcards"
            variant="secondary"
            size="sm"
            className="w-fit"
          >
            Open Flashcards
          </ButtonLink>
        </GlassCard>

        <GlassCard
          glowTone="violet"
          padding="lg"
          className="lg:col-span-7 flex flex-col gap-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-white">My Courses</h2>
            <Badge variant="neutral">0 Enrolled</Badge>
          </div>

          <EmptyState
            icon={BookOpen}
            badge="Empty State"
            title="No courses enrolled yet"
            description="Your active courses, lecture modules, and syllabus shortcuts will appear here once course storage is connected."
            action={
              <ButtonLink to="/dashboard/planner" variant="outline" size="sm">
                Open Study Planner
              </ButtonLink>
            }
          />
        </GlassCard>
      </div>

      <section aria-label="Recent Activities">
        <GlassCard glowTone="cyan" padding="lg" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-white">Recent Activities</h2>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <Clock className="h-3.5 w-3.5" />
              <span>Real-time log inactive</span>
            </span>
          </div>

          <EmptyState
            icon={Activity}
            badge="Empty State"
            title="No recent activities yet"
            description="Your AI tutor threads, PDF summaries, generated study notes, and completed quizzes will appear here once backend persistence is connected."
            action={
              <ButtonLink to="/dashboard/saved" variant="outline" size="sm">
                View Saved Resources
              </ButtonLink>
            }
          />
        </GlassCard>
      </section>
    </>
  );
}
