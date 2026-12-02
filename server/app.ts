import cors from 'cors';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { getServerConfig } from './config/env';
import type { TokenVerifier } from './middleware/authMiddleware';
import { createAiRoutes } from './routes/aiRoutes';
import { createCodingRoutes } from './routes/codingRoutes';
import { createFlashcardsRoutes } from './routes/flashcardsRoutes';
import { createHealthRoutes } from './routes/healthRoutes';
import { createMathRoutes } from './routes/mathRoutes';
import { createNotesRoutes } from './routes/notesRoutes';
import { createPdfRoutes } from './routes/pdfRoutes';
import { createQuizRoutes } from './routes/quizRoutes';
import { createStudyRoutes } from './routes/studyRoutes';
import {
  createDualAiEngine,
  type DualAiEngine,
} from './services/dualAiEngine';
import {
  createFlashcardsStore,
  type FlashcardsStore,
} from './services/flashcardsStore';
import {
  createNeuroCoreClient,
  type NeuroCoreClient,
} from './services/neurocoreClient';
import {
  createSavedNotesStore,
  type SavedNotesStore,
} from './services/notesStore';
import type { ExtractedPdfResult } from './services/pdfExtractor';
import { createPdfStore, type PdfStore } from './services/pdfStore';
import {
  createQuizHistoryStore,
  type QuizHistoryStore,
} from './services/quizHistoryStore';
import {
  createQuizSessionStore,
  type QuizSessionStore,
} from './services/quizSessionStore';

export interface ServerAppOptions {
  engine?: DualAiEngine;
  neurocoreClient?: NeuroCoreClient;
  pdfStore?: PdfStore;
  notesStore?: SavedNotesStore;
  quizSessionStore?: QuizSessionStore;
  quizHistoryStore?: QuizHistoryStore;
  flashcardsStore?: FlashcardsStore;
  extractPdf?: (buffer: Buffer) => Promise<ExtractedPdfResult>;
  verifyAuthToken?: TokenVerifier;
  rateLimitPerMinute?: number;
  allowedOrigin?: string;
}

export function createServerApp(options: ServerAppOptions = {}) {
  const config = getServerConfig();
  const neurocoreClient = options.neurocoreClient ?? createNeuroCoreClient();
  const engine =
    options.engine ?? createDualAiEngine({ neurocoreClient });
  const pdfStore = options.pdfStore ?? createPdfStore();
  const notesStore = options.notesStore ?? createSavedNotesStore();
  const quizSessionStore = options.quizSessionStore ?? createQuizSessionStore();
  const quizHistoryStore = options.quizHistoryStore ?? createQuizHistoryStore();
  const flashcardsStore = options.flashcardsStore ?? createFlashcardsStore();
  const allowedOrigin = options.allowedOrigin ?? config.allowedOrigin;

  const app = express();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use(
    cors({
      origin: allowedOrigin,
      methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'x-pdf-access-token',
        'X-Request-Id',
      ],
    }),
  );

  app.use(express.json({ limit: '250kb' }));

  app.use(
    '/api/health',
    createHealthRoutes({
      engine,
      neurocoreClient,
    }),
  );

  app.use(
    '/api/ai',
    createAiRoutes(engine, options.rateLimitPerMinute ?? 30),
  );

  app.use(
    '/api/pdf',
    createPdfRoutes({
      engine,
      store: pdfStore,
      neurocoreClient,
      verifyAuthToken: options.verifyAuthToken,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 30,
      extractPdf: options.extractPdf,
    }),
  );

  app.use(
    '/api/notes',
    createNotesRoutes({
      engine,
      store: notesStore,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 30,
      verifyAuthToken: options.verifyAuthToken,
    }),
  );

  app.use(
    '/api/quiz',
    createQuizRoutes({
      engine,
      sessionStore: quizSessionStore,
      historyStore: quizHistoryStore,
      neurocoreClient,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 30,
      verifyAuthToken: options.verifyAuthToken,
    }),
  );

  app.use(
    '/api/math',
    createMathRoutes({
      engine,
      neurocoreClient,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 30,
      verifyAuthToken: options.verifyAuthToken,
    }),
  );

  app.use(
    '/api/study',
    createStudyRoutes({
      engine,
      historyStore: quizHistoryStore,
      neurocoreClient,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 30,
      verifyAuthToken: options.verifyAuthToken,
    }),
  );

  app.use(
    '/api/flashcards',
    createFlashcardsRoutes({
      engine,
      neurocoreClient,
      flashcardsStore,
      pdfStore,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 30,
      verifyAuthToken: options.verifyAuthToken,
    }),
  );

  app.use(
    '/api/coding',
    createCodingRoutes({
      engine,
      neurocoreClient,
      rateLimitPerMinute: options.rateLimitPerMinute ?? 30,
      verifyAuthToken: options.verifyAuthToken,
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  app.use(
    (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
      if (
        err &&
        typeof err === 'object' &&
        'type' in err &&
        err.type === 'entity.parse.failed'
      ) {
        res.status(400).json({ error: 'Invalid JSON payload.' });
        return;
      }

      if (
        err &&
        typeof err === 'object' &&
        'type' in err &&
        err.type === 'entity.too.large'
      ) {
        res.status(413).json({ error: 'Request payload exceeds allowed size limit.' });
        return;
      }

      res.status(500).json({ error: 'Internal server error.' });
    },
  );

  return app;
}
