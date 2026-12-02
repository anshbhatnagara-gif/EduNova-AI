import { useState } from 'react';
import { Bell, Moon, Settings, SlidersHorizontal } from 'lucide-react';
import { PreviewBanner } from '../../components/dashboard/PreviewBanner';
import { Badge } from '../../components/ui/Badge';
import { GlassCard } from '../../components/ui/GlassCard';
import { PageHeader } from '../../components/ui/PageHeader';

interface SettingToggleRowProps {
  id: string;
  label: string;
  description: string;
  enabled: boolean;
  onToggle: () => void;
}

function SettingToggleRow({
  id,
  label,
  description,
  enabled,
  onToggle,
}: SettingToggleRowProps) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-semibold text-white">
          {label}
        </label>
        <p className="mt-0.5 text-xs text-slate-400">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={enabled}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 ${
          enabled
            ? 'border-violet-400/50 bg-violet-600'
            : 'border-white/15 bg-white/10'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
            enabled ? 'translate-x-6' : 'translate-x-1'
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsPage() {
  const [compactSidebar, setCompactSidebar] = useState(false);
  const [studyReminders, setStudyReminders] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  return (
    <>
      <PageHeader
        eyebrow="Personal • Workspace Preferences"
        icon={Settings}
        title="Settings"
        description="Configure study interface preferences, visual comfort options, and reminder controls."
      />

      <PreviewBanner message="Settings UI preview — toggle switches illustrate planned configuration options and reset on reload without backend persistence." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <GlassCard glowTone="violet" padding="lg" className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Moon className="h-4 w-4 text-violet-300" />
              <h2 className="text-base font-bold text-white">
                Appearance & Comfort
              </h2>
            </div>
            <Badge variant="purple">Dark Navy & Purple</Badge>
          </div>

          <SettingToggleRow
            id="setting-compact"
            label="Compact Workspace Layout"
            description="Tighten card padding across dashboard modules (UI preview)."
            enabled={compactSidebar}
            onToggle={() => setCompactSidebar((prev) => !prev)}
          />

          <SettingToggleRow
            id="setting-motion"
            label="Prefer Minimal Motion"
            description="Reduce decorative transitions inside the workspace."
            enabled={reducedMotion}
            onToggle={() => setReducedMotion((prev) => !prev)}
          />
        </GlassCard>

        <GlassCard glowTone="indigo" padding="lg" className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="h-4 w-4 text-sky-300" />
              <h2 className="text-base font-bold text-white">
                Study & Notifications
              </h2>
            </div>
            <Badge variant="neutral">Preview Only</Badge>
          </div>

          <SettingToggleRow
            id="setting-reminders"
            label="Study Planner Reminders"
            description="Enable scheduled milestone alerts once backend notifications launch."
            enabled={studyReminders}
            onToggle={() => setStudyReminders((prev) => !prev)}
          />

          <div className="flex items-start gap-3 rounded-xl border border-white/10 bg-[#070b20]/70 p-4 text-xs leading-relaxed text-slate-400">
            <Bell className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
            <span>
              Account security, connected storage, and API preferences will appear here in subsequent backend phases.
            </span>
          </div>
        </GlassCard>
      </div>
    </>
  );
}
