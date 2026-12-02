import { useState } from 'react';
import { CalendarDays, Clock } from 'lucide-react';
import { PreviewBanner } from '../../components/dashboard/PreviewBanner';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { GlassCard } from '../../components/ui/GlassCard';
import { PageHeader } from '../../components/ui/PageHeader';

const PLANNER_VIEWS = ['Weekly Schedule', 'Exam Milestones', 'Focus Blocks'] as const;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export function StudyPlannerPage() {
  const [activeView, setActiveView] =
    useState<(typeof PLANNER_VIEWS)[number]>('Weekly Schedule');

  return (
    <>
      <PageHeader
        eyebrow="Study Tools • Time Organization"
        icon={CalendarDays}
        title="Study Planner"
        description="Plan balanced weekly study blocks, track upcoming exam dates, and organize syllabus milestones."
      />

      <PreviewBanner message="Study Planner UI preview — calendar persistence, reminders, and scheduled blocks show empty states until backend storage is added." />

      <GlassCard glowTone="violet" padding="md" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex flex-wrap gap-2">
            {PLANNER_VIEWS.map((view) => (
              <button
                key={view}
                type="button"
                onClick={() => setActiveView(view)}
                aria-pressed={activeView === view}
                className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition-all cursor-pointer ${
                  activeView === view
                    ? 'border-violet-400/45 bg-violet-500/20 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                {view}
              </button>
            ))}
          </div>
          <Badge variant="neutral">0 Scheduled Sessions</Badge>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="flex flex-col gap-2 rounded-xl border border-white/10 bg-white/[0.02] p-3"
            >
              <span className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                {day}
              </span>
              <span className="text-[11px] text-slate-500">No blocks</span>
            </div>
          ))}
        </div>

        <EmptyState
          icon={Clock}
          badge={activeView}
          title="Your study schedule is empty"
          description="Planned study blocks, topic priorities, and exam countdown reminders will display here once schedule persistence is enabled."
        />
      </GlassCard>
    </>
  );
}
