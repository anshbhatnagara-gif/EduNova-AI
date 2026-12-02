import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  FileText,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  formatFileSize,
  validatePdfFile,
  type UploadedPdfDocument,
} from '../../services/pdfService';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { GlassCard } from '../ui/GlassCard';

interface PdfUploadCardProps {
  documents: UploadedPdfDocument[];
  activeDocumentId: string | null;
  isUploading: boolean;
  uploadProgress: number;
  uploadError: string | null;
  onSelectFile: (file: File) => void;
  onSelectDocument: (documentId: string) => void;
  onRemoveDocument: (documentId: string) => void;
}

export function PdfUploadCard({
  documents,
  activeDocumentId,
  isUploading,
  uploadProgress,
  uploadError,
  onSelectFile,
  onSelectDocument,
  onRemoveDocument,
}: PdfUploadCardProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [localValidationError, setLocalValidationError] = useState<string | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleCandidateFile = (file: File | undefined) => {
    if (!file) return;
    const validationErr = validatePdfFile(file);
    if (validationErr) {
      setLocalValidationError(validationErr);
      return;
    }
    setLocalValidationError(null);
    onSelectFile(file);
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    handleCandidateFile(event.target.files?.[0]);
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    handleCandidateFile(event.dataTransfer.files?.[0]);
  };

  const combinedError = localValidationError ?? uploadError;

  return (
    <GlassCard glowTone="cyan" padding="md" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold text-white">Upload & Library</h2>
        <Badge variant="neutral">
          {documents.length} {documents.length === 1 ? 'PDF' : 'PDFs'}
        </Badge>
      </div>

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        data-testid="pdf-dropzone"
        className={`flex flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-6 text-center transition-all ${
          isDragging
            ? 'border-violet-400 bg-violet-500/15 shadow-[0_0_24px_-8px_rgba(139,92,246,0.7)]'
            : 'border-sky-400/35 bg-sky-500/5 hover:border-violet-400/45'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          onChange={handleFileInputChange}
          aria-label="Upload PDF file"
          className="sr-only"
          disabled={isUploading}
        />

        <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/15 text-sky-200">
          {isUploading ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Upload className="h-5 w-5" />
          )}
        </span>

        <p className="mt-3 text-sm font-semibold text-white">
          {isUploading
            ? `Uploading & extracting PDF (${uploadProgress}%)...`
            : 'Drag & drop your study PDF here'}
        </p>
        <p className="mt-1 text-xs text-slate-400">
          Supports `.pdf` files up to 15 MB
        </p>

        {isUploading ? (
          <div className="mt-4 w-full max-w-xs">
            <div
              role="progressbar"
              aria-valuenow={uploadProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="PDF upload progress"
              className="h-2 w-full overflow-hidden rounded-full bg-white/10"
            >
              <div
                style={{ width: `${uploadProgress}%` }}
                className="h-full rounded-full bg-gradient-to-r from-violet-500 to-sky-400 transition-all duration-200"
              />
            </div>
          </div>
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            className="mt-4"
          >
            Choose PDF File
          </Button>
        )}
      </div>

      {combinedError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-rose-400/40 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-100"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
          <span>{combinedError}</span>
        </div>
      )}

      {documents.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Uploaded PDFs">
          {documents.map((doc) => {
            const isActive = doc.documentId === activeDocumentId;
            return (
              <li
                key={doc.documentId}
                className={`flex items-center justify-between gap-2 rounded-xl border p-3 transition-all ${
                  isActive
                    ? 'border-violet-400/45 bg-violet-500/15'
                    : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectDocument(doc.documentId)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                >
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-400/25 bg-sky-500/15 text-sky-200">
                    <FileText className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-white">
                      {doc.fileName}
                    </p>
                    <p className="text-xs text-slate-400">
                      {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'} •{' '}
                      {formatFileSize(doc.fileSizeBytes)}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onRemoveDocument(doc.documentId)}
                  aria-label={`Remove ${doc.fileName}`}
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-200 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </GlassCard>
  );
}
