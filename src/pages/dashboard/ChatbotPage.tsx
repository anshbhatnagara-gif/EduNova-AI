import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { GlassCard } from '../../components/ui/GlassCard';
import { PageHeader } from '../../components/ui/PageHeader';
import { MarkdownRenderer } from '../../components/chat/MarkdownRenderer';
import { useAuth } from '../../context/AuthContext';
import {
  sendAiChatRequest,
  type AiChatResponse,
  type AiLanguage,
  type AiProviderName,
  type ChatHistoryMessage,
  type ProviderPreference,
  type TutorMode,
} from '../../services/aiService';

const TUTOR_MODES: TutorMode[] = ['Concept Tutor', 'Step-by-Step', 'Exam Prep'];

const PROVIDER_OPTIONS: Array<{
  value: ProviderPreference;
  label: string;
  hint: string;
}> = [
  {
    value: 'auto',
    label: 'Auto (Smart)',
    hint: 'Groq for fast Q&A & quizzes; Gemini for coding, docs & deep steps.',
  },
  {
    value: 'groq',
    label: 'Groq',
    hint: 'Fast primary responses with automatic Gemini fallback.',
  },
  {
    value: 'gemini',
    label: 'Gemini',
    hint: 'Deep reasoning & coding with automatic Groq fallback.',
  },
];

const LANGUAGE_OPTIONS: Array<{ value: AiLanguage; label: string }> = [
  { value: 'auto', label: 'Auto (EN / HI)' },
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'हिंदी (Hindi)' },
];

const STARTER_PROMPTS = [
  'Explain Newton’s Second Law with a real-life example',
  'प्रकाश संश्लेषण (Photosynthesis) को सरल हिंदी में समझाओ',
  'Step-by-step explain how binary search works in TypeScript',
];

interface UiChatMessage extends ChatHistoryMessage {
  id: string;
  providerUsed?: AiProviderName;
  fallbackUsed?: boolean;
  routingReason?: string;
}

export function ChatbotPage() {
  const [selectedMode, setSelectedMode] = useState<TutorMode>('Concept Tutor');
  const [selectedProvider, setSelectedProvider] =
    useState<ProviderPreference>('auto');
  const [selectedLanguage, setSelectedLanguage] = useState<AiLanguage>('auto');
  const [promptDraft, setPromptDraft] = useState('');
  const [messages, setMessages] = useState<UiChatMessage[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastMeta, setLastMeta] = useState<Pick<
    AiChatResponse,
    'providerUsed' | 'fallbackUsed' | 'routingReason'
  > | null>(null);

  const messageCounterRef = useRef(0);
  const { session } = useAuth();

  const nextId = () => {
    messageCounterRef.current += 1;
    return `msg-${messageCounterRef.current}`;
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;

    const historySnapshot: ChatHistoryMessage[] = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    const userMsg: UiChatMessage = {
      id: nextId(),
      role: 'user',
      content: trimmed,
    };

    setMessages((prev) => [...prev, userMsg]);
    setPromptDraft('');
    setErrorMessage(null);
    setIsSending(true);

    try {
      const response = await sendAiChatRequest({
        message: trimmed,
        history: historySnapshot,
        provider: selectedProvider,
        mode: selectedMode,
        language: selectedLanguage,
        taskType: 'chat',
        accessToken: session?.access_token,
      });

      const assistantMsg: UiChatMessage = {
        id: nextId(),
        role: 'assistant',
        content: response.reply,
        providerUsed: response.providerUsed,
        fallbackUsed: response.fallbackUsed,
        routingReason: response.routingReason,
      };

      setMessages((prev) => [...prev, assistantMsg]);
      setLastMeta({
        providerUsed: response.providerUsed,
        fallbackUsed: response.fallbackUsed,
        routingReason: response.routingReason,
      });
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : 'Something went wrong while contacting the Dual AI engine.';
      setErrorMessage(message);
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage(promptDraft);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void sendMessage(promptDraft);
    }
  };

  const handleClearChat = () => {
    setMessages([]);
    setErrorMessage(null);
    setLastMeta(null);
  };

  const activeProviderMeta = PROVIDER_OPTIONS.find(
    (option) => option.value === selectedProvider,
  );

  return (
    <>
      <PageHeader
        eyebrow="Main Menu • Dual AI Tutor"
        icon={MessageSquare}
        title="AI Chatbot"
        description="Conversational study companion powered by Groq and Google Gemini with smart routing, automatic failover, and English/Hindi explanations."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard
          glowTone="violet"
          padding="md"
          className="lg:col-span-4 flex flex-col gap-5"
        >
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Tutoring Mode
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {TUTOR_MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSelectedMode(mode)}
                  aria-pressed={selectedMode === mode}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                    selectedMode === mode
                      ? 'border-violet-400/45 bg-violet-500/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-white/10 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              AI Engine Selection
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {PROVIDER_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setSelectedProvider(option.value)}
                  aria-pressed={selectedProvider === option.value}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                    selectedProvider === option.value
                      ? 'border-sky-400/45 bg-sky-500/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {activeProviderMeta && (
              <p className="mt-2.5 text-xs leading-relaxed text-slate-400">
                {activeProviderMeta.hint}
              </p>
            )}
          </div>

          <div className="border-t border-white/10 pt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Response Language
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {LANGUAGE_OPTIONS.map((lang) => (
                <button
                  key={lang.value}
                  type="button"
                  onClick={() => setSelectedLanguage(lang.value)}
                  aria-pressed={selectedLanguage === lang.value}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
                    selectedLanguage === lang.value
                      ? 'border-violet-400/45 bg-violet-500/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3 border-t border-white/10 pt-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Current Session
              </p>
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearChat}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-violet-200 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>New Chat</span>
                </button>
              )}
            </div>

            {messages.length === 0 ? (
              <EmptyState
                icon={MessageSquare}
                title="No messages yet"
                description="Ask a study question to begin your conversation with EduNova AI."
                className="py-6"
              />
            ) : (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs text-slate-300">
                <p className="font-semibold text-white">
                  {messages.length} {messages.length === 1 ? 'message' : 'messages'} in thread
                </p>
                <p className="mt-1 text-slate-400">
                  Conversational context is preserved across follow-up questions.
                </p>
              </div>
            )}
          </div>
        </GlassCard>

        <GlassCard
          glowTone="indigo"
          padding="md"
          className="lg:col-span-8 flex min-h-[30rem] flex-col justify-between gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-300" />
              <span className="text-sm font-semibold text-white">
                {selectedMode} Workspace
              </span>
            </div>
            <div className="flex items-center gap-2">
              {lastMeta ? (
                <>
                  <Badge variant="purple">
                    {lastMeta.providerUsed === 'groq' ? 'Groq' : 'Gemini'}
                  </Badge>
                  {lastMeta.fallbackUsed && (
                    <Badge variant="cyan">Fallback Used</Badge>
                  )}
                </>
              ) : (
                <Badge variant="cyan">Dual AI Ready</Badge>
              )}
            </div>
          </div>

          <div
            className="flex flex-1 flex-col gap-4 overflow-y-auto max-h-[26rem] pr-1"
            aria-live="polite"
          >
            {messages.length === 0 && !isSending ? (
              <div className="my-auto flex flex-col gap-4">
                <EmptyState
                  icon={Sparkles}
                  badge="Groq + Gemini Dual Engine"
                  title="Ask any study question in English or Hindi"
                  description="Choose Auto for smart routing or select Groq / Gemini directly. Follow-up questions keep your conversation history."
                />

                <div className="flex flex-wrap justify-center gap-2">
                  {STARTER_PROMPTS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void sendMessage(starter)}
                      className="rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-left text-xs text-slate-200 transition-colors hover:border-violet-400/40 hover:bg-violet-500/15 hover:text-white cursor-pointer"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`min-w-0 max-w-[92%] sm:max-w-[85%] rounded-2xl border px-4 py-3 text-sm leading-relaxed ${
                          isUser
                            ? 'border-violet-400/35 bg-violet-600/20 text-white'
                            : 'border-white/10 bg-[#070b20]/85 text-slate-100'
                        }`}
                      >
                        {!isUser && (
                          <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px] font-medium text-violet-300">
                            <span>EduNova AI</span>
                            {msg.providerUsed && (
                              <span className="rounded-full border border-white/15 bg-white/[0.05] px-2 py-0.5 text-[10px] uppercase tracking-wider text-slate-200">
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
                          <MarkdownRenderer content={msg.content} />
                        )}
                      </div>
                    </div>
                  );
                })}

                {isSending && (
                  <div className="flex justify-start">
                    <div
                      role="status"
                      className="inline-flex items-center gap-2.5 rounded-2xl border border-violet-400/25 bg-[#070b20]/85 px-4 py-3 text-xs font-medium text-violet-200"
                    >
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Thinking with EduNova Dual AI...</span>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-4 py-3 text-xs leading-relaxed text-rose-100"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span>{errorMessage}</span>
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="flex flex-col gap-3 border-t border-white/10 pt-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label htmlFor="chat-prompt-input" className="sr-only">
                  Ask a study question
                </label>
                <textarea
                  id="chat-prompt-input"
                  rows={2}
                  value={promptDraft}
                  onChange={(event) => setPromptDraft(event.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={isSending}
                  placeholder="Ask anything in English or Hindi... (Enter to send, Shift+Enter for new line)"
                  className="w-full resize-none rounded-xl border border-white/12 bg-[#070b20]/80 p-3 text-sm text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none focus:ring-2 focus:ring-violet-400/30 disabled:opacity-60"
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={isSending || promptDraft.trim().length === 0}
                rightIcon={
                  isSending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )
                }
              >
                {isSending ? 'Sending...' : 'Send'}
              </Button>
            </div>
          </form>
        </GlassCard>
      </div>
    </>
  );
}
