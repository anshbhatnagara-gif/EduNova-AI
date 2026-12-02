import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { UploadedPdfDocument } from '../../services/pdfService';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { GlassCard } from '../ui/GlassCard';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface PdfReaderPanelProps {
  document: UploadedPdfDocument | null;
  currentPage: number;
  onChangePage: (page: number) => void;
}

interface SearchMatch {
  pageNumber: number;
  snippet: string;
}

function buildSearchSnippet(text: string, query: string): string {
  const lowerText = text.toLowerCase();
  const idx = lowerText.indexOf(query.toLowerCase());
  if (idx === -1) return text.slice(0, 120);
  const start = Math.max(0, idx - 45);
  const end = Math.min(text.length, idx + query.length + 75);
  const prefix = start > 0 ? '...' : '';
  const suffix = end < text.length ? '...' : '';
  return `${prefix}${text.slice(start, end)}${suffix}`;
}

export function PdfReaderPanel({
  document: doc,
  currentPage,
  onChangePage,
}: PdfReaderPanelProps) {
  const [zoom, setZoom] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'canvas' | 'text'>('canvas');
  const [isRenderingPage, setIsRenderingPage] = useState(false);
  const [canvasUnavailable, setCanvasUnavailable] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  const searchMatches = useMemo<SearchMatch[]>(() => {
    if (!doc) return [];
    const q = searchQuery.trim();
    if (!q) return [];
    const lowerQ = q.toLowerCase();

    return doc.pages
      .filter((page) => page.text.toLowerCase().includes(lowerQ))
      .map((page) => ({
        pageNumber: page.pageNumber,
        snippet: buildSearchSnippet(page.text, q),
      }));
  }, [doc, searchQuery]);

  useEffect(() => {
    setZoom(1);
    setSearchQuery('');
    setCanvasUnavailable(false);
  }, [doc?.documentId]);

  useEffect(() => {
    if (!doc || viewMode !== 'canvas') return;

    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }

    if (!ctx) {
      setCanvasUnavailable(true);
      return;
    }

    let cancelled = false;
    let loadingTask: ReturnType<typeof getDocument> | null = null;

    async function renderPdfPage() {
      if (!doc || !canvas || !ctx) return;
      setIsRenderingPage(true);

      try {
        const buffer = await doc.file.arrayBuffer();
        loadingTask = getDocument({ data: new Uint8Array(buffer) });
        const pdf = await loadingTask.promise;
        if (cancelled) return;

        const safePage = Math.min(Math.max(1, currentPage), pdf.numPages);
        const page = await pdf.getPage(safePage);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: zoom * 1.15 });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({
          canvas,
          canvasContext: ctx,
          viewport,
        }).promise;

        if (!cancelled) {
          setCanvasUnavailable(false);
        }
      } catch {
        if (!cancelled) {
          setCanvasUnavailable(true);
        }
      } finally {
        if (!cancelled) {
          setIsRenderingPage(false);
        }
        if (loadingTask) {
          await loadingTask.destroy().catch(() => undefined);
        }
      }
    }

    void renderPdfPage();

    return () => {
      cancelled = true;
    };
  }, [doc, currentPage, zoom, viewMode]);

  if (!doc) {
    return (
      <GlassCard glowTone="violet" padding="lg" className="min-h-[22rem]">
        <EmptyState
          icon={FileText}
          badge="PDF Reader"
          title="No PDF selected"
          description="Upload a PDF above to read pages inside EduNova AI, zoom in/out, and search across page text."
        />
      </GlassCard>
    );
  }

  const activePageText =
    doc.pages.find((p) => p.pageNumber === currentPage)?.text ?? '';

  const showTextFallback = viewMode === 'text' || canvasUnavailable;

  return (
    <GlassCard
      glowTone="violet"
      padding="md"
      className="flex min-w-0 flex-col gap-4"
    >
      {/* Header & View Mode */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-bold text-white sm:text-base">
            {doc.fileName}
          </h2>
          <p className="text-xs text-slate-400">
            Page {currentPage} of {doc.pageCount}
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] p-1">
          <button
            type="button"
            onClick={() => setViewMode('canvas')}
            aria-pressed={viewMode === 'canvas'}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
              viewMode === 'canvas'
                ? 'bg-violet-500/25 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            PDF View
          </button>
          <button
            type="button"
            onClick={() => setViewMode('text')}
            aria-pressed={viewMode === 'text'}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer ${
              viewMode === 'text'
                ? 'bg-violet-500/25 text-white'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            Text View
          </button>
        </div>
      </div>

      {/* Page Navigation & Zoom Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Previous page"
            disabled={currentPage <= 1}
            onClick={() => onChangePage(Math.max(1, currentPage - 1))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-slate-200 hover:border-violet-400/40 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <span className="px-2 text-xs font-medium text-slate-200">
            Page {currentPage} / {doc.pageCount}
          </span>

          <button
            type="button"
            aria-label="Next page"
            disabled={currentPage >= doc.pageCount}
            onClick={() =>
              onChangePage(Math.min(doc.pageCount, currentPage + 1))
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-slate-200 hover:border-violet-400/40 disabled:opacity-40 cursor-pointer"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={zoom <= 0.6}
            onClick={() =>
              setZoom((prev) => Math.max(0.6, Number((prev - 0.2).toFixed(2))))
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-slate-200 hover:border-violet-400/40 disabled:opacity-40 cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span
            data-testid="pdf-zoom-level"
            className="min-w-[44px] text-center text-xs font-medium text-slate-200"
          >
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= 2}
            onClick={() =>
              setZoom((prev) => Math.min(2, Number((prev + 0.2).toFixed(2))))
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-slate-200 hover:border-violet-400/40 disabled:opacity-40 cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Search Inside PDF */}
      <div className="flex flex-col gap-2">
        <label htmlFor="pdf-text-search" className="sr-only">
          Search text inside PDF
        </label>
        <div className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
          <input
            id="pdf-text-search"
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search text inside PDF..."
            className="w-full rounded-xl border border-white/12 bg-[#070b20]/80 py-2 pr-3 pl-9 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:border-violet-400/60 focus:outline-none focus:ring-2 focus:ring-violet-400/30"
          />
        </div>

        {searchQuery.trim().length > 0 && (
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-violet-200">
                {searchMatches.length}{' '}
                {searchMatches.length === 1 ? 'page matched' : 'pages matched'}
              </span>
              {searchMatches.length > 0 && (
                <Badge variant="purple">Click a match to jump</Badge>
              )}
            </div>

            {searchMatches.length > 0 ? (
              <ul className="mt-2 flex max-h-36 flex-col gap-1.5 overflow-y-auto">
                {searchMatches.map((match) => (
                  <li key={match.pageNumber}>
                    <button
                      type="button"
                      onClick={() => onChangePage(match.pageNumber)}
                      className="w-full rounded-lg border border-white/10 bg-[#070b20]/70 px-3 py-2 text-left text-xs transition-colors hover:border-violet-400/40 hover:bg-violet-500/15 cursor-pointer"
                    >
                      <span className="font-semibold text-sky-300">
                        Page {match.pageNumber}:{' '}
                      </span>
                      <span className="text-slate-300">{match.snippet}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1.5 text-xs text-slate-400">
                No matching text found in this PDF.
              </p>
            )}
          </div>
        )}
      </div>

      {/* PDF Canvas or Text Reader Viewport */}
      <div className="relative min-h-[20rem] max-h-[30rem] overflow-auto rounded-2xl border border-white/10 bg-[#040714] p-4">
        {!showTextFallback ? (
          <div className="flex min-w-fit flex-col items-center justify-center">
            {isRenderingPage && (
              <div className="mb-3 inline-flex items-center gap-2 text-xs text-violet-200">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Rendering page {currentPage}...</span>
              </div>
            )}
            <canvas
              ref={canvasRef}
              aria-label={`PDF page ${currentPage}`}
              className="rounded-lg shadow-[0_12px_40px_-10px_rgba(0,0,0,0.9)]"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-violet-300">
                Extracted Page {currentPage} Text
              </span>
              <Badge variant="neutral">
                {activePageText.length} chars
              </Badge>
            </div>
            <p className="whitespace-pre-wrap text-xs sm:text-sm leading-relaxed text-slate-200">
              {activePageText || 'No selectable text detected on this page.'}
            </p>
          </div>
        )}
      </div>
    </GlassCard>
  );
}
