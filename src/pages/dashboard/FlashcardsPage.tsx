import { useState } from 'react';
import { Layers, RotateCw } from 'lucide-react';
import { PreviewBanner } from '../../components/dashboard/PreviewBanner';
import { Badge } from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { GlassCard } from '../../components/ui/GlassCard';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatCard } from '../../components/ui/StatCard';

const DECK_FILTERS = ['All Decks', 'Due for Review', 'Mastered'] as const;

export function FlashcardsPage() {
  const [filter, setFilter] =
    useState<(typeof DECK_FILTERS)[number]>('All Decks');

  return (
    <>
      <PageHeader
        eyebrow="Study Tools • Spaced Repetition"
        icon={Layers}
        title="Flashcards"
        description="Build and review flashcard decks for key terminology, theorems, and active-recall retention."
      />

      <PreviewBanner message="Flashcards UI preview — deck creation and spaced-repetition scheduling are inactive in this frontend-only milestone." />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard
          label="Total Decks"
          value="0"
          caption="No decks created yet"
          icon={Layers}
          accent="indigo"
        />
        <StatCard
          label="Cards Due Today"
          value="0"
          caption="No cards scheduled"
          icon={RotateCw}
          accent="violet"
        />
        <StatCard
          label="Reviewed Cards"
          value="0"
          caption="No reviews recorded"
          icon={Layers}
          accent="cyan"
        />
      </div>

      <GlassCard glowTone="indigo" padding="md" className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex flex-wrap gap-2">
            {DECK_FILTERS.map((item) => (
              <button
                key={item}
                type="button"
                onClick={() => setFilter(item)}
                aria-pressed={filter === item}
                className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition-all cursor-pointer ${
                  filter === item
                    ? 'border-violet-400/45 bg-violet-500/20 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                {item}
              </button>
            ))}
          </div>
          <Badge variant="neutral">{filter}</Badge>
        </div>

        <EmptyState
          icon={Layers}
          badge="0 Flashcard Decks"
          title="No flashcard decks available yet"
          description="Once deck storage and card generation are connected, your study decks and flip-card review sessions will appear here."
        />
      </GlassCard>
    </>
  );
}
