import type { AiLanguage, AiProviderName, ProviderPreference } from './ai';

export interface PdfPageContent {
  pageNumber: number;
  text: string;
}

export interface PdfChunk {
  id: string;
  pageNumber: number;
  chunkIndex: number;
  text: string;
}

export interface StoredPdfDocument {
  id: string;
  accessToken: string;
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  pages: PdfPageContent[];
  chunks: PdfChunk[];
  totalCharacters: number;
  uploadedAt: number;
}

export interface PdfUploadResponse {
  documentId: string;
  accessToken: string;
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  totalCharacters: number;
  pages: PdfPageContent[];
}

export interface PdfAiBaseMeta {
  providerUsed: AiProviderName;
  primaryProvider: AiProviderName;
  fallbackUsed: boolean;
  routingReason: string;
  model: string;
  matchedPages: number[];
  citedPages?: number[];
  retrievedChunkIds?: string[];
  retrievalMethod?:
    | 'bm25'
    | 'local-fallback'
    | 'balanced-excerpts'
    | 'insufficient-context';
  hybridUsed?: boolean;
  enginesInvolved?: AiProviderName[];
}

export interface PdfChatRequest {
  documentId: string;
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  provider: ProviderPreference;
  language: AiLanguage;
  currentPage?: number;
}

export interface PdfChatResponse extends PdfAiBaseMeta {
  reply: string;
}

export interface PdfSummaryResponse extends PdfAiBaseMeta {
  summary: string;
}

export interface PdfNotesResponse extends PdfAiBaseMeta {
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

export interface PdfQuizResponse extends PdfAiBaseMeta {
  questions: PdfQuizQuestion[];
}
