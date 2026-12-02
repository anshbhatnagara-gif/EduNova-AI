import type {
  AiLanguage,
  AiProviderName,
  ChatHistoryMessage,
  ProviderPreference,
} from './aiService';

export const MAX_PDF_SIZE_BYTES = 15 * 1024 * 1024;

export interface PdfPageContent {
  pageNumber: number;
  text: string;
}

export interface UploadedPdfDocument {
  documentId: string;
  accessToken: string;
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  totalCharacters: number;
  pages: PdfPageContent[];
  file: File;
}

export interface PdfAiMeta {
  providerUsed: AiProviderName;
  primaryProvider: AiProviderName;
  fallbackUsed: boolean;
  routingReason: string;
  model: string;
  matchedPages: number[];
}

export interface PdfChatApiResponse extends PdfAiMeta {
  reply: string;
}

export interface PdfSummaryApiResponse extends PdfAiMeta {
  summary: string;
}

export interface PdfNotesApiResponse extends PdfAiMeta {
  notes: string;
}

export interface PdfQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  sourcePage?: number;
}

export interface PdfQuizApiResponse extends PdfAiMeta {
  questions: PdfQuizQuestion[];
}

export function validatePdfFile(file: File): string | null {
  const lowerName = file.name.toLowerCase();
  const isPdfType =
    file.type === 'application/pdf' ||
    file.type === 'application/x-pdf' ||
    lowerName.endsWith('.pdf');

  if (!isPdfType) {
    return 'Only PDF (.pdf) files are supported.';
  }

  if (file.size === 0) {
    return 'The selected PDF file is empty.';
  }

  if (file.size > MAX_PDF_SIZE_BYTES) {
    return 'PDF file size exceeds the 15 MB limit.';
  }

  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function uploadPdfWithProgress(
  file: File,
  onProgress: (percent: number) => void,
  authAccessToken?: string,
): Promise<UploadedPdfDocument> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append('file', file);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/pdf/upload');

    if (authAccessToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${authAccessToken}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(95, Math.round((event.loaded / event.total) * 95));
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(xhr.responseText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed) {
        onProgress(100);
        resolve({
          documentId: String(parsed.documentId),
          accessToken: String(parsed.accessToken),
          fileName: String(parsed.fileName),
          fileSizeBytes: Number(parsed.fileSizeBytes),
          pageCount: Number(parsed.pageCount),
          totalCharacters: Number(parsed.totalCharacters ?? 0),
          pages: Array.isArray(parsed.pages)
            ? (parsed.pages as PdfPageContent[])
            : [],
          file,
        });
        return;
      }

      const errorMsg =
        typeof parsed?.error === 'string'
          ? parsed.error
          : `PDF upload failed with status ${xhr.status}.`;
      reject(new Error(errorMsg));
    };

    xhr.onerror = () => {
      reject(
        new Error(
          'Unable to reach the PDF backend server. Make sure the backend server is running on port 3001.',
        ),
      );
    };

    onProgress(10);
    xhr.send(formData);
  });
}

async function postPdfAction<T>(
  endpoint: string,
  doc: Pick<UploadedPdfDocument, 'documentId' | 'accessToken'>,
  body: Record<string, unknown>,
  authAccessToken?: string,
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-pdf-access-token': doc.accessToken,
  };

  if (authAccessToken) {
    headers.Authorization = `Bearer ${authAccessToken}`;
  }

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        documentId: doc.documentId,
        ...body,
      }),
    });
  } catch {
    throw new Error(
      'Unable to reach the AI backend server. Make sure the backend is running.',
    );
  }

  const data = (await response.json().catch(() => null)) as
    | (T & { error?: string })
    | null;

  if (!response.ok || !data) {
    throw new Error(
      data?.error || `Request failed with status ${response.status}.`,
    );
  }

  return data;
}

export function deleteUploadedPdf(
  doc: Pick<UploadedPdfDocument, 'documentId' | 'accessToken'>,
  authAccessToken?: string,
) {
  const headers: Record<string, string> = {
    'x-pdf-access-token': doc.accessToken,
  };
  if (authAccessToken) {
    headers.Authorization = `Bearer ${authAccessToken}`;
  }
  return fetch(`/api/pdf/${encodeURIComponent(doc.documentId)}`, {
    method: 'DELETE',
    headers,
  }).catch(() => undefined);
}

export function askPdfQuestion(params: {
  doc: UploadedPdfDocument;
  question: string;
  history: ChatHistoryMessage[];
  provider: ProviderPreference;
  language: AiLanguage;
  currentPage?: number;
  authAccessToken?: string;
}): Promise<PdfChatApiResponse> {
  return postPdfAction<PdfChatApiResponse>(
    '/api/pdf/chat',
    params.doc,
    {
      question: params.question,
      history: params.history,
      provider: params.provider,
      language: params.language,
      currentPage: params.currentPage,
    },
    params.authAccessToken,
  );
}

export function generatePdfSummary(params: {
  doc: UploadedPdfDocument;
  provider: ProviderPreference;
  language: AiLanguage;
  authAccessToken?: string;
}): Promise<PdfSummaryApiResponse> {
  return postPdfAction<PdfSummaryApiResponse>(
    '/api/pdf/summary',
    params.doc,
    {
      provider: params.provider,
      language: params.language,
    },
    params.authAccessToken,
  );
}

export function generatePdfNotes(params: {
  doc: UploadedPdfDocument;
  focusTopic?: string;
  provider: ProviderPreference;
  language: AiLanguage;
  authAccessToken?: string;
}): Promise<PdfNotesApiResponse> {
  return postPdfAction<PdfNotesApiResponse>(
    '/api/pdf/notes',
    params.doc,
    {
      focusTopic: params.focusTopic,
      provider: params.provider,
      language: params.language,
    },
    params.authAccessToken,
  );
}

export function generatePdfQuiz(params: {
  doc: UploadedPdfDocument;
  focusTopic?: string;
  questionCount: number;
  provider: ProviderPreference;
  language: AiLanguage;
  authAccessToken?: string;
}): Promise<PdfQuizApiResponse> {
  return postPdfAction<PdfQuizApiResponse>(
    '/api/pdf/quiz',
    params.doc,
    {
      focusTopic: params.focusTopic,
      questionCount: params.questionCount,
      provider: params.provider,
      language: params.language,
    },
    params.authAccessToken,
  );
}
