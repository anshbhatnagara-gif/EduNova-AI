import { useMemo, useState } from 'react';
import {
  BookmarkCheck,
  Download,
  ExternalLink,
  Search,
  Trash2,
} from 'lucide-react';
import type { SavedNoteItem } from '../../services/notesService';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/EmptyState';
import { GlassCard } from '../ui/GlassCard';
import { Input } from '../ui/Input';

interface SavedNotesPanelProps {
  notes: SavedNoteItem[];
  isLoading: boolean;
  deletingId: string | null;
  activeNoteId?: string | null;
  onLoadNote: (note: SavedNoteItem) => void;
  onDownloadPdf: (note: SavedNoteItem) => void;
  onDeleteNote: (noteId: string) => void;
}

export function SavedNotesPanel({
  notes,
  isLoading,
  deletingId,
  activeNoteId,
  onLoadNote,
  onDownloadPdf,
  onDeleteNote,
}: SavedNotesPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredNotes = useMemo(() => {
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) return notes;
    return notes.filter(
      (note) =>
        note.title.toLowerCase().includes(trimmed) ||
        note.topic.toLowerCase().includes(trimmed) ||
        note.style.toLowerCase().includes(trimmed),
    );
  }, [notes, searchQuery]);

  return (
    <section id="saved-notes-library" aria-label="Saved Notes Library">
      <GlassCard glowTone="indigo" padding="md" className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-violet-400/35 bg-violet-500/20 text-violet-200">
              <BookmarkCheck className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-white">
                Saved Study Guides
              </h2>
              <p className="text-xs text-slate-400">
                Access, reload, export as PDF, or manage your saved notes.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Badge variant={notes.length > 0 ? 'purple' : 'neutral'}>
              {notes.length} {notes.length === 1 ? 'Saved Note' : 'Saved Notes'}
            </Badge>
            {notes.length > 0 && (
              <div className="w-52 sm:w-64">
                <Input
                  id="saved-notes-search"
                  label="Filter Library"
                  placeholder="Search saved notes..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  icon={<Search className="h-4 w-4" />}
                />
              </div>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-6 text-center text-xs text-slate-300">
            Loading your saved study guides...
          </div>
        ) : filteredNotes.length === 0 ? (
          <EmptyState
            icon={BookmarkCheck}
            badge={notes.length === 0 ? 'Empty Library' : 'No Match'}
            title={
              notes.length === 0
                ? 'No saved notes yet'
                : 'No saved notes match your search'
            }
            description={
              notes.length === 0
                ? 'Generate study notes above and click "Save Notes" to keep them in your library.'
                : 'Try clearing the search query or searching by topic or output style.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {filteredNotes.map((note) => {
              const isSelected = activeNoteId === note.id;
              const languageLabel =
                note.language === 'hi' ? 'Hindi' : 'English';
              const detailLabel =
                note.detailLevel === 'short' ? 'Short' : 'Detailed';

              return (
                <article
                  key={note.id}
                  className={`flex flex-col justify-between gap-3 rounded-xl border p-4 transition-all ${
                    isSelected
                      ? 'border-violet-400/50 bg-violet-500/15'
                      : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-white line-clamp-1">
                        {note.title}
                      </h3>
                      <span className="shrink-0 text-[11px] text-slate-400">
                        {new Date(note.createdAt).toLocaleDateString('en-US', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="purple">{note.style}</Badge>
                      <Badge variant="cyan">{languageLabel}</Badge>
                      <Badge variant="neutral">{detailLabel}</Badge>
                    </div>

                    <p className="text-xs leading-relaxed text-slate-300 line-clamp-2">
                      {note.content.replace(/[#*`>|_]/g, '').slice(0, 140)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
                      onClick={() => onLoadNote(note)}
                    >
                      Open
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      leftIcon={<Download className="h-3.5 w-3.5" />}
                      onClick={() => onDownloadPdf(note)}
                    >
                      PDF
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={deletingId === note.id}
                      leftIcon={<Trash2 className="h-3.5 w-3.5 text-rose-300" />}
                      onClick={() => onDeleteNote(note.id)}
                      aria-label={`Delete ${note.title}`}
                      className="ml-auto text-rose-200 hover:bg-rose-500/15 hover:text-rose-100"
                    >
                      {deletingId === note.id ? 'Deleting...' : 'Delete'}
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
