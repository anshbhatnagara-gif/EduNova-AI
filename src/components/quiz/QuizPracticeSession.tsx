import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  HelpCircle,
  Loader2,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  formatQuizDuration,
  type EvaluateQuizResponse,
  type GenerateQuizResponse,
} from '../../services/quizService';
import { MarkdownRenderer } from '../chat/MarkdownRenderer';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';

interface QuizPracticeSessionProps {
  session: GenerateQuizResponse | null;
  evaluation: EvaluateQuizResponse | null;
  currentIndex: number;
  answers: Record<string, string>;
  markedForReview: Record<string, boolean>;
  elapsedSeconds: number;
  isGenerating: boolean;
  isEvaluating: boolean;
  confirmSubmitOpen: boolean;
  canRetry: boolean;
  isViewingHistory: boolean;
  errorMessage: string | null;
  historySaveNotice: string | null;
  onSelectIndex: (index: number) => void;
  onAnswerChange: (questionId: string, value: string) => void;
  onToggleReview: (questionId: string) => void;
  onRequestSubmit: () => void;
  onCancelSubmit: () => void;
  onConfirmSubmit: () => void;
  onRetryQuiz: () => void;
  onResetForNewQuiz: () => void;
}

export function QuizPracticeSession({
  session,
  evaluation,
  currentIndex,
  answers,
  markedForReview,
  elapsedSeconds,
  isGenerating,
  isEvaluating,
  confirmSubmitOpen,
  canRetry,
  isViewingHistory,
  errorMessage,
  historySaveNotice,
  onSelectIndex,
  onAnswerChange,
  onToggleReview,
  onRequestSubmit,
  onCancelSubmit,
  onConfirmSubmit,
  onRetryQuiz,
  onResetForNewQuiz,
}: QuizPracticeSessionProps) {
  if (isGenerating) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#050817]/60 px-6 py-12 text-center"
      >
        <Loader2 className="h-8 w-8 animate-spin text-violet-300" />
        <p className="text-sm font-semibold text-white">
          Generating your personalized practice quiz...
        </p>
        <p className="max-w-sm text-xs text-slate-400">
          Validating structured questions, options, difficulty alignment, and explanations via Dual AI.
        </p>
      </div>
    );
  }

  if (evaluation) {
    return (
      <div className="flex flex-col gap-5">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Score Banner */}
        <div className="rounded-2xl border border-violet-400/30 bg-gradient-to-br from-violet-600/20 via-indigo-600/15 to-fuchsia-600/15 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3.5">
              <span className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-violet-400/40 bg-violet-500/25 text-violet-100">
                <Trophy className="h-6 w-6" />
              </span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-white">
                    {evaluation.scorePercentage}% Score
                  </h3>
                  {isViewingHistory && (
                    <Badge variant="cyan">Saved Attempt Review</Badge>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-200">
                  {evaluation.performanceSummary}
                </p>
                {historySaveNotice && (
                  <p className="mt-1.5 text-[11px] font-medium text-emerald-300">
                    {historySaveNotice}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {canRetry && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                  onClick={onRetryQuiz}
                >
                  Retry Quiz
                </Button>
              )}
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Sparkles className="h-3.5 w-3.5" />}
                onClick={onResetForNewQuiz}
              >
                Generate New Quiz
              </Button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            <div className="rounded-xl border border-white/10 bg-[#050817]/60 px-3 py-2.5 text-center">
              <p className="text-[11px] text-slate-400">Total</p>
              <p className="mt-0.5 text-base font-bold text-white">
                {evaluation.totalQuestions}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2.5 text-center">
              <p className="text-[11px] text-emerald-200">Correct</p>
              <p className="mt-0.5 text-base font-bold text-emerald-200">
                {evaluation.correctCount}
              </p>
            </div>
            <div className="rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2.5 text-center">
              <p className="text-[11px] text-rose-200">Incorrect</p>
              <p className="mt-0.5 text-base font-bold text-rose-200">
                {evaluation.incorrectCount}
              </p>
            </div>
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2.5 text-center">
              <p className="text-[11px] text-amber-200">Unanswered</p>
              <p className="mt-0.5 text-base font-bold text-amber-200">
                {evaluation.unansweredCount}
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-white/10 bg-[#050817]/60 px-3 py-2.5 text-center sm:col-span-1">
              <p className="text-[11px] text-slate-400">Time Taken</p>
              <p className="mt-0.5 text-base font-bold text-sky-200">
                {formatQuizDuration(evaluation.durationSeconds)}
              </p>
            </div>
          </div>
        </div>

        {/* Question-wise Review */}
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-bold text-white">Question Review</h3>
          <div className="flex max-h-[30rem] flex-col gap-3 overflow-y-auto pr-1">
            {evaluation.reviews.map((review, index) => (
              <div
                key={review.questionId}
                className={`rounded-xl border p-4 ${
                  review.isCorrect
                    ? 'border-emerald-400/30 bg-emerald-500/[0.06]'
                    : review.isUnanswered
                      ? 'border-amber-400/30 bg-amber-500/[0.06]'
                      : 'border-rose-400/30 bg-rose-500/[0.06]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-200">
                      Q{index + 1}
                    </span>
                    <Badge variant="neutral">
                      {review.type === 'mcq' ? 'MCQ' : 'Short Concept'}
                    </Badge>
                    <Badge variant="purple">{review.difficulty}</Badge>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      review.isCorrect
                        ? 'bg-emerald-500/20 text-emerald-200'
                        : review.isUnanswered
                          ? 'bg-amber-500/20 text-amber-200'
                          : 'bg-rose-500/20 text-rose-200'
                    }`}
                  >
                    {review.isCorrect ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Correct
                      </>
                    ) : review.isUnanswered ? (
                      <>
                        <HelpCircle className="h-3.5 w-3.5" /> Unanswered
                      </>
                    ) : (
                      <>
                        <XCircle className="h-3.5 w-3.5" /> Incorrect
                      </>
                    )}
                  </span>
                </div>

                <div className="mt-2.5 text-sm font-medium text-white">
                  <MarkdownRenderer content={review.question} />
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                  <div className="rounded-lg border border-white/10 bg-[#050817]/60 p-2.5">
                    <p className="font-semibold text-slate-400">Your Answer</p>
                    <p className="mt-1 text-slate-100">
                      {review.userAnswer || 'Not answered'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-emerald-400/25 bg-emerald-500/10 p-2.5">
                    <p className="font-semibold text-emerald-200">
                      Correct Answer
                    </p>
                    <p className="mt-1 text-emerald-50">
                      {review.correctAnswer}
                    </p>
                  </div>
                </div>

                {review.aiFeedback && (
                  <p className="mt-2.5 rounded-lg border border-sky-400/25 bg-sky-500/10 px-3 py-2 text-xs text-sky-100">
                    <strong>AI Evaluation:</strong> {review.aiFeedback}
                  </p>
                )}

                <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                  <strong className="text-slate-100">Explanation:</strong>{' '}
                  {review.explanation}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="flex flex-1 flex-col justify-center gap-4">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMessage}</span>
          </div>
        )}
        <EmptyState
          icon={Sparkles}
          badge="0 Active Questions"
          title="No active quiz yet"
          description="Enter a target topic, select question format, difficulty, and count, then click Generate Quiz to begin an interactive practice session."
        />
      </div>
    );
  }

  const questions = session.questions;
  const activeQuestion = questions[currentIndex] ?? questions[0];
  const answeredCount = questions.filter((q) =>
    Boolean(answers[q.id]?.trim()),
  ).length;
  const unansweredCount = questions.length - answeredCount;
  const reviewCount = questions.filter((q) => markedForReview[q.id]).length;
  const progressPercent = Math.round(
    ((currentIndex + 1) / questions.length) * 100,
  );
  const currentAnswer = answers[activeQuestion.id] ?? '';
  const isMarked = Boolean(markedForReview[activeQuestion.id]);

  return (
    <div className="flex flex-1 flex-col justify-between gap-5">
      <div className="flex flex-col gap-4">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-400/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Quiz Progress Header */}
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-white">
                Question {currentIndex + 1} of {questions.length}
              </span>
              <Badge variant="purple">
                {activeQuestion.type === 'mcq'
                  ? 'Multiple Choice'
                  : 'Short Concept'}
              </Badge>
              <Badge variant="cyan">{activeQuestion.difficulty}</Badge>
            </div>

            <div className="flex items-center gap-3 text-slate-300">
              <span>
                {answeredCount}/{questions.length} Answered
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-sky-200">
                <Clock className="h-3.5 w-3.5" />
                {formatQuizDuration(elapsedSeconds)}
              </span>
            </div>
          </div>

          <div
            role="progressbar"
            aria-label="Quiz progress"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full overflow-hidden rounded-full bg-white/10"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-sky-400 transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          {/* Question Palette */}
          <div
            className="flex flex-wrap gap-1.5"
            aria-label="Question navigator"
          >
            {questions.map((q, idx) => {
              const isCurrent = idx === currentIndex;
              const isAnswered = Boolean(answers[q.id]?.trim());
              const isFlagged = Boolean(markedForReview[q.id]);
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => onSelectIndex(idx)}
                  aria-label={`Go to question ${idx + 1}${isFlagged ? ' (marked for review)' : ''}`}
                  className={`relative inline-flex h-7 min-w-7 items-center justify-center rounded-lg border px-2 text-xs font-semibold transition-all cursor-pointer ${
                    isCurrent
                      ? 'border-violet-400 bg-violet-500/30 text-white'
                      : isAnswered
                        ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-100'
                        : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.09]'
                  }`}
                >
                  {idx + 1}
                  {isFlagged && (
                    <span
                      aria-hidden="true"
                      className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-amber-400"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Question Surface */}
        <div className="rounded-2xl border border-white/10 bg-[#050817]/70 p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="text-sm leading-relaxed text-white sm:text-base">
              <MarkdownRenderer content={activeQuestion.question} />
            </div>

            <button
              type="button"
              onClick={() => onToggleReview(activeQuestion.id)}
              aria-pressed={isMarked}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                isMarked
                  ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                  : 'border-white/10 bg-white/[0.04] text-slate-300 hover:bg-white/[0.08]'
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              {isMarked ? 'Marked' : 'Mark for Review'}
            </button>
          </div>

          {activeQuestion.type === 'mcq' ? (
            <div
              role="radiogroup"
              aria-label={`Answer choices for question ${currentIndex + 1}`}
              className="mt-4 flex flex-col gap-2.5"
            >
              {activeQuestion.options.map((option, optIdx) => {
                const isSelected = currentAnswer === option;
                const letter = String.fromCharCode(65 + optIdx);
                return (
                  <button
                    key={`${activeQuestion.id}-${optIdx}`}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => onAnswerChange(activeQuestion.id, option)}
                    className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left text-xs transition-all cursor-pointer sm:text-sm ${
                      isSelected
                        ? 'border-violet-400 bg-violet-500/20 text-white shadow-[0_0_24px_-10px_rgba(139,92,246,0.7)]'
                        : 'border-white/10 bg-white/[0.03] text-slate-200 hover:border-white/25 hover:bg-white/[0.07]'
                    }`}
                  >
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                        isSelected
                          ? 'border-violet-300 bg-violet-500 text-white'
                          : 'border-white/15 bg-white/[0.04] text-slate-300'
                      }`}
                    >
                      {letter}
                    </span>
                    <span className="leading-relaxed">{option}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-4 flex flex-col gap-2">
              <label
                htmlFor={`short-answer-${activeQuestion.id}`}
                className="text-xs font-semibold text-slate-200"
              >
                Your Short Concept Answer (Evaluated by AI after submission)
              </label>
              <textarea
                id={`short-answer-${activeQuestion.id}`}
                rows={4}
                maxLength={3000}
                placeholder="Write a clear explanation in your own words..."
                value={currentAnswer}
                onChange={(e) =>
                  onAnswerChange(activeQuestion.id, e.target.value)
                }
                className="w-full rounded-xl border border-white/15 bg-[#070b20]/90 p-3.5 text-sm leading-relaxed text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-400/30"
              />
            </div>
          )}
        </div>
      </div>

      {/* Confirmation Banner or Navigation Controls */}
      {confirmSubmitOpen ? (
        <div
          role="dialog"
          aria-label="Confirm quiz submission"
          className="flex flex-col gap-3 rounded-2xl border border-violet-400/40 bg-violet-500/15 p-4"
        >
          <p className="text-sm font-semibold text-white">
            Ready to submit your quiz?
          </p>
          <p className="text-xs text-slate-200">
            Answered: <strong>{answeredCount}</strong> • Unanswered:{' '}
            <strong>{unansweredCount}</strong> • Marked for Review:{' '}
            <strong>{reviewCount}</strong>
          </p>
          <div className="flex flex-wrap gap-2.5">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isEvaluating}
              leftIcon={
                isEvaluating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )
              }
              onClick={onConfirmSubmit}
            >
              {isEvaluating ? 'Evaluating Quiz...' : 'Confirm Submit'}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isEvaluating}
              onClick={onCancelSubmit}
            >
              Continue Reviewing
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={currentIndex === 0}
              leftIcon={<ChevronLeft className="h-4 w-4" />}
              onClick={() => onSelectIndex(Math.max(0, currentIndex - 1))}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={currentIndex >= questions.length - 1}
              rightIcon={<ChevronRight className="h-4 w-4" />}
              onClick={() =>
                onSelectIndex(Math.min(questions.length - 1, currentIndex + 1))
              }
            >
              Next
            </Button>
          </div>

          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<Send className="h-3.5 w-3.5" />}
            onClick={onRequestSubmit}
          >
            Submit Quiz
          </Button>
        </div>
      )}
    </div>
  );
}
