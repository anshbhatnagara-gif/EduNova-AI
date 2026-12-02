import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  BookOpen,
  BrainCircuit,
  CheckCircle2,
  FileText,
  Loader2,
  MessageSquare,
  NotebookPen,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import type {
  AiLanguage,
  AiProviderName,
  ChatHistoryMessage,
  ProviderPreference,
} from '../../services/aiService';
import {
  askPdfQuestion,
  generatePdfNotes,
  generatePdfQuiz,
  generatePdfSummary,
  type PdfQuizQuestion,
  type UploadedPdfDocument,
} from '../../services/pdfService';
import { MarkdownRenderer } from '../chat/MarkdownRenderer';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { GlassCard } from '../ui/GlassCard';
import { Input } from '../ui/Input';

type StudyTab = 'chat' | 'summary' | 'notes' | 'quiz';

interface PdfStudyWorkspaceProps {
  document: UploadedPdfDocument | null;
  currentPage: number;
  onJumpToPage: (page: number) => void;
}

interface PdfChatMessage extends ChatHistoryMessage {
  id: string;
  providerUsed?: AiProviderName;
  fallbackUsed?: boolean;
  matchedPages?: number[];
}

const TABS: Array<{ id: StudyTab; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'AI Chat', icon: MessageSquare },
  { id: 'summary', label: 'Summary', icon: BookOpen },
  { id: 'notes', label: 'AI Notes', icon: NotebookPen },
  { id: 'quiz', label: 'AI Quiz', icon: BrainCircuit },
];

const PROVIDERS: Array<{ value: ProviderPreference; label: string }> = [
  { value: 'auto', label: 'Auto (Smart)' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'groq', label: 'Groq' },
];

const LANGUAGES: Array<{ value: AiLanguage; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिंदी (Hindi)' },
];

export function PdfStudyWorkspace({
  document: doc,
  currentPage,
  onJumpToPage,
}: PdfStudyWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<StudyTab>('chat');
  const [provider, setProvider] = useState<ProviderPreference>('auto');
  const [language, setLanguage] = useState<AiLanguage>('auto');

  // PDF Chat state
  const [questionInput, setQuestionInput] = useState('');
  const [chatMessages, setChatMessages] = useState<PdfChatMessage[]>([]);
  const [isChatLoading, setIsChatLoading] = useState(false);

  // Summary state
  const [summaryText, setSummaryText] = useState<string | null>(null);
  const [summaryMeta, setSummaryMeta] = useState<{
    providerUsed: AiProviderName;
    fallbackUsed: boolean;
    matchedPages: number[];
  } | null>(null);
  const [isSummaryLoading, setIsSummaryLoading] = useState(false);

  // Notes state
  const [notesTopic, setNotesTopic] = useState('');
  const [notesText, setNotesText] = useState<string | null>(null);
  const [notesMeta, setNotesMeta] = useState<{
    providerUsed: AiProviderName;
    fallbackUsed: boolean;
    matchedPages: number[];
  } | null>(null);
  const [isNotesLoading, setIsNotesLoading] = useState(false);

  // Quiz state
  const [quizTopic, setQuizTopic] = useState('');
  const [quizCount, setQuizCount] = useState(5);
  const [quizQuestions, setQuizQuestions] = useState<PdfQuizQuestion[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizMeta, setQuizMeta] = useState<{
    providerUsed: AiProviderName;
    fallbackUsed: boolean;
  } | null>(null);
  const [isQuizLoading, setIsQuizLoading] = useState(false);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const msgCounter = useRef(0);
  const { session } = useAuth();

  // Reset per-document generated outputs when switching uploaded PDFs
  useEffect(() => {
    setChatMessages([]);
    setSummaryText(null);
    setSummaryMeta(null);
    setNotesText(null);
    setNotesMeta(null);
    setQuizQuestions([]);
    setSelectedAnswers({});
    setQuizSubmitted(false);
    setQuizMeta(null);
    setErrorMessage(null);
  }, [doc?.documentId]);

  if (!doc) {
    return (
      <GlassCard glowTone="indigo" padding="lg" className="min-h-[25rem]">
        <EmptyState
          icon={Sparkles}
          badge="Dual AI Document Engine"
          title="Upload a PDF to unlock AI Chat, Summaries, Notes & Quizzes"
          description="Every answer, chapter summary, study note, and quiz MCQ will be generated strictly from your uploaded PDF content."
        />
      </GlassCard>
    );
  }

  const nextId = () => {
    msgCounter.current += 1;
    return `pdf-msg-${msgCounter.current}`;
  };

  const handleAskQuestion = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = questionInput.trim();
    if (!trimmed || isChatLoading) return;

    const historySnapshot = chatMessages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setChatMessages((prev) => [
      ...prev,
      { id: nextId(), role: 'user', content: trimmed },
    ]);
    setQuestionInput('');
    setErrorMessage(null);
    setIsChatLoading(true);

    try {
      const res = await askPdfQuestion({
        doc,
        question: trimmed,
        history: historySnapshot,
        provider,
        language,
        currentPage,
        authAccessToken: session?.access_token,
      });

      setChatMessages((prev) => [
        ...prev,
        {
          id: nextId(),
          role: 'assistant',
          content: res.reply,
          providerUsed: res.providerUsed,
          fallbackUsed: res.fallbackUsed,
          matchedPages: res.matchedPages,
        },
      ]);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to answer PDF question.',
      );
    } finally {
      setIsChatLoading(false);
    }
  };

  const handleGenerateSummary = async () => {
    if (isSummaryLoading) return;
    setErrorMessage(null);
    setIsSummaryLoading(true);
    try {
      const res = await generatePdfSummary({
        doc,
        provider,
        language,
        authAccessToken: session?.access_token,
      });
      setSummaryText(res.summary);
      setSummaryMeta({
        providerUsed: res.providerUsed,
        fallbackUsed: res.fallbackUsed,
        matchedPages: res.matchedPages,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to summarize PDF.',
      );
    } finally {
      setIsSummaryLoading(false);
    }
  };

  const handleGenerateNotes = async () => {
    if (isNotesLoading) return;
    setErrorMessage(null);
    setIsNotesLoading(true);
    try {
      const res = await generatePdfNotes({
        doc,
        focusTopic: notesTopic.trim() || undefined,
        provider,
        language,
        authAccessToken: session?.access_token,
      });
      setNotesText(res.notes);
      setNotesMeta({
        providerUsed: res.providerUsed,
        fallbackUsed: res.fallbackUsed,
        matchedPages: res.matchedPages,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to generate PDF notes.',
      );
    } finally {
      setIsNotesLoading(false);
    }
  };

  const handleGenerateQuiz = async () => {
    if (isQuizLoading) return;
    setErrorMessage(null);
    setIsQuizLoading(true);
    try {
      const res = await generatePdfQuiz({
        doc,
        focusTopic: quizTopic.trim() || undefined,
        questionCount: quizCount,
        provider,
        language,
        authAccessToken: session?.access_token,
      });
      setQuizQuestions(res.questions);
      setSelectedAnswers({});
      setQuizSubmitted(false);
      setQuizMeta({
        providerUsed: res.providerUsed,
        fallbackUsed: res.fallbackUsed,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to generate PDF quiz.',
      );
    } finally {
      setIsQuizLoading(false);
    }
  };

  const quizScore = quizQuestions.reduce(
    (acc, q) => (selectedAnswers[q.id] === q.correctIndex ? acc + 1 : acc),
    0,
  );

  return (
    <GlassCard
      glowTone="indigo"
      padding="md"
      className="flex min-w-0 flex-col gap-4"
    >
      {/* Top Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div
          role="tablist"
          aria-label="PDF Study Modes"
          className="flex flex-wrap gap-1.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setActiveTab(tab.id);
                  setErrorMessage(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  isSelected
                    ? 'border-violet-400/45 bg-violet-500/20 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <Badge variant="cyan">Grounded in PDF</Badge>
      </div>

      {/* Shared Provider + Language Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Engine:
          </span>
          {PROVIDERS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setProvider(opt.value)}
              aria-pressed={provider === opt.value}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                provider === opt.value
                  ? 'border-sky-400/45 bg-sky-500/20 text-white'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Language:
          </span>
          {LANGUAGES.map((lang) => (
            <button
              key={lang.value}
              type="button"
              onClick={() => setLanguage(lang.value)}
              aria-pressed={language === lang.value}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                language === lang.value
                  ? 'border-violet-400/45 bg-violet-500/20 text-white'
                  : 'border-white/10 bg-white/[0.03] text-slate-300 hover:text-white'
              }`}
            >
              {lang.label}
            </button>
          ))}
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs text-rose-100"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Tab 1: AI PDF Chat */}
      {activeTab === 'chat' && (
        <div className="flex min-h-[26rem] flex-col justify-between gap-4">
          <div className="flex flex-1 flex-col gap-3 overflow-y-auto max-h-[24rem] pr-1">
            {chatMessages.length === 0 && !isChatLoading ? (
              <EmptyState
                icon={MessageSquare}
                badge="Gemini + Groq Smart Routing"
                title={`Ask anything about ${doc.fileName}`}
                description="Quick factual questions use Groq; deep document reasoning uses Gemini. Answers cite exact PDF pages."
              />
            ) : (
              <>
                {chatMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`min-w-0 max-w-[92%] sm:max-w-[86%] rounded-2xl border px-4 py-3 text-sm leading-relaxed ${
                          isUser
                            ? 'border-violet-400/35 bg-violet-600/20 text-white'
                            : 'border-white/10 bg-[#070b20]/85 text-slate-100'
                        }`}
                      >
                        {!isUser && (
                          <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] font-medium text-violet-300">
                            <span>EduNova PDF AI</span>
                            {msg.providerUsed && (
                              <span className="rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[10px] uppercase text-slate-200">
                                {msg.providerUsed}
                              </span>
                            )}
                            {msg.fallbackUsed && (
                              <span className="rounded-full border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 text-[10px] text-sky-200">
                                Auto Fallback
                              </span>
                            )}
                          </div>
                        )}

                        {isUser ? (
                          <p className="whitespace-pre-wrap break-words">
                            {msg.content}
                          </p>
                        ) : (
                          <>
                            <MarkdownRenderer content={msg.content} />
                            {msg.matchedPages && msg.matchedPages.length > 0 && (
                              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2">
                                <span className="text-[11px] text-slate-400">
                                  Sources:
                                </span>
                                {msg.matchedPages.map((p) => (
                                  <button
                                    key={p}
                                    type="button"
                                    onClick={() => onJumpToPage(p)}
                                    className="rounded-md border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                                  >
                                    Page {p}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                {isChatLoading && (
                  <div className="flex justify-start">
                    <div
                      role="status"
                      className="inline-flex items-center gap-2 rounded-2xl border border-violet-400/25 bg-[#070b20]/85 px-4 py-3 text-xs font-medium text-violet-200"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Searching PDF excerpts & answering...</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <form
            onSubmit={handleAskQuestion}
            className="flex flex-col gap-2 border-t border-white/10 pt-3 sm:flex-row sm:items-end"
          >
            <div className="flex-1">
              <label htmlFor="pdf-chat-question" className="sr-only">
                Ask a question about this PDF
              </label>
              <input
                id="pdf-chat-question"
                type="text"
                value={questionInput}
                onChange={(event) => setQuestionInput(event.target.value)}
                disabled={isChatLoading}
                placeholder={`Ask about ${doc.fileName}...`}
                className="w-full rounded-xl border border-white/12 bg-[#070b20]/80 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none focus:ring-2 focus:ring-violet-400/30"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="md"
              disabled={isChatLoading || !questionInput.trim()}
              rightIcon={
                isChatLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )
              }
            >
              {isChatLoading ? 'Asking...' : 'Ask PDF'}
            </Button>
          </form>
        </div>
      )}

      {/* Tab 2: PDF Summary */}
      {activeTab === 'summary' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-300">
              Generate chapter-wise summaries, important points, and simple concept explanations.
            </p>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={isSummaryLoading}
              onClick={() => void handleGenerateSummary()}
              leftIcon={
                isSummaryLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <BookOpen className="h-4 w-4" />
                )
              }
            >
              {isSummaryLoading ? 'Summarizing...' : 'Generate Summary'}
            </Button>
          </div>

          {summaryText ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#070b20]/75 p-4 max-h-[28rem] overflow-y-auto">
              {summaryMeta && (
                <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-2.5">
                  <Badge variant="purple">
                    {summaryMeta.providerUsed.toUpperCase()}
                  </Badge>
                  {summaryMeta.fallbackUsed && (
                    <Badge variant="cyan">Auto Fallback</Badge>
                  )}
                  {summaryMeta.matchedPages.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onJumpToPage(p)}
                      className="rounded-md border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[11px] text-sky-200 hover:bg-sky-500/15 cursor-pointer"
                    >
                      Page {p}
                    </button>
                  ))}
                </div>
              )}
              <MarkdownRenderer content={summaryText} />
            </div>
          ) : (
            <EmptyState
              icon={BookOpen}
              title="Ready to summarize this PDF"
              description="Click Generate Summary to build chapter summaries, key points, and simple explanations."
            />
          )}
        </div>
      )}

      {/* Tab 3: AI Notes */}
      {activeTab === 'notes' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                id="pdf-notes-focus"
                label="Optional Focus Topic"
                placeholder="e.g., Chapter 3, Thermodynamics (leave empty for whole PDF)"
                value={notesTopic}
                onChange={(event) => setNotesTopic(event.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={isNotesLoading}
              onClick={() => void handleGenerateNotes()}
              leftIcon={
                isNotesLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <NotebookPen className="h-4 w-4" />
                )
              }
            >
              {isNotesLoading ? 'Generating Notes...' : 'Generate Notes'}
            </Button>
          </div>

          {notesText ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#070b20]/75 p-4 max-h-[28rem] overflow-y-auto">
              {notesMeta && (
                <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-2.5">
                  <Badge variant="purple">
                    {notesMeta.providerUsed.toUpperCase()}
                  </Badge>
                  {notesMeta.fallbackUsed && (
                    <Badge variant="cyan">Auto Fallback</Badge>
                  )}
                  {notesMeta.matchedPages.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onJumpToPage(p)}
                      className="rounded-md border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[11px] text-sky-200 hover:bg-sky-500/15 cursor-pointer"
                    >
                      Page {p}
                    </button>
                  ))}
                </div>
              )}
              <MarkdownRenderer content={notesText} />
            </div>
          ) : (
            <EmptyState
              icon={NotebookPen}
              title="Structured study notes from your PDF"
              description="Select English or Hindi above and click Generate Notes to create revision sheets from this document."
            />
          )}
        </div>
      )}

      {/* Tab 4: AI Quiz */}
      {activeTab === 'quiz' && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Input
                id="pdf-quiz-focus"
                label="Optional Topic Scope"
                placeholder="e.g., Definitions, Chapter 2"
                value={quizTopic}
                onChange={(event) => setQuizTopic(event.target.value)}
              />
            </div>

            <div className="flex items-center gap-1.5">
              {[3, 5, 8].map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setQuizCount(count)}
                  aria-pressed={quizCount === count}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-semibold cursor-pointer ${
                    quizCount === count
                      ? 'border-fuchsia-400/45 bg-fuchsia-500/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300'
                  }`}
                >
                  {count} Qs
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="primary"
              size="md"
              disabled={isQuizLoading}
              onClick={() => void handleGenerateQuiz()}
              leftIcon={
                isQuizLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <BrainCircuit className="h-4 w-4" />
                )
              }
            >
              {isQuizLoading ? 'Creating Quiz...' : 'Generate Quiz'}
            </Button>
          </div>

          {quizQuestions.length > 0 ? (
            <div className="flex flex-col gap-4 max-h-[28rem] overflow-y-auto pr-1">
              {quizMeta && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="purple">
                      {quizMeta.providerUsed.toUpperCase()}
                    </Badge>
                    {quizMeta.fallbackUsed && (
                      <Badge variant="cyan">Auto Fallback</Badge>
                    )}
                  </div>
                  {quizSubmitted && (
                    <Badge variant="cyan">
                      Score: {quizScore} / {quizQuestions.length}
                    </Badge>
                  )}
                </div>
              )}

              {quizQuestions.map((q, qIdx) => {
                const chosen = selectedAnswers[q.id];
                return (
                  <div
                    key={q.id}
                    className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#070b20]/80 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-semibold text-white">
                        {qIdx + 1}. {q.question}
                      </p>
                      {q.sourcePage && (
                        <button
                          type="button"
                          onClick={() => onJumpToPage(q.sourcePage!)}
                          className="shrink-0 rounded-md border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] text-sky-200 hover:bg-sky-500/20 cursor-pointer"
                        >
                          Page {q.sourcePage}
                        </button>
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      {q.options.map((opt, optIdx) => {
                        const isPicked = chosen === optIdx;
                        const isCorrectOption = optIdx === q.correctIndex;

                        let optionClasses =
                          'border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.07]';
                        if (quizSubmitted) {
                          if (isCorrectOption) {
                            optionClasses =
                              'border-emerald-400/50 bg-emerald-500/15 text-emerald-100';
                          } else if (isPicked && !isCorrectOption) {
                            optionClasses =
                              'border-rose-400/50 bg-rose-500/15 text-rose-100';
                          }
                        } else if (isPicked) {
                          optionClasses =
                            'border-violet-400/50 bg-violet-500/20 text-white';
                        }

                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={quizSubmitted}
                            onClick={() =>
                              setSelectedAnswers((prev) => ({
                                ...prev,
                                [q.id]: optIdx,
                              }))
                            }
                            className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left text-xs sm:text-sm transition-colors cursor-pointer disabled:cursor-default ${optionClasses}`}
                          >
                            <span>{opt}</span>
                            {quizSubmitted && isCorrectOption && (
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-300" />
                            )}
                            {quizSubmitted && isPicked && !isCorrectOption && (
                              <XCircle className="h-4 w-4 shrink-0 text-rose-300" />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {quizSubmitted && (
                      <div className="rounded-xl border border-violet-400/20 bg-violet-500/10 p-3 text-xs leading-relaxed text-slate-200">
                        <strong className="text-violet-200">Explanation: </strong>
                        {q.explanation}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                {!quizSubmitted ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => setQuizSubmitted(true)}
                  >
                    Check Answers
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSelectedAnswers({});
                      setQuizSubmitted(false);
                    }}
                  >
                    Retry Quiz
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <EmptyState
              icon={FileText}
              title="Practice MCQs grounded in this PDF"
              description="Click Generate Quiz to create multiple-choice questions with answers and explanations from your document."
            />
          )}
        </div>
      )}
    </GlassCard>
  );
}
