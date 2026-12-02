import { useState } from 'react';
import { Code2, Terminal } from 'lucide-react';
import { PreviewBanner } from '../../components/dashboard/PreviewBanner';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { GlassCard } from '../../components/ui/GlassCard';
import { PageHeader } from '../../components/ui/PageHeader';

const LANGUAGES = ['Python', 'TypeScript', 'Java', 'C++'] as const;
const FOCUS_MODES = ['Explain Logic', 'Trace Bug', 'Complexity Check'] as const;

export function CodingAssistantPage() {
  const [language, setLanguage] =
    useState<(typeof LANGUAGES)[number]>('TypeScript');
  const [focusMode, setFocusMode] =
    useState<(typeof FOCUS_MODES)[number]>('Explain Logic');
  const [codeSnippet, setCodeSnippet] = useState('');
  const [previewNotice, setPreviewNotice] = useState(false);

  return (
    <>
      <PageHeader
        eyebrow="Study Tools • Technical Learning"
        icon={Code2}
        title="Coding Assistant"
        description="Structured coding companion for understanding algorithms, tracing bugs, and reviewing time-space complexity."
      />

      <PreviewBanner message="Coding Assistant UI preview — code analysis, walkthroughs, and debugging insights require future AI backend integration." />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard
          glowTone="cyan"
          padding="md"
          className="lg:col-span-6 flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-white">Code Input</h2>
            <Badge variant="cyan">{language}</Badge>
          </div>

          <div className="flex flex-wrap gap-2">
            {LANGUAGES.map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                aria-pressed={language === lang}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                  language === lang
                    ? 'border-sky-400/45 bg-sky-500/20 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                {lang}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            {FOCUS_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFocusMode(mode)}
                aria-pressed={focusMode === mode}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                  focusMode === mode
                    ? 'border-violet-400/45 bg-violet-500/20 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div>
            <label htmlFor="coding-snippet-preview" className="sr-only">
              Code snippet preview
            </label>
            <textarea
              id="coding-snippet-preview"
              rows={9}
              value={codeSnippet}
              onChange={(event) => setCodeSnippet(event.target.value)}
              placeholder={`// Paste ${language} snippet here (UI preview only)...`}
              className="w-full rounded-xl border border-white/12 bg-[#040714] p-3.5 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none focus:ring-2 focus:ring-violet-400/30"
            />
          </div>

          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={() => setPreviewNotice(true)}
          >
            Preview {focusMode}
          </Button>

          {previewNotice && (
            <p role="status" className="text-xs text-sky-200">
              Frontend UI preview only — automated code explanation is not active yet.
            </p>
          )}
        </GlassCard>

        <GlassCard
          glowTone="violet"
          padding="lg"
          className="lg:col-span-6 flex min-h-[24rem] flex-col justify-between gap-6"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="text-base font-bold text-white">
              Explanation & Walkthrough Output
            </h2>
            <Badge variant="purple">{focusMode}</Badge>
          </div>

          <EmptyState
            icon={Terminal}
            badge="No Analysis Yet"
            title="Awaiting coding assistant backend"
            description="Step-by-step logic traces, bug hints, and complexity breakdowns for your snippet will appear here."
          />
        </GlassCard>
      </div>
    </>
  );
}
