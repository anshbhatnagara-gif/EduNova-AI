import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import {
  AlertCircle,
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  FileCheck2,
  Loader2,
  NotebookPen,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { MarkdownRenderer } from '../../components/chat/MarkdownRenderer';
import { SavedNotesPanel } from '../../components/notes/SavedNotesPanel';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { GlassCard } from '../../components/ui/GlassCard';
import { Input, Textarea } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAuth } from '../../context/AuthContext';
import type { AiProviderName, ProviderPreference } from '../../services/aiService';
import {
  deleteSavedNote,
  generateStudyNotes,
  listSavedNotes,
  NOTE_OUTPUT_STYLES,
  saveStudyNote,
  type NoteDetailLevel,
  type NoteLanguage,
  type NoteOutputStyle,
  type SavedNoteItem,
} from '../../services/notesService';
import { downloadNotesAsPdf } from '../../utils/notesPdfExport';

const LANGUAGE_OPTIONS: Array<{ value: NoteLanguage; label: string }> = [
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
];

const DETAIL_OPTIONS: Array<{ value: NoteDetailLevel; label: string }> = [
  { value: 'short', label: 'Short' },
  { value: 'detailed', label: 'Detailed' },
];

const PROVIDER_OPTIONS: Array<{ value: ProviderPreference; label: string }> = [
  { value: 'auto', label: 'Auto (Smart)' },
  { value: 'gemini', label: 'Gemini' },
  { value: 'groq', label: 'Groq' },
];

interface CanvasMeta {
  topic: string;
  style: NoteOutputStyle;
  language: NoteLanguage;
  detailLevel: NoteDetailLevel;
  providerUsed?: AiProviderName;
  fallbackUsed?: boolean;
  model?: string;
}

export function NotesGeneratorPage() {
  const { session } = useAuth();
  const accessToken = session?.access_token;
  const location = useLocation();
  const requestedNoteId = (location.state as { openNoteId?: string } | null)
    ?.openNoteId;

  // Configuration state
  const [selectedFormat, setSelectedFormat] =
    useState<NoteOutputStyle>('Structured Outline');
  const [topic, setTopic] = useState('');
  const [sourceMaterial, setSourceMaterial] = useState('');
  const [language, setLanguage] = useState<NoteLanguage>('en');
  const [detailLevel, setDetailLevel] = useState<NoteDetailLevel>('detailed');
  const [provider, setProvider] = useState<ProviderPreference>('auto');

  // Canvas & generation state
  const [notesContent, setNotesContent] = useState('');
  const [canvasMeta, setCanvasMeta] = useState<CanvasMeta | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Saved notes state
  const [savedNotes, setSavedNotes] = useState<SavedNoteItem[]>([]);
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [activeSavedId, setActiveSavedId] = useState<string | null>(null);
  const [showSavedDrawer, setShowSavedDrawer] = useState(false);

  const copyTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!accessToken) {
      setSavedNotes([]);
      return;
    }

    let isMounted = true;
    setIsLoadingSaved(true);

    listSavedNotes(accessToken)
      .then((res) => {
        if (!isMounted) return;
        setSavedNotes(res.notes);
        if (requestedNoteId) {
          const match = res.notes.find((item) => item.id === requestedNoteId);
          if (match) {
            setTopic(match.topic);
            setSourceMaterial(match.sourceMaterial);
            setSelectedFormat(match.style);
            setLanguage(match.language);
            setDetailLevel(match.detailLevel);
            setNotesContent(match.content);
            setCanvasMeta({
              topic: match.topic,
              style: match.style,
              language: match.language,
              detailLevel: match.detailLevel,
              providerUsed: match.providerUsed,
              model: match.model,
            });
            setActiveSavedId(match.id);
          }
        }
      })
      .catch(() => {
        // Silent fallback on initial background fetch if server isn't started yet
      })
      .finally(() => {
        if (isMounted) {
          setIsLoadingSaved(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [accessToken, requestedNoteId]);

  const runGeneration = async () => {
    const trimmedTopic = topic.trim();
    if (trimmedTopic.length < 2) {
      setErrorMessage(
        'Please enter a Course or Topic Title (at least 2 characters) before generating notes.',
      );
      return;
    }

    setErrorMessage(null);
    setStatusMessage(null);
    setIsGenerating(true);
    setIsEditing(false);

    try {
      const response = await generateStudyNotes({
        topic: trimmedTopic,
        sourceMaterial: sourceMaterial.trim(),
        style: selectedFormat,
        language,
        detailLevel,
        provider,
        accessToken,
      });

      setNotesContent(response.notes);
      setActiveSavedId(null);
      setCanvasMeta({
        topic: response.topic,
        style: response.style,
        language: response.language,
        detailLevel: response.detailLevel,
        providerUsed: response.providerUsed,
        fallbackUsed: response.fallbackUsed,
        model: response.model,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to generate study notes. Please try again.',
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runGeneration();
  };

  const handleCopyNotes = async () => {
    if (!notesContent.trim()) return;
    try {
      await navigator.clipboard.writeText(notesContent);
      setCopied(true);
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMessage(
        'Clipboard access was blocked by your browser. You can copy directly from Edit mode.',
      );
    }
  };

  const handleSaveNotes = async () => {
    if (!notesContent.trim() || !canvasMeta) return;
    setErrorMessage(null);
    setStatusMessage(null);
    setIsSaving(true);

    try {
      const { note } = await saveStudyNote({
        title: canvasMeta.topic,
        topic: canvasMeta.topic,
        sourceMaterial: sourceMaterial.trim(),
        style: canvasMeta.style,
        language: canvasMeta.language,
        detailLevel: canvasMeta.detailLevel,
        content: notesContent,
        providerUsed: canvasMeta.providerUsed,
        model: canvasMeta.model,
        accessToken,
      });

      setSavedNotes((prev) => [note, ...prev.filter((n) => n.id !== note.id)]);
      setActiveSavedId(note.id);
      setShowSavedDrawer(true);
      setStatusMessage('Study notes saved to your personal library.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to save notes.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadPdf = (target?: {
    title: string;
    style: NoteOutputStyle;
    language: NoteLanguage;
    detailLevel: NoteDetailLevel;
    content: string;
  }) => {
    const payload = target ?? {
      title: canvasMeta?.topic || topic.trim() || 'Study Guide',
      style: canvasMeta?.style ?? selectedFormat,
      language: canvasMeta?.language ?? language,
      detailLevel: canvasMeta?.detailLevel ?? detailLevel,
      content: notesContent,
    };

    if (!payload.content.trim()) return;

    try {
      const fileName = downloadNotesAsPdf(payload);
      setStatusMessage(`Exported PDF: ${fileName}`);
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to export notes as PDF.',
      );
    }
  };

  const handleLoadSavedNote = (note: SavedNoteItem) => {
    setTopic(note.topic);
    setSourceMaterial(note.sourceMaterial);
    setSelectedFormat(note.style);
    setLanguage(note.language);
    setDetailLevel(note.detailLevel);
    setNotesContent(note.content);
    setCanvasMeta({
      topic: note.topic,
      style: note.style,
      language: note.language,
      detailLevel: note.detailLevel,
      providerUsed: note.providerUsed,
      model: note.model,
    });
    setActiveSavedId(note.id);
    setIsEditing(false);
    setErrorMessage(null);
    setStatusMessage(`Loaded "${note.title}" onto Study Guide Canvas.`);
  };

  const handleDeleteSavedNote = async (noteId: string) => {
    setDeletingId(noteId);
    setErrorMessage(null);
    try {
      await deleteSavedNote(noteId, accessToken);
      setSavedNotes((prev) => prev.filter((item) => item.id !== noteId));
      if (activeSavedId === noteId) {
        setActiveSavedId(null);
      }
      setStatusMessage('Saved note deleted.');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to delete saved note.',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const activeStyleDisplay = canvasMeta?.style ?? selectedFormat;
  const activeLanguageDisplay =
    (canvasMeta?.language ?? language) === 'hi' ? 'Hindi' : 'English';
  const activeDetailDisplay =
    (canvasMeta?.detailLevel ?? detailLevel) === 'short' ? 'Short' : 'Detailed';

  const savedCountLabel = `${savedNotes.length} ${
    savedNotes.length === 1 ? 'Saved Note' : 'Saved Notes'
  }`;

  return (
    <>
      <PageHeader
        eyebrow="Main Menu • Synthesis Engine"
        icon={NotebookPen}
        title="Notes Generator"
        description="Transform raw lecture outlines, readings, and course topics into cleanly structured revision sheets."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <GlassCard glowTone="indigo" padding="md" className="lg:col-span-5">
          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white">
                Note Configuration
              </h2>
              <Badge variant="purple">{selectedFormat}</Badge>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-xs font-semibold tracking-wide text-slate-200">
                Output Style
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {NOTE_OUTPUT_STYLES.map((format) => (
                  <button
                    key={format}
                    type="button"
                    onClick={() => setSelectedFormat(format)}
                    aria-pressed={selectedFormat === format}
                    className={`rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-all cursor-pointer ${
                      selectedFormat === format
                        ? 'border-violet-400/45 bg-violet-500/20 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                    }`}
                  >
                    {format}
                  </button>
                ))}
              </div>
            </div>

            <Input
              id="notes-topic"
              label="Course or Topic Title"
              required
              maxLength={200}
              placeholder="e.g., Cellular Respiration & ATP Synthesis"
              value={topic}
              onChange={(event) => {
                setTopic(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
            />

            <Textarea
              id="notes-source"
              label="Source Outline / Key Concepts (Optional)"
              rows={4}
              maxLength={12000}
              placeholder="Paste lecture points, reading excerpts, or syllabus objectives to ground your study guide..."
              value={sourceMaterial}
              onChange={(event) => setSourceMaterial(event.target.value)}
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold tracking-wide text-slate-200">
                  Notes Language
                </span>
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

              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold tracking-wide text-slate-200">
                  Detail Level
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {DETAIL_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setDetailLevel(option.value)}
                      aria-pressed={detailLevel === option.value}
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition-all cursor-pointer ${
                        detailLevel === option.value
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
              <span className="text-xs font-semibold tracking-wide text-slate-200">
                AI Engine
              </span>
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
              disabled={isGenerating}
              leftIcon={
                isGenerating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )
              }
            >
              {isGenerating ? 'Generating Notes...' : 'Generate Notes'}
            </Button>
          </form>
        </GlassCard>

        <GlassCard
          glowTone="violet"
          padding="lg"
          className="lg:col-span-7 flex min-h-[28rem] flex-col gap-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-white">
                Study Guide Canvas
              </h2>
              <Badge variant="purple">{activeStyleDisplay}</Badge>
              <Badge variant="cyan">{activeLanguageDisplay}</Badge>
              {canvasMeta && (
                <Badge variant="neutral">{activeDetailDisplay}</Badge>
              )}
              {canvasMeta?.providerUsed && (
                <Badge
                  variant="neutral"
                  className="border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                >
                  {canvasMeta.providerUsed === 'gemini' ? 'Gemini' : 'Groq'}
                  {canvasMeta.fallbackUsed ? ' (Fallback)' : ''}
                </Badge>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setShowSavedDrawer((prev) => !prev);
                document
                  .getElementById('saved-notes-library')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              }}
              aria-expanded={showSavedDrawer}
              className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs font-semibold text-slate-200 transition-colors hover:border-violet-400/40 hover:bg-violet-500/15 hover:text-white cursor-pointer"
            >
              {savedCountLabel}
            </button>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-400/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
              <span>{errorMessage}</span>
            </div>
          )}

          {statusMessage && !errorMessage && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200"
            >
              <Check className="h-4 w-4 shrink-0 text-emerald-300" />
              <span>{statusMessage}</span>
            </div>
          )}

          {notesContent && (
            <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={
                  copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-300" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )
                }
                onClick={() => void handleCopyNotes()}
              >
                {copied ? 'Copied!' : 'Copy Notes'}
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                leftIcon={
                  isEditing ? (
                    <Eye className="h-3.5 w-3.5" />
                  ) : (
                    <Edit3 className="h-3.5 w-3.5" />
                  )
                }
                onClick={() => setIsEditing((prev) => !prev)}
              >
                {isEditing ? 'Preview Notes' : 'Edit Notes'}
              </Button>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isGenerating}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
                onClick={() => void runGeneration()}
              >
                Regenerate Notes
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSaving || !notesContent.trim()}
                leftIcon={
                  activeSavedId ? (
                    <BookmarkCheck className="h-3.5 w-3.5 text-emerald-300" />
                  ) : (
                    <Bookmark className="h-3.5 w-3.5" />
                  )
                }
                onClick={() => void handleSaveNotes()}
              >
                {isSaving ? 'Saving...' : activeSavedId ? 'Saved' : 'Save Notes'}
              </Button>

              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Download className="h-3.5 w-3.5" />}
                onClick={() => handleDownloadPdf()}
              >
                Download PDF
              </Button>
            </div>
          )}

          {isGenerating ? (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#050817]/60 px-6 py-12 text-center"
            >
              <Loader2 className="h-8 w-8 animate-spin text-violet-300" />
              <p className="text-sm font-semibold text-white">
                Synthesizing {selectedFormat} ({language === 'hi' ? 'Hindi' : 'English'})...
              </p>
              <p className="max-w-sm text-xs text-slate-400">
                Routing your request through EduNova Dual AI for clean headings, formulas, and structured examples.
              </p>
            </div>
          ) : !notesContent ? (
            <div className="flex flex-1 items-center justify-center">
              <EmptyState
                icon={FileCheck2}
                badge={selectedFormat}
                title="No generated notes yet"
                description="Choose an output style, enter your topic or paste lecture points, and click Generate Notes to build your study guide."
              />
            </div>
          ) : isEditing ? (
            <div className="flex flex-1 flex-col gap-2">
              <label
                htmlFor="notes-canvas-editor"
                className="text-xs font-medium text-slate-300"
              >
                Edit Markdown Content
              </label>
              <textarea
                id="notes-canvas-editor"
                aria-label="Edit notes Markdown"
                rows={16}
                value={notesContent}
                onChange={(event) => {
                  setNotesContent(event.target.value);
                  setActiveSavedId(null);
                }}
                className="w-full flex-1 rounded-xl border border-white/15 bg-[#050817]/80 p-4 font-mono text-xs leading-relaxed text-slate-100 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-400/30"
              />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto rounded-2xl border border-white/10 bg-[#050817]/60 p-5">
              <MarkdownRenderer content={notesContent} />
            </div>
          )}
        </GlassCard>
      </div>

      <SavedNotesPanel
        notes={savedNotes}
        isLoading={isLoadingSaved}
        deletingId={deletingId}
        activeNoteId={activeSavedId}
        onLoadNote={handleLoadSavedNote}
        onDownloadPdf={(note) =>
          handleDownloadPdf({
            title: note.title,
            style: note.style,
            language: note.language,
            detailLevel: note.detailLevel,
            content: note.content,
          })
        }
        onDeleteNote={(noteId) => void handleDeleteSavedNote(noteId)}
      />
    </>
  );
}
