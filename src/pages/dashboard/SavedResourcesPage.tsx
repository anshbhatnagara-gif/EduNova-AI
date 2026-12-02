import { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  Download,
  ExternalLink,
  Search,
  Trash2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PreviewBanner } from '../../components/dashboard/PreviewBanner';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { GlassCard } from '../../components/ui/GlassCard';
import { Input } from '../../components/ui/Input';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAuth } from '../../context/AuthContext';
import {
  deleteSavedNote,
  listSavedNotes,
  type SavedNoteItem,
} from '../../services/notesService';
import {
  formatQuizDuration,
  listQuizHistory,
  type QuizHistoryItem,
} from '../../services/quizService';
import { downloadNotesAsPdf } from '../../utils/notesPdfExport';

const RESOURCE_FILTERS = [
  'All',
  'Chats',
  'PDFs',
  'Notes',
  'Quizzes',
  'Flashcards',
] as const;

export function SavedResourcesPage() {
  const [selectedCategory, setSelectedCategory] =
    useState<(typeof RESOURCE_FILTERS)[number]>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [savedNotes, setSavedNotes] = useState<SavedNoteItem[]>([]);
  const [quizHistory, setQuizHistory] = useState<QuizHistoryItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { session } = useAuth();
  const accessToken = session?.access_token;
  const navigate = useNavigate();

  useEffect(() => {
    if (!accessToken) {
      setSavedNotes([]);
      setQuizHistory([]);
      return;
    }

    let isMounted = true;
    setIsLoading(true);

    Promise.allSettled([
      listSavedNotes(accessToken),
      listQuizHistory(accessToken),
    ])
      .then(([notesRes, quizzesRes]) => {
        if (!isMounted) return;
        if (notesRes.status === 'fulfilled') {
          setSavedNotes(notesRes.value.notes);
        }
        if (quizzesRes.status === 'fulfilled') {
          setQuizHistory(quizzesRes.value.history);
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsLoading(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [accessToken]);

  const visibleNotes = useMemo(() => {
    if (selectedCategory !== 'All' && selectedCategory !== 'Notes') {
      return [];
    }
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) return savedNotes;
    return savedNotes.filter(
      (note) =>
        note.title.toLowerCase().includes(trimmed) ||
        note.topic.toLowerCase().includes(trimmed) ||
        note.style.toLowerCase().includes(trimmed) ||
        note.content.toLowerCase().includes(trimmed),
    );
  }, [savedNotes, selectedCategory, searchQuery]);

  const visibleQuizzes = useMemo(() => {
    if (selectedCategory !== 'All' && selectedCategory !== 'Quizzes') {
      return [];
    }
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) return quizHistory;
    return quizHistory.filter(
      (attempt) =>
        attempt.topic.toLowerCase().includes(trimmed) ||
        attempt.questionFormat.toLowerCase().includes(trimmed) ||
        attempt.difficulty.toLowerCase().includes(trimmed),
    );
  }, [quizHistory, selectedCategory, searchQuery]);

  const totalVisibleCount = visibleNotes.length + visibleQuizzes.length;

  const handleDeleteNote = async (noteId: string) => {
    setDeletingId(noteId);
    try {
      await deleteSavedNote(noteId, accessToken);
      setSavedNotes((prev) => prev.filter((item) => item.id !== noteId));
    } catch {
      // Ignore transient errors cleanly
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Personal • Library"
        icon={Bookmark}
        title="Saved Resources"
        description="Browse bookmarked study guides from Notes Generator and completed quiz attempts from Quiz Generator."
      />

      {totalVisibleCount === 0 && !isLoading && (
        <PreviewBanner message="Saved study guides from Notes Generator and completed quizzes from Quiz Generator appear here automatically; Chats, PDFs, and Flashcards libraries will populate as those modules add persistence." />
      )}

      <GlassCard glowTone="violet" padding="md" className="flex flex-col gap-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-wrap gap-2">
            {RESOURCE_FILTERS.map((category) => (
              <button
                key={category}
                type="button"
                onClick={() => setSelectedCategory(category)}
                aria-pressed={selectedCategory === category}
                className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition-all cursor-pointer ${
                  selectedCategory === category
                    ? 'border-violet-400/45 bg-violet-500/20 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]'
                }`}
              >
                {category}
              </button>
            ))}
          </div>

          <div className="w-full lg:w-72">
            <Input
              id="saved-resources-search"
              label="Filter Library"
              placeholder="Search saved resources..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              icon={<Search className="h-4 w-4" />}
            />
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-white/10 pt-4">
          <span className="text-xs text-slate-400">
            Showing category:{' '}
            <strong className="text-slate-200">{selectedCategory}</strong>
          </span>
          <Badge variant={totalVisibleCount > 0 ? 'purple' : 'neutral'}>
            {totalVisibleCount} {totalVisibleCount === 1 ? 'Item' : 'Items'}
          </Badge>
        </div>

        {isLoading ? (
          <div className="py-8 text-center text-xs text-slate-300">
            Loading saved resources...
          </div>
        ) : totalVisibleCount === 0 ? (
          <EmptyState
            icon={Bookmark}
            badge="Library Empty"
            title="No saved resources yet"
            description="Items you save from Notes Generator and Quiz Generator appear here for quick review."
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {visibleNotes.map((note) => (
              <article
                key={`note-${note.id}`}
                className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold text-white">
                      {note.title}
                    </h2>
                    <Badge variant="purple">Notes</Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="neutral">{note.style}</Badge>
                    <Badge variant="cyan">
                      {note.language === 'hi' ? 'Hindi' : 'English'}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-300 line-clamp-2">
                    {note.content.replace(/[#*`>|_]/g, '').slice(0, 150)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
                    onClick={() =>
                      navigate('/dashboard/notes', {
                        state: { openNoteId: note.id },
                      })
                    }
                  >
                    Open in Notes Generator
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                    onClick={() =>
                      downloadNotesAsPdf({
                        title: note.title,
                        style: note.style,
                        language: note.language,
                        detailLevel: note.detailLevel,
                        content: note.content,
                      })
                    }
                  >
                    PDF
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={deletingId === note.id}
                    leftIcon={<Trash2 className="h-3.5 w-3.5 text-rose-300" />}
                    onClick={() => void handleDeleteNote(note.id)}
                    aria-label={`Delete ${note.title}`}
                    className="ml-auto text-rose-200 hover:bg-rose-500/15"
                  >
                    Delete
                  </Button>
                </div>
              </article>
            ))}

            {visibleQuizzes.map((attempt) => (
              <article
                key={`quiz-${attempt.id}`}
                className="flex flex-col justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold text-white">
                      {attempt.topic}
                    </h2>
                    <Badge variant="cyan">
                      Quiz • {attempt.scorePercentage}%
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
                    {formatQuizDuration(attempt.durationSeconds)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
                    onClick={() =>
                      navigate('/dashboard/quiz', {
                        state: { openHistoryId: attempt.id },
                      })
                    }
                  >
                    Review in Quiz Generator
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </GlassCard>
    </>
  );
}
