import { useEffect, useRef, useState, type FormEvent } from 'react';
import { BrainCircuit, Loader2, Sparkles } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { QuizHistoryPanel } from '../../components/quiz/QuizHistoryPanel';
import { QuizPracticeSession } from '../../components/quiz/QuizPracticeSession';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { GlassCard } from '../../components/ui/GlassCard';
import { Input, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAuth } from '../../context/AuthContext';
import type { ProviderPreference } from '../../services/aiService';
import {
  evaluatePracticeQuiz,
  generatePracticeQuiz,
  getQuizHistoryAttempt,
  listQuizHistory,
  QUIZ_DIFFICULTIES,
  QUIZ_FORMATS,
  QUIZ_QUESTION_COUNTS,
  retakePracticeQuiz,
  saveQuizHistory,
  type EvaluateQuizResponse,
  type GenerateQuizResponse,
  type QuizDifficulty,
  type QuizFormat,
  type QuizHistoryItem,
  type QuizLanguage,
  type QuizQuestionCount,
} from '../../services/quizService';

const LANGUAGE_OPTIONS: Array<{ value: QuizLanguage; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
];

const PROVIDER_OPTIONS: Array<{ value: ProviderPreference; label: string }> = [
  { value: 'auto', label: 'Auto (Smart)' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'groq', label: 'Groq' },
];

function mapHistoryItemToEvaluation(
  attempt: QuizHistoryItem,
): EvaluateQuizResponse {
  return {
    quizId: attempt.quizId,
    topic: attempt.topic,
    questionFormat: attempt.questionFormat,
    difficulty: attempt.difficulty,
    language: attempt.language,
    totalQuestions: attempt.totalQuestions,
    correctCount: attempt.correctCount,
    incorrectCount: attempt.incorrectCount,
    unansweredCount: attempt.unansweredCount,
    scorePercentage: attempt.scorePercentage,
    durationSeconds: attempt.durationSeconds,
    performanceSummary: attempt.performanceSummary,
    reviews: attempt.reviews,
  };
}

export function QuizGeneratorPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token;
  const location = useLocation();
  const requestedHistoryId = (
    location.state as { openHistoryId?: string } | null
  )?.openHistoryId;

  // Configuration state
  const [topic, setTopic] = useState('');
  const [sourceMaterial, setSourceMaterial] = useState('');
  const [questionFormat, setQuestionFormat] = useState<QuizFormat>(
    'Multiple Choice (MCQ)',
  );
  const [difficulty, setDifficulty] = useState<QuizDifficulty>('Intermediate');
  const [questionCount, setQuestionCount] = useState<QuizQuestionCount>(5);
  const [language, setLanguage] = useState<QuizLanguage>('en');
  const [provider, setProvider] = useState<ProviderPreference>('auto');

  // Quiz session & taking state
  const [activeQuiz, setActiveQuiz] = useState<GenerateQuizResponse | null>(
    null,
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [markedForReview, setMarkedForReview] = useState<
    Record<string, boolean>
  >({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);

  // Evaluation & history state
  const [evaluation, setEvaluation] = useState<EvaluateQuizResponse | null>(
    null,
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [historySaveNotice, setHistorySaveNotice] = useState<string | null>(
    null,
  );

  const [history, setHistory] = useState<QuizHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Load quiz history for authenticated student
  useEffect(() => {
    if (!accessToken) {
      setHistory([]);
      return;
    }

    let isMounted = true;
    setIsLoadingHistory(true);

    listQuizHistory(accessToken)
      .then(async (res) => {
        if (!isMounted) return;
        setHistory(res.history);

        if (requestedHistoryId) {
          const foundInList = res.history.find(
            (item) => item.id === requestedHistoryId,
          );
          if (foundInList) {
            setEvaluation(mapHistoryItemToEvaluation(foundInList));
            setActiveHistoryId(foundInList.id);
            return;
          }
          try {
            const single = await getQuizHistoryAttempt(
              requestedHistoryId,
              accessToken,
            );
            if (isMounted && single.attempt) {
              setEvaluation(mapHistoryItemToEvaluation(single.attempt));
              setActiveHistoryId(single.attempt.id);
            }
          } catch {
            // Ignore missing ID silently
          }
        }
      })
      .catch(() => {
        // Silent background fallback if API isn't running
      })
      .finally(() => {
        if (isMounted) {
          setIsLoadingHistory(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [accessToken, requestedHistoryId]);

  // Elapsed timer while student is actively taking a quiz
  useEffect(() => {
    if (!activeQuiz || evaluation || isEvaluating) {
      return;
    }

    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [activeQuiz, evaluation, isEvaluating]);

  const handleGenerateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedTopic = topic.trim();
    if (trimmedTopic.length < 2) {
      setErrorMessage(
        'Please enter a Target Topic or Unit (at least 2 characters) before generating a quiz.',
      );
      return;
    }

    setErrorMessage(null);
    setHistorySaveNotice(null);
    setConfirmSubmitOpen(false);
    setEvaluation(null);
    setActiveHistoryId(null);
    setIsGenerating(true);

    try {
      const generated = await generatePracticeQuiz({
        topic: trimmedTopic,
        sourceMaterial: sourceMaterial.trim(),
        questionFormat,
        difficulty,
        questionCount,
        language,
        provider,
        accessToken,
      });

      setActiveQuiz(generated);
      setCurrentIndex(0);
      setAnswers({});
      setMarkedForReview({});
      setElapsedSeconds(0);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to generate quiz. Please try again.',
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleConfirmSubmit = async () => {
    if (!activeQuiz) return;

    setErrorMessage(null);
    setHistorySaveNotice(null);
    setIsEvaluating(true);

    try {
      const evaluated = await evaluatePracticeQuiz({
        quizId: activeQuiz.quizId,
        quizToken: activeQuiz.quizToken,
        answers,
        durationSeconds: elapsedSeconds,
        provider,
        accessToken,
      });

      setConfirmSubmitOpen(false);
      setEvaluation(evaluated);

      if (accessToken) {
        try {
          const saved = await saveQuizHistory({
            evaluation: evaluated,
            providerUsed: activeQuiz.providerUsed,
            model: activeQuiz.model,
            accessToken,
          });
          setHistory((prev) => [saved.attempt, ...prev]);
          setActiveHistoryId(saved.attempt.id);
          setHistorySaveNotice('Quiz attempt saved to your Quiz History.');
        } catch {
          setHistorySaveNotice(
            'Evaluated cleanly, but could not save to quiz history right now.',
          );
        }
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Unable to evaluate quiz right now. Your answers are preserved — please retry submitting.',
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  const handleRetryQuiz = () => {
    if (!activeQuiz) return;
    const prevQuiz = activeQuiz;
    const wasEvaluated = Boolean(evaluation);
    setEvaluation(null);
    setActiveHistoryId(null);
    setHistorySaveNotice(null);
    setConfirmSubmitOpen(false);
    setAnswers({});
    setMarkedForReview({});
    setCurrentIndex(0);
    setElapsedSeconds(0);
    setErrorMessage(null);

    if (wasEvaluated) {
      void retakePracticeQuiz({
        quizId: prevQuiz.quizId,
        quizToken: prevQuiz.quizToken,
        accessToken,
      })
        .then((freshSession) => {
          if (isMountedRef.current) {
            setActiveQuiz(freshSession);
          }
        })
        .catch(() => undefined);
    }
  };

  const handleResetForNewQuiz = () => {
    setActiveQuiz(null);
    setEvaluation(null);
    setActiveHistoryId(null);
    setHistorySaveNotice(null);
    setConfirmSubmitOpen(false);
    setAnswers({});
    setMarkedForReview({});
    setCurrentIndex(0);
    setElapsedSeconds(0);
    setErrorMessage(null);
  };

  const handleSelectHistoryAttempt = (attempt: QuizHistoryItem) => {
    setActiveQuiz(null);
    setConfirmSubmitOpen(false);
    setErrorMessage(null);
    setHistorySaveNotice(null);
    setEvaluation(mapHistoryItemToEvaluation(attempt));
    setActiveHistoryId(attempt.id);
  };

  const displayFormat =
    evaluation?.questionFormat ?? activeQuiz?.questionFormat ?? questionFormat;
  const displayDifficulty =
    evaluation?.difficulty ?? activeQuiz?.difficulty ?? difficulty;
  const displayLanguage =
    (evaluation?.language ?? activeQuiz?.language ?? language) === 'hi'
      ? 'Hindi'
      : 'English';

  return (
    <>
      <PageHeader
        eyebrow="Main Menu • Active Recall"
        icon={BrainCircuit}
        title="Quiz Generator"
        description="Configure custom practice quizzes by subject scope, question format, and difficulty level."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard glowTone="fuchsia" padding="md" className="lg:col-span-5">
          <form
            onSubmit={handleGenerateSubmit}
            noValidate
            className="flex flex-col gap-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">Quiz Builder</h2>
              <Badge variant="purple">{questionCount} Qs</Badge>
            </div>

            <Input
              id="quiz-topic"
              label="Target Topic or Unit"
              required
              maxLength={200}
              placeholder="e.g., Linear Algebra — Eigenvalues"
              value={topic}
              onChange={(event) => {
                setTopic(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
            />

            <Textarea
              id="quiz-source"
              label="Source Material / Key Concepts (Optional)"
              rows={3}
              maxLength={12000}
              placeholder="Paste lecture notes or key excerpts to ground quiz questions strictly in your study material..."
              value={sourceMaterial}
              onChange={(event) => setSourceMaterial(event.target.value)}
            />

            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold tracking-wide text-slate-200">
                Question Format
              </p>
              <div className="flex flex-wrap gap-2">
                {QUIZ_FORMATS.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setQuestionFormat(type)}
                    aria-pressed={questionFormat === type}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition-all cursor-pointer ${
                      questionFormat === type
                        ? 'border-violet-400/45 bg-violet-500/20 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold tracking-wide text-slate-200">
                Difficulty Target
              </p>
              <div className="flex flex-wrap gap-2">
                {QUIZ_DIFFICULTIES.map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setDifficulty(level)}
                    aria-pressed={difficulty === level}
                    className={`rounded-xl border px-3 py-2 text-xs font-medium transition-all cursor-pointer ${
                      difficulty === level
                        ? 'border-fuchsia-400/45 bg-fuchsia-500/20 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold tracking-wide text-slate-200">
                  Number of Questions
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {QUIZ_QUESTION_COUNTS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => setQuestionCount(count)}
                      aria-pressed={questionCount === count}
                      className={`rounded-xl border py-2 text-xs font-semibold transition-all cursor-pointer ${
                        questionCount === count
                          ? 'border-violet-400/45 bg-violet-500/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <p className="text-xs font-semibold tracking-wide text-slate-200">
                  Quiz Language
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {LANGUAGE_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setLanguage(option.value)}
                      aria-pressed={language === option.value}
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition-all cursor-pointer ${
                        language === option.value
                          ? 'border-violet-400/45 bg-violet-500/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold tracking-wide text-slate-200">
                AI Engine
              </p>
              <div className="grid grid-cols-3 gap-2">
                {PROVIDER_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setProvider(option.value)}
                    aria-pressed={provider === option.value}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-medium transition-all cursor-pointer ${
                      provider === option.value
                        ? 'border-sky-400/45 bg-sky-500/20 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isGenerating || isEvaluating}
              leftIcon={
                isGenerating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )
              }
            >
              {isGenerating ? 'Generating Quiz...' : 'Generate Quiz'}
            </Button>
          </form>
        </GlassCard>

        <GlassCard
          glowTone="violet"
          padding="lg"
          className="lg:col-span-7 flex min-h-[28rem] flex-col gap-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <h2 className="text-base font-bold text-white">Practice Session</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="purple">{displayFormat}</Badge>
              <Badge variant="neutral">{displayDifficulty}</Badge>
              <Badge variant="cyan">{displayLanguage}</Badge>
              {activeQuiz?.providerUsed && (
                <Badge
                  variant="neutral"
                  className="border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                >
                  {activeQuiz.providerUsed === 'gemini' ? 'Gemini' : 'Groq'}
                  {activeQuiz.fallbackUsed ? ' (Fallback)' : ''}
                </Badge>
              )}
            </div>
          </div>

          <QuizPracticeSession
            session={activeQuiz}
            evaluation={evaluation}
            currentIndex={currentIndex}
            answers={answers}
            markedForReview={markedForReview}
            elapsedSeconds={elapsedSeconds}
            isGenerating={isGenerating}
            isEvaluating={isEvaluating}
            confirmSubmitOpen={confirmSubmitOpen}
            canRetry={Boolean(activeQuiz)}
            isViewingHistory={Boolean(activeHistoryId && !activeQuiz)}
            errorMessage={errorMessage}
            historySaveNotice={historySaveNotice}
            onSelectIndex={setCurrentIndex}
            onAnswerChange={(qId, value) =>
              setAnswers((prev) => ({ ...prev, [qId]: value }))
            }
            onToggleReview={(qId) =>
              setMarkedForReview((prev) => ({ ...prev, [qId]: !prev[qId] }))
            }
            onRequestSubmit={() => setConfirmSubmitOpen(true)}
            onCancelSubmit={() => setConfirmSubmitOpen(false)}
            onConfirmSubmit={() => void handleConfirmSubmit()}
            onRetryQuiz={handleRetryQuiz}
            onResetForNewQuiz={handleResetForNewQuiz}
          />
        </GlassCard>
      </div>

      <QuizHistoryPanel
        history={history}
        isLoading={isLoadingHistory}
        activeHistoryId={activeHistoryId}
        onSelectAttempt={handleSelectHistoryAttempt}
      />
    </>
  );
}
