import crypto from 'node:crypto';
import type { PdfChunk, PdfPageContent, StoredPdfDocument } from '../types/pdf';

const DEFAULT_MAX_DOCUMENTS = 25;
const DEFAULT_TTL_MS = 2 * 60 * 60 * 1000;

export interface PdfDocumentInput {
  fileName: string;
  fileSizeBytes: number;
  pageCount: number;
  pages: PdfPageContent[];
  chunks: PdfChunk[];
  totalCharacters: number;
}

export interface PdfStore {
  save: (input: PdfDocumentInput) => StoredPdfDocument;
  getAuthorized: (
    documentId: string,
    accessToken: string,
  ) => { doc: StoredPdfDocument | null; authorized: boolean };
  remove: (documentId: string, accessToken: string) => boolean;
  count: () => number;
}

function tokensMatch(expected: string, provided: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function createPdfStore(
  maxDocuments = DEFAULT_MAX_DOCUMENTS,
  ttlMs = DEFAULT_TTL_MS,
): PdfStore {
  const documents = new Map<string, StoredPdfDocument>();

  function pruneExpired() {
    const now = Date.now();
    for (const [id, doc] of documents.entries()) {
      if (now - doc.uploadedAt > ttlMs) {
        documents.delete(id);
      }
    }
  }

  return {
    save(input: PdfDocumentInput): StoredPdfDocument {
      pruneExpired();

      while (documents.size >= maxDocuments) {
        const oldestKey = documents.keys().next().value;
        if (!oldestKey) break;
        documents.delete(oldestKey);
      }

      const doc: StoredPdfDocument = {
        id: crypto.randomUUID(),
        accessToken: crypto.randomBytes(24).toString('hex'),
        fileName: input.fileName,
        fileSizeBytes: input.fileSizeBytes,
        pageCount: input.pageCount,
        pages: input.pages,
        chunks: input.chunks,
        totalCharacters: input.totalCharacters,
        uploadedAt: Date.now(),
      };

      documents.set(doc.id, doc);
      return doc;
    },

    getAuthorized(documentId: string, accessToken: string) {
      pruneExpired();
      const doc = documents.get(documentId) ?? null;
      if (!doc) {
        return { doc: null, authorized: false };
      }
      if (!accessToken || !tokensMatch(doc.accessToken, accessToken)) {
        return { doc: null, authorized: false };
      }
      return { doc, authorized: true };
    },

    remove(documentId: string, accessToken: string): boolean {
      const { doc, authorized } = this.getAuthorized(documentId, accessToken);
      if (!doc || !authorized) return false;
      return documents.delete(documentId);
    },

    count(): number {
      pruneExpired();
      return documents.size;
    },
  };
}
