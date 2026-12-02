import { ExternalLink, History, Trophy } from 'lucide-react';
import {
  formatQuizDuration,
  type QuizHistoryItem,
} from '../../services/quizService';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { GlassCard } from '../ui/GlassCard';

interface QuizHistoryPanelProps {
  history: QuizHistoryItem[];
  isLoading: boolean;
  activeHistoryId?: string | null;
  onSelectAttempt: (attempt: QuizHistoryItem) => void;
}

export function QuizHistoryPanel({
  history,
  isLoading,
  activeHistoryId,
  onSelectAttempt,
}: QuizHistoryPanelProps) {
  return (
    <section id="quiz-history-library" aria-label="Quiz History">
      <GlassCard glowTone="indigo" padding="md" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-fuchsia-400/35 bg-fuchsia-500/20 text-fuchsia-200">
              <History className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-white">Quiz History</h2>
              <p className="text-xs text-slate-400">
                Review past practice scores, accuracy stats, and question-by-question explanations.
              </p>
            </div>
          </div>

          <Badge variant={history.length > 0 ? 'purple' : 'neutral'}>
            {history.length}{' '}
            {history.length === 1 ? 'Completed Quiz' : 'Completed Quizzes'}
          </Badge>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-6 text-center text-xs text-slate-300">
            Loading quiz history...
          </div>
        ) : history.length === 0 ? (
          <EmptyState
            icon={Trophy}
            badge="No Attempts Yet"
            title="Your completed quizzes will appear here"
            description="Generate and submit a quiz above to save your score, time taken, and full question review."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {history.map((attempt) => {
              const isSelected = activeHistoryId === attempt.id;
              return (
                <article
                  key={attempt.id}
                  className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition-all ${
                    isSelected
                      ? 'border-violet-400/50 bg-violet-500/15'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white line-clamp-1">
                        {attempt.topic}
                      </h3>
                      <Badge
                        variant={
                          attempt.scorePercentage >= 75 ? 'cyan' : 'purple'
                        }
                      >
                        {attempt.scorePercentage}%
                      </Badge>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="neutral">{attempt.questionFormat}</Badge>
                      <Badge variant="purple">{attempt.difficulty}</Badge>
                      <Badge variant="neutral">
                        {attempt.language === 'hi' ? 'Hindi' : 'English'}
                      </Badge>
                    </div>

                    <p className="text-xs text-slate-300">
                      {attempt.correctCount}/{attempt.totalQuestions} correct •{' '}
                      {formatQuizDuration(attempt.durationSeconds)} •{' '}
                      {new Date(attempt.createdAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </p>
                  </div>

                  <div className="border-t border-white/10 pt-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
                      onClick={() => onSelectAttempt(attempt)}
                    >
                      Review Attempt
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </GlassCard>
    </section>
  );
}
