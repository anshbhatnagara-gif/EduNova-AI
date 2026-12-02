import { useState } from 'react';
import { FileText } from 'lucide-react';
import { PdfReaderPanel } from '../../components/pdf/PdfReaderPanel';
import { PdfStudyWorkspace } from '../../components/pdf/PdfStudyWorkspace';
import { PdfUploadCard } from '../../components/pdf/PdfUploadCard';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAuth } from '../../context/AuthContext';
import {
  deleteUploadedPdf,
  uploadPdfWithProgress,
  type UploadedPdfDocument,
} from '../../services/pdfService';

export function PdfAssistantPage() {
  const [documents, setDocuments] = useState<UploadedPdfDocument[]>([]);
  const [activeDocumentId, setActiveDocumentId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const { session } = useAuth();

  const activeDocument =
    documents.find((doc) => doc.documentId === activeDocumentId) ?? null;

  const handleUploadFile = async (file: File) => {
    setUploadError(null);
    setIsUploading(true);
    setUploadProgress(5);

    try {
      const uploaded = await uploadPdfWithProgress(
        file,
        setUploadProgress,
        session?.access_token,
      );
      setDocuments((prev) => [uploaded, ...prev]);
      setActiveDocumentId(uploaded.documentId);
      setCurrentPage(1);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Failed to upload PDF.',
      );
    } finally {
      setIsUploading(false);
    }
  };

  const handleSelectDocument = (documentId: string) => {
    setActiveDocumentId(documentId);
    setCurrentPage(1);
  };

  const handleRemoveDocument = (documentId: string) => {
    const target = documents.find((doc) => doc.documentId === documentId);
    if (target) {
      void deleteUploadedPdf(target, session?.access_token);
    }

    setDocuments((prev) => {
      const remaining = prev.filter((doc) => doc.documentId !== documentId);
      if (activeDocumentId === documentId) {
        setActiveDocumentId(remaining[0]?.documentId ?? null);
        setCurrentPage(1);
      }
      return remaining;
    });
  };

  return (
    <>
      <PageHeader
        eyebrow="Main Menu • Document Intelligence"
        icon={FileText}
        title="PDF Assistant"
        description="Upload textbooks, lecture slides, or research papers to read inline and generate document-grounded answers, summaries, study notes, and quizzes."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-6 flex min-w-0 flex-col gap-6">
          <PdfUploadCard
            documents={documents}
            activeDocumentId={activeDocumentId}
            isUploading={isUploading}
            uploadProgress={uploadProgress}
            uploadError={uploadError}
            onSelectFile={(file) => void handleUploadFile(file)}
            onSelectDocument={handleSelectDocument}
            onRemoveDocument={handleRemoveDocument}
          />

          <PdfReaderPanel
            document={activeDocument}
            currentPage={currentPage}
            onChangePage={setCurrentPage}
          />
        </div>

        <div className="lg:col-span-6 min-w-0">
          <PdfStudyWorkspace
            document={activeDocument}
            currentPage={currentPage}
            onJumpToPage={setCurrentPage}
          />
        </div>
      </div>
    </>
  );
}
