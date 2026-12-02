import { Router, type Request, type Response } from 'express';
import {
  createRequireAuthMiddleware,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/authMiddleware';
import { handlePdfUploadMiddleware } from '../middleware/pdfUpload';
import { createAiRateLimiter } from '../middleware/rateLimiter';
import type { DualAiEngine } from '../services/dualAiEngine';
import {
  createNeuroCoreClient,
  handleNeuroCoreRouteError,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import { createPdfAiService } from '../services/pdfAiService';
import { chunkPdfPages, preselectLargePdfCandidates } from '../services/pdfChunker';
import {
  extractPdfPages,
  hasValidPdfSignature,
  type ExtractedPdfResult,
} from '../services/pdfExtractor';
import type { PdfStore } from '../services/pdfStore';
import type { AiLanguage, ChatHistoryMessage, ProviderPreference } from '../types/ai';
import type { PdfUploadResponse, StoredPdfDocument } from '../types/pdf';

const VALID_PROVIDERS = new Set<ProviderPreference>(['auto', 'groq', 'gemini']);
const VALID_LANGUAGES = new Set<AiLanguage>(['auto', 'en', 'hi']);

export interface PdfRoutesOptions {
  engine: DualAiEngine;
  store: PdfStore;
  neurocoreClient?: NeuroCoreClient;
  verifyAuthToken?: TokenVerifier;
  rateLimitPerMinute?: number;
  extractPdf?: (buffer: Buffer) => Promise<ExtractedPdfResult>;
}

function getAuthorizedDoc(
  req: Request,
  res: Response,
  store: PdfStore,
  documentId: unknown,
): StoredPdfDocument | null {
  if (typeof documentId !== 'string' || !documentId.trim()) {
    res.status(400).json({ error: 'A valid documentId is required.' });
    return null;
  }

  const token = req.header('x-pdf-access-token') ?? '';
  if (!token) {
    res.status(401).json({
      error: 'Missing PDF access token. Please re-upload your document.',
    });
    return null;
  }

  const { doc, authorized } = store.getAuthorized(documentId.trim(), token);
  if (!doc || !authorized) {
    res.status(403).json({
      error: 'Document not found or access denied.',
    });
    return null;
  }

  return doc;
}

function sanitizeProvider(raw: unknown): ProviderPreference | null {
  if (raw === undefined) return 'auto';
  return VALID_PROVIDERS.has(raw as ProviderPreference)
    ? (raw as ProviderPreference)
    : null;
}

function sanitizeLanguage(raw: unknown): AiLanguage | null {
  if (raw === undefined) return 'auto';
  return VALID_LANGUAGES.has(raw as AiLanguage) ? (raw as AiLanguage) : null;
}

function sanitizeHistory(raw: unknown): ChatHistoryMessage[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const cleaned: ChatHistoryMessage[] = [];
  for (const item of raw.slice(-10)) {
    if (
      !item ||
      typeof item !== 'object' ||
      ((item as ChatHistoryMessage).role !== 'user' &&
        (item as ChatHistoryMessage).role !== 'assistant') ||
      typeof (item as ChatHistoryMessage).content !== 'string'
    ) {
      return null;
    }
    const content = (item as ChatHistoryMessage).content.trim();
    if (content) {
      cleaned.push({
        role: (item as ChatHistoryMessage).role,
        content: content.slice(0, 4000),
      });
    }
  }
  return cleaned;
}

export function createPdfRoutes(options: PdfRoutesOptions) {
  const router = Router();
  const limiter = createAiRateLimiter(options.rateLimitPerMinute ?? 30);
  const extract = options.extractPdf ?? extractPdfPages;
  const neurocore = options.neurocoreClient ?? createNeuroCoreClient();
  const pdfAi = createPdfAiService(options.engine, neurocore);
  const requireAuth = createRequireAuthMiddleware(options.verifyAuthToken);

  router.post(
    '/upload',
    limiter,
    handlePdfUploadMiddleware,
    async (req, res) => {
      const file = req.file;
      if (!file || !file.buffer || file.buffer.length === 0) {
        res.status(400).json({ error: 'Please select a non-empty PDF file.' });
        return;
      }

      if (!hasValidPdfSignature(file.buffer)) {
        res.status(400).json({
          error: 'Invalid file format. The uploaded file is not a valid PDF.',
        });
        return;
      }

      try {
        const extracted = await extract(file.buffer);
        const chunks = chunkPdfPages(extracted.pages);
        const stored = options.store.save({
          fileName: file.originalname || 'document.pdf',
          fileSizeBytes: file.size,
          pageCount: extracted.pageCount,
          pages: extracted.pages,
          chunks,
          totalCharacters: extracted.totalCharacters,
        });

        const response: PdfUploadResponse = {
          documentId: stored.id,
          accessToken: stored.accessToken,
          fileName: stored.fileName,
          fileSizeBytes: stored.fileSizeBytes,
          pageCount: stored.pageCount,
          totalCharacters: stored.totalCharacters,
          pages: stored.pages,
        };

        res.status(201).json(response);
      } catch (error) {
        const message =
          error instanceof Error && error.message
            ? error.message
            : 'Unable to extract text from this PDF file.';
        res.status(400).json({ error: message });
      }
    },
  );

  router.delete('/:documentId', (req, res) => {
    const token = req.header('x-pdf-access-token') ?? '';
    if (!token) {
      res.status(401).json({ error: 'Missing PDF access token.' });
      return;
    }

    const removed = options.store.remove(req.params.documentId, token);
    if (!removed) {
      res.status(403).json({ error: 'Document not found or access denied.' });
      return;
    }

    res.json({ deleted: true });
  });

  router.post('/chat', limiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const doc = getAuthorizedDoc(req, res, options.store, body.documentId);
    if (!doc) return;

    const question =
      typeof body.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > 2000) {
      res.status(400).json({
        error: 'Please enter a PDF question between 1 and 2000 characters.',
      });
      return;
    }

    const provider = sanitizeProvider(body.provider);
    const language = sanitizeLanguage(body.language);
    const history = sanitizeHistory(body.history);

    if (!provider || !language || !history) {
      res.status(400).json({ error: 'Invalid chat options or history.' });
      return;
    }

    const currentPage =
      typeof body.currentPage === 'number' &&
      Number.isInteger(body.currentPage) &&
      body.currentPage >= 1 &&
      body.currentPage <= doc.pageCount
        ? body.currentPage
        : undefined;

    try {
      const result = await pdfAi.answerQuestion(doc, {
        documentId: doc.id,
        question,
        history,
        provider,
        language,
        currentPage,
      });
      res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'PDF chat failed.';
      res.status(502).json({ error: message });
    }
  });

  router.post('/summary', limiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const doc = getAuthorizedDoc(req, res, options.store, body.documentId);
    if (!doc) return;

    const provider = sanitizeProvider(body.provider);
    const language = sanitizeLanguage(body.language);
    if (!provider || !language) {
      res.status(400).json({ error: 'Invalid provider or language option.' });
      return;
    }

    try {
      const result = await pdfAi.generateSummary(doc, { provider, language });
      res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'PDF summary failed.';
      res.status(502).json({ error: message });
    }
  });

  router.post('/notes', limiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const doc = getAuthorizedDoc(req, res, options.store, body.documentId);
    if (!doc) return;

    const provider = sanitizeProvider(body.provider);
    const language = sanitizeLanguage(body.language);
    if (!provider || !language) {
      res.status(400).json({ error: 'Invalid provider or language option.' });
      return;
    }

    const focusTopic =
      typeof body.focusTopic === 'string'
        ? body.focusTopic.trim().slice(0, 200)
        : undefined;

    try {
      const result = await pdfAi.generateNotes(doc, {
        focusTopic,
        language,
        provider,
      });
      res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'PDF notes generation failed.';
      res.status(502).json({ error: message });
    }
  });

  router.post('/quiz', limiter, async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid request body.' });
      return;
    }

    const doc = getAuthorizedDoc(req, res, options.store, body.documentId);
    if (!doc) return;

    const provider = sanitizeProvider(body.provider);
    const language = sanitizeLanguage(body.language);
    if (!provider || !language) {
      res.status(400).json({ error: 'Invalid provider or language option.' });
      return;
    }

    const rawCount = Number(body.questionCount ?? 5);
    const questionCount =
      Number.isInteger(rawCount) && rawCount >= 3 && rawCount <= 10
        ? rawCount
        : 5;

    const focusTopic =
      typeof body.focusTopic === 'string'
        ? body.focusTopic.trim().slice(0, 200)
        : undefined;

    try {
      const result = await pdfAi.generateQuiz(doc, {
        focusTopic,
        questionCount,
        language,
        provider,
      });
      res.json(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'PDF quiz generation failed.';
      res.status(502).json({ error: message });
    }
  });

  router.post(
    '/rank',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Invalid request body.' });
        return;
      }

      const doc = getAuthorizedDoc(req, res, options.store, body.documentId);
      if (!doc) return;

      const query = typeof body.query === 'string' ? body.query.trim() : '';
      if (!query || query.length > 500) {
        res.status(400).json({
          error: 'query must be between 1 and 500 characters.',
        });
        return;
      }

      const topK = body.topK === undefined ? 5 : Number(body.topK);
      if (!Number.isInteger(topK) || topK < 1 || topK > 50) {
        res.status(400).json({
          error: 'topK must be an integer between 1 and 50.',
        });
        return;
      }

      const minScore = body.minScore === undefined ? 0 : Number(body.minScore);
      if (!Number.isFinite(minScore) || minScore < 0) {
        res.status(400).json({
          error: 'minScore must be a non-negative number.',
        });
        return;
      }

      const nonEmptyChunks = doc.chunks.filter((chunk) => chunk.text.trim().length > 0);
      const passages = preselectLargePdfCandidates(nonEmptyChunks, query, {
        maxCandidates: 500,
      }).map((chunk) => ({
        id: chunk.id,
        text: chunk.text.slice(0, 8000),
        pageNumber: chunk.pageNumber,
        metadata: { chunkIndex: chunk.chunkIndex },
      }));

      if (passages.length === 0) {
        res.status(400).json({
          error: 'This PDF does not contain extractable passages to rank.',
        });
        return;
      }

      try {
        const result = await neurocore.rankRetrieval(
          {
            query,
            passages,
            topK,
            minScore,
          },
          { requestId: req.header('x-request-id') },
        );
        res.setHeader('X-Request-Id', result.requestId);
        res.json({
          documentId: doc.id,
          ...result,
        });
      } catch (err) {
        handleNeuroCoreRouteError(res, err, 'PDF passage ranking failed.');
      }
    },
  );

  return router;
}
