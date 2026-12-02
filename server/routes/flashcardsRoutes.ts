import { Router } from 'express';
import {
  createRequireAuthMiddleware,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/authMiddleware';
import { createAiRateLimiter } from '../middleware/rateLimiter';
import {
  createDualAiEngine,
  type DualAiEngine,
} from '../services/dualAiEngine';
import {
  buildFlashcardRecommendations,
  classifyFlashcards,
  createFlashcardsAiService,
} from '../services/flashcardsAiService';
import {
  createFlashcardsStore,
  type FlashcardsStore,
} from '../services/flashcardsStore';
import {
  createNeuroCoreClient,
  handleNeuroCoreRouteError,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import type { PdfStore } from '../services/pdfStore';
import type { ProviderPreference } from '../types/ai';
import type {
  FlashcardLanguage,
  FlashcardReviewResponse,
  FlashcardStoredReviewEntry,
} from '../types/flashcards';
import type {
  CardDifficulty,
  FlashcardReviewHistoryEntry,
} from '../types/neurocore';
import type { StoredPdfDocument } from '../types/pdf';

const VALID_DIFFICULTIES = new Set<CardDifficulty>(['easy', 'medium', 'hard']);
const VALID_LANGUAGES = new Set<FlashcardLanguage>(['en', 'hi']);
const VALID_PROVIDERS = new Set<ProviderPreference>(['auto', 'groq', 'gemini']);

const MAX_TOPIC_LENGTH = 200;
const MAX_SOURCE_LENGTH = 12_000;

export interface FlashcardsRoutesOptions {
  engine?: DualAiEngine;
  neurocoreClient?: NeuroCoreClient;
  flashcardsStore?: FlashcardsStore;
  pdfStore?: PdfStore;
  rateLimitPerMinute?: number;
  verifyAuthToken?: TokenVerifier;
}

function sanitizeHistoryEntries(
  raw: unknown,
): FlashcardReviewHistoryEntry[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 500) {
    return null;
  }

  const parsed: FlashcardReviewHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }
    const obj = item as Record<string, unknown>;
    const quality = Number(obj.quality);
    const intervalDays = Number(obj.intervalDays);
    const reviewedAt =
      typeof obj.reviewedAt === 'string' ? obj.reviewedAt.trim() : '';

    if (
      !Number.isInteger(quality) ||
      quality < 0 ||
      quality > 5 ||
      !Number.isInteger(intervalDays) ||
      intervalDays < 1 ||
      intervalDays > 3650 ||
      !reviewedAt ||
      Number.isNaN(Date.parse(reviewedAt))
    ) {
      return null;
    }

    parsed.push({
      quality,
      intervalDays,
      reviewedAt,
    });
  }

  return parsed;
}

function parseOptionalAsOf(raw: unknown): string | undefined | null {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !raw.trim() || Number.isNaN(Date.parse(raw.trim()))) {
    return null;
  }
  return new Date(raw.trim()).toISOString();
}

export function createFlashcardsRoutes(options: FlashcardsRoutesOptions = {}) {
  const router = Router();
  const limiter = createAiRateLimiter(options.rateLimitPerMinute ?? 30);
  const requireAuth = createRequireAuthMiddleware(options.verifyAuthToken);
  const neurocore = options.neurocoreClient ?? createNeuroCoreClient();
  const engine =
    options.engine ?? createDualAiEngine({ neurocoreClient: neurocore });
  const store = options.flashcardsStore ?? createFlashcardsStore();
  const flashcardsAi = createFlashcardsAiService(engine, neurocore);

  // Per-card review queue preventing race conditions / duplicate concurrent schedule updates
  const reviewLocks = new Map<string, Promise<unknown>>();
  function runWithCardLock<T>(
    userId: string,
    cardId: string,
    task: () => Promise<T>,
  ): Promise<T> {
    const key = `${userId}:${cardId}`;
    const prev = reviewLocks.get(key) ?? Promise.resolve();
    const next = prev.then(task, task);
    const cleanup = next.then(
      () => {
        if (reviewLocks.get(key) === cleanup) {
          reviewLocks.delete(key);
        }
      },
      () => {
        if (reviewLocks.get(key) === cleanup) {
          reviewLocks.delete(key);
        }
      },
    );
    reviewLocks.set(key, cleanup);
    return next;
  }

  // Stateless Phase 4B / 5A NeuroCore schedule proxy (preserved backward-compatible contract)
  router.post(
    '/schedule',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (
        typeof body.userId === 'string' &&
        body.userId.trim() &&
        body.userId.trim() !== req.authUser!.id
      ) {
        res.status(403).json({
          error: 'Access denied: cannot modify another user card schedule.',
        });
        return;
      }

      const cardId = typeof body.cardId === 'string' ? body.cardId.trim() : '';
      if (!cardId || cardId.length > 100) {
        res.status(400).json({
          error: 'cardId must be between 1 and 100 characters.',
        });
        return;
      }

      const quality = Number(body.quality);
      if (!Number.isInteger(quality) || quality < 0 || quality > 5) {
        res.status(400).json({
          error: 'quality must be an integer between 0 and 5.',
        });
        return;
      }

      const repetitions =
        body.repetitions === undefined ? 0 : Number(body.repetitions);
      const intervalDays =
        body.intervalDays === undefined ? 0 : Number(body.intervalDays);
      const easeFactor =
        body.easeFactor === undefined ? 2.5 : Number(body.easeFactor);

      if (
        !Number.isInteger(repetitions) ||
        repetitions < 0 ||
        repetitions > 1000 ||
        !Number.isInteger(intervalDays) ||
        intervalDays < 0 ||
        intervalDays > 3650 ||
        !Number.isFinite(easeFactor) ||
        easeFactor < 1.3 ||
        easeFactor > 4.0
      ) {
        res.status(400).json({
          error: 'Invalid spaced repetition scheduling parameters.',
        });
        return;
      }

      const difficulty =
        body.difficulty === undefined
          ? 'medium'
          : (body.difficulty as CardDifficulty);
      if (!VALID_DIFFICULTIES.has(difficulty)) {
        res.status(400).json({
          error: 'difficulty must be easy, medium, or hard.',
        });
        return;
      }

      let reviewedAt: string | undefined;
      if (body.reviewedAt !== undefined) {
        if (
          typeof body.reviewedAt !== 'string' ||
          Number.isNaN(Date.parse(body.reviewedAt.trim()))
        ) {
          res.status(400).json({
            error: 'reviewedAt must be a valid ISO-8601 timestamp.',
          });
          return;
        }
        reviewedAt = body.reviewedAt.trim();
      }

      const reviewHistory = sanitizeHistoryEntries(body.reviewHistory);
      if (!reviewHistory) {
        res.status(400).json({
          error: 'reviewHistory must be a valid array of previous review entries.',
        });
        return;
      }

      try {
        const result = await neurocore.scheduleFlashcard(
          {
            cardId,
            quality,
            repetitions,
            intervalDays,
            easeFactor,
            difficulty,
            reviewedAt,
            reviewHistory,
          },
          { requestId: req.header('x-request-id') },
        );
        res.setHeader('X-Request-Id', result.requestId);
        res.json(result);
      } catch (err) {
        handleNeuroCoreRouteError(
          res,
          err,
          'Unable to calculate flashcard review schedule.',
        );
      }
    },
  );

  // Generate flashcards from topic, source text, or an uploaded PDF (authenticated & persistent)
  router.post(
    '/generate',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawTopic = typeof body.topic === 'string' ? body.topic.trim() : '';
      const documentId =
        typeof body.documentId === 'string' ? body.documentId.trim() : '';

      let pdfDoc: StoredPdfDocument | undefined;
      if (documentId) {
        if (!options.pdfStore) {
          res.status(503).json({ error: 'PDF document store is unavailable.' });
          return;
        }
        const pdfToken = req.header('x-pdf-access-token') ?? '';
        if (!pdfToken) {
          res.status(401).json({
            error: 'Missing PDF access token. Please re-upload your document.',
          });
          return;
        }
        const { doc, authorized } = options.pdfStore.getAuthorized(
          documentId,
          pdfToken,
        );
        if (!doc || !authorized) {
          res.status(403).json({ error: 'Document not found or access denied.' });
          return;
        }
        pdfDoc = doc;
      }

      const resolvedTopic =
        rawTopic || (pdfDoc ? pdfDoc.fileName.replace(/\.pdf$/i, '').trim() : '');
      if (resolvedTopic.length < 2 || resolvedTopic.length > MAX_TOPIC_LENGTH) {
        res.status(400).json({
          error: `Topic must be between 2 and ${MAX_TOPIC_LENGTH} characters (or provide a valid PDF documentId).`,
        });
        return;
      }

      const sourceMaterial =
        body.sourceMaterial === undefined
          ? ''
          : typeof body.sourceMaterial === 'string'
            ? body.sourceMaterial.trim()
            : null;
      if (sourceMaterial === null || sourceMaterial.length > MAX_SOURCE_LENGTH) {
        res.status(400).json({
          error: `sourceMaterial must be plain text under ${MAX_SOURCE_LENGTH.toLocaleString()} characters.`,
        });
        return;
      }

      const count = body.count === undefined ? 6 : Number(body.count);
      if (!Number.isInteger(count) || count < 1 || count > 20) {
        res.status(400).json({ error: 'count must be an integer between 1 and 20.' });
        return;
      }

      const difficulty =
        body.difficulty === undefined
          ? 'medium'
          : (body.difficulty as CardDifficulty);
      if (!VALID_DIFFICULTIES.has(difficulty)) {
        res.status(400).json({
          error: 'difficulty must be easy, medium, or hard.',
        });
        return;
      }

      const language =
        body.language === undefined ? 'en' : (body.language as FlashcardLanguage);
      if (!VALID_LANGUAGES.has(language)) {
        res.status(400).json({ error: 'language must be either en or hi.' });
        return;
      }

      const provider =
        body.provider === undefined
          ? 'auto'
          : (body.provider as ProviderPreference);
      if (!VALID_PROVIDERS.has(provider)) {
        res.status(400).json({
          error: 'provider must be one of auto, groq, or gemini.',
        });
        return;
      }

      try {
        const existing = await store.listByUser(
          req.authUser!.id,
          req.authUser!.accessToken,
        );
        const existingFronts = existing.cards.map((c) => c.front);

        const generated = await flashcardsAi.generateFlashcards({
          topic: resolvedTopic,
          sourceMaterial,
          pdfDoc,
          count,
          difficulty,
          language,
          provider,
          existingFronts,
        });

        const shouldSave = body.save !== false;
        if (!shouldSave) {
          res.json({
            cards: generated.cards,
            saved: false,
            providerUsed: generated.providerUsed,
            primaryProvider: generated.primaryProvider,
            fallbackUsed: generated.fallbackUsed,
            routingReason: generated.routingReason,
            model: generated.model,
            matchedPages: generated.matchedPages,
          });
          return;
        }

        const persisted = await store.createMany(
          req.authUser!.id,
          generated.cards.map((c) => ({
            deckTopic: c.deckTopic,
            front: c.front,
            back: c.back,
            language: c.language,
            difficulty: c.difficulty,
            sourceDocumentId: pdfDoc?.id,
            providerUsed: generated.providerUsed,
            model: generated.model,
          })),
          req.authUser!.accessToken,
        );

        res.status(201).json({
          cards: persisted.created,
          saved: true,
          skippedDuplicates: persisted.skippedDuplicates,
          storageBackend: persisted.storageBackend,
          providerUsed: generated.providerUsed,
          primaryProvider: generated.primaryProvider,
          fallbackUsed: generated.fallbackUsed,
          routingReason: generated.routingReason,
          model: generated.model,
          matchedPages: generated.matchedPages,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to generate flashcards.';
        res.status(502).json({ error: message });
      }
    },
  );

  // Create a custom flashcard directly (duplicate-safe, persisted)
  router.post(
    '/',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const deckTopic =
        typeof body.deckTopic === 'string' ? body.deckTopic.trim() : '';
      const front = typeof body.front === 'string' ? body.front.trim() : '';
      const back = typeof body.back === 'string' ? body.back.trim() : '';

      if (
        !deckTopic ||
        deckTopic.length > MAX_TOPIC_LENGTH ||
        front.length < 2 ||
        front.length > 1000 ||
        back.length < 1 ||
        back.length > 2000
      ) {
        res.status(400).json({
          error: 'Valid deckTopic, front, and back fields are required.',
        });
        return;
      }

      const difficulty =
        body.difficulty === undefined
          ? 'medium'
          : (body.difficulty as CardDifficulty);
      const language =
        body.language === undefined ? 'en' : (body.language as FlashcardLanguage);
      if (!VALID_DIFFICULTIES.has(difficulty) || !VALID_LANGUAGES.has(language)) {
        res.status(400).json({ error: 'Invalid difficulty or language option.' });
        return;
      }

      try {
        const result = await store.createMany(
          req.authUser!.id,
          [{ deckTopic, front, back, difficulty, language }],
          req.authUser!.accessToken,
        );

        if (result.created.length === 0) {
          res.status(409).json({
            error: 'A flashcard with this exact front prompt already exists.',
          });
          return;
        }

        res.status(201).json({
          card: result.created[0],
          storageBackend: result.storageBackend,
        });
      } catch {
        res.status(500).json({ error: 'Unable to save flashcard.' });
      }
    },
  );

  // Due, Upcoming, and New queue breakdown
  router.get(
    '/due',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const asOf = parseOptionalAsOf(req.query.asOf);
      if (asOf === null) {
        res.status(400).json({ error: 'asOf must be a valid ISO-8601 timestamp.' });
        return;
      }

      try {
        const list = await store.listByUser(
          req.authUser!.id,
          req.authUser!.accessToken,
        );
        const classified = classifyFlashcards(list.cards, asOf);
        res.json({
          asOf: classified.asOf,
          storageBackend: list.storageBackend,
          stats: classified.stats,
          dueCards: classified.dueCards,
          newCards: classified.newCards,
          upcomingCards: classified.upcomingCards,
        });
      } catch {
        res.status(500).json({ error: 'Unable to load due flashcards.' });
      }
    },
  );

  // Overdue/difficult prioritized workload + daily review recommendation + mastery progress
  router.get(
    '/recommendations',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const asOf = parseOptionalAsOf(req.query.asOf);
      if (asOf === null) {
        res.status(400).json({ error: 'asOf must be a valid ISO-8601 timestamp.' });
        return;
      }

      try {
        const list = await store.listByUser(
          req.authUser!.id,
          req.authUser!.accessToken,
        );
        const recommendations = buildFlashcardRecommendations({
          cards: list.cards,
          storageBackend: list.storageBackend,
          asOf,
        });
        res.json(recommendations);
      } catch {
        res.status(500).json({
          error: 'Unable to compute spaced repetition recommendations.',
        });
      }
    },
  );

  // List authenticated user's flashcards with optional filter (?filter=all|due|upcoming|new|mastered)
  router.get(
    '/',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const asOf = parseOptionalAsOf(req.query.asOf);
      if (asOf === null) {
        res.status(400).json({ error: 'asOf must be a valid ISO-8601 timestamp.' });
        return;
      }

      const rawFilter =
        typeof req.query.filter === 'string' ? req.query.filter.trim().toLowerCase() : 'all';

      try {
        const list = await store.listByUser(
          req.authUser!.id,
          req.authUser!.accessToken,
        );
        const classified = classifyFlashcards(list.cards, asOf);

        let filteredCards = classified.allEnriched;
        if (rawFilter === 'due') filteredCards = classified.dueCards;
        else if (rawFilter === 'new') filteredCards = classified.newCards;
        else if (rawFilter === 'upcoming') filteredCards = classified.upcomingCards;
        else if (rawFilter === 'mastered') {
          filteredCards = classified.allEnriched.filter(
            (c) => c.masteryStatus === 'mastered',
          );
        }

        res.json({
          asOf: classified.asOf,
          filter: rawFilter,
          storageBackend: list.storageBackend,
          stats: classified.stats,
          cards: filteredCards,
        });
      } catch {
        res.status(500).json({ error: 'Unable to load flashcards.' });
      }
    },
  );

  // Card review history (strictly user-owned)
  router.get(
    '/:cardId/history',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const cardId =
        typeof req.params.cardId === 'string' ? req.params.cardId.trim() : '';
      if (!cardId || cardId.length > 100) {
        res.status(400).json({ error: 'A valid cardId is required.' });
        return;
      }

      try {
        const { card, storageBackend } = await store.getOwnedById(
          req.authUser!.id,
          cardId,
          req.authUser!.accessToken,
        );
        if (!card) {
          res.status(404).json({ error: 'Flashcard not found or access denied.' });
          return;
        }

        res.json({
          cardId: card.id,
          deckTopic: card.deckTopic,
          difficulty: card.difficulty,
          masteryStatus: card.masteryStatus,
          easeFactor: card.easeFactor,
          repetitions: card.repetitions,
          intervalDays: card.intervalDays,
          nextReviewDate: card.nextReviewDate,
          lastReviewedAt: card.lastReviewedAt,
          totalReviews: card.totalReviews,
          averageQuality: card.averageQuality,
          reviewHistory: card.reviewHistory,
          storageBackend,
        });
      } catch {
        res.status(500).json({ error: 'Unable to retrieve card review history.' });
      }
    },
  );

  // Mark card as reviewed using Python NeuroCore SM-2 endpoint (with offline fallback without SM-2 duplication)
  router.post(
    '/:cardId/review',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const cardId =
        typeof req.params.cardId === 'string' ? req.params.cardId.trim() : '';
      if (!cardId || cardId.length > 100) {
        res.status(400).json({ error: 'A valid cardId is required.' });
        return;
      }

      const body = (req.body ?? {}) as Record<string, unknown>;
      const quality = Number(body.quality);
      if (!Number.isInteger(quality) || quality < 0 || quality > 5) {
        res.status(400).json({
          error: 'quality must be an integer between 0 and 5.',
        });
        return;
      }

      let explicitReviewedAt: string | undefined;
      if (body.reviewedAt !== undefined) {
        if (
          typeof body.reviewedAt !== 'string' ||
          Number.isNaN(Date.parse(body.reviewedAt.trim()))
        ) {
          res.status(400).json({
            error: 'reviewedAt must be a valid ISO-8601 timestamp.',
          });
          return;
        }
        explicitReviewedAt = new Date(body.reviewedAt.trim()).toISOString();
      }

      let idempotencyKey: string | undefined;
      if (body.idempotencyKey !== undefined) {
        if (
          typeof body.idempotencyKey !== 'string' ||
          !body.idempotencyKey.trim() ||
          body.idempotencyKey.trim().length > 128
        ) {
          res.status(400).json({
            error: 'idempotencyKey must be a non-empty string up to 128 characters.',
          });
          return;
        }
        idempotencyKey = body.idempotencyKey.trim();
      }

      try {
        const outcome = await runWithCardLock(
          req.authUser!.id,
          cardId,
          async (): Promise<
            | { kind: 'not_found' }
            | { kind: 'duplicate'; reason: string }
            | { kind: 'ok'; payload: FlashcardReviewResponse }
          > => {
            const { card } = await store.getOwnedById(
              req.authUser!.id,
              cardId,
              req.authUser!.accessToken,
            );
            if (!card) {
              return { kind: 'not_found' };
            }

            if (
              idempotencyKey &&
              card.reviewHistory.some((h) => h.idempotencyKey === idempotencyKey)
            ) {
              return {
                kind: 'duplicate',
                reason: 'Duplicate review request detected for this idempotencyKey.',
              };
            }

            const reviewedAt = explicitReviewedAt ?? new Date().toISOString();
            const lastEntry = card.reviewHistory[card.reviewHistory.length - 1];
            if (explicitReviewedAt && lastEntry?.reviewedAt === reviewedAt) {
              return {
                kind: 'duplicate',
                reason: 'Duplicate review submission for this timestamp.',
              };
            }

            const neuroHistory: FlashcardReviewHistoryEntry[] =
              card.reviewHistory.map((h) => ({
                quality: h.quality,
                reviewedAt: h.reviewedAt,
                intervalDays: Math.max(1, h.intervalDays),
              }));

            try {
              const scheduled = await neurocore.scheduleFlashcard(
                {
                  cardId: card.id,
                  quality,
                  repetitions: card.repetitions,
                  intervalDays: card.intervalDays,
                  easeFactor: card.easeFactor,
                  difficulty: card.difficulty,
                  reviewedAt,
                  reviewHistory: neuroHistory,
                },
                { requestId: req.header('x-request-id') },
              );

              const nextHistory: FlashcardStoredReviewEntry[] = [
                ...card.reviewHistory,
                {
                  quality,
                  reviewedAt,
                  intervalDays: scheduled.intervalDays,
                  ...(idempotencyKey ? { idempotencyKey } : {}),
                },
              ];

              const updated = await store.updateScheduleOwned(
                req.authUser!.id,
                card.id,
                {
                  repetitions: scheduled.repetitions,
                  intervalDays: scheduled.intervalDays,
                  easeFactor: scheduled.easeFactor,
                  lapsed: scheduled.lapsed,
                  masteryStatus: scheduled.masteryStatus,
                  nextReviewDate: scheduled.nextReviewDate,
                  lastReviewedAt: reviewedAt,
                  totalReviews: scheduled.totalReviews,
                  averageQuality: scheduled.averageQuality,
                  reviewHistory: nextHistory,
                  scheduleDeferred: false,
                },
                req.authUser!.accessToken,
              );

              return {
                kind: 'ok',
                payload: {
                  card: updated.card ?? card,
                  schedulingEngine: 'neurocore',
                  scheduleDeferred: false,
                  requestId: scheduled.requestId,
                },
              };
            } catch {
              // NeuroCore is unavailable: preserve review attempt cleanly without reimplementing SM-2 math in TS
              const fallbackInterval = Math.max(1, card.intervalDays || 1);
              const nextHistory: FlashcardStoredReviewEntry[] = [
                ...card.reviewHistory,
                {
                  quality,
                  reviewedAt,
                  intervalDays: fallbackInterval,
                  ...(idempotencyKey ? { idempotencyKey } : {}),
                },
              ];
              const totalReviews = nextHistory.length;
              const averageQuality =
                Math.round(
                  (nextHistory.reduce((s, e) => s + e.quality, 0) /
                    totalReviews) *
                    100,
                ) / 100;

              const updated = await store.updateScheduleOwned(
                req.authUser!.id,
                card.id,
                {
                  repetitions: card.repetitions,
                  intervalDays: card.intervalDays,
                  easeFactor: card.easeFactor,
                  lapsed: quality < 3 ? true : card.lapsed,
                  masteryStatus: card.masteryStatus,
                  nextReviewDate: card.nextReviewDate,
                  lastReviewedAt: reviewedAt,
                  totalReviews,
                  averageQuality,
                  reviewHistory: nextHistory,
                  scheduleDeferred: true,
                },
                req.authUser!.accessToken,
              );

              return {
                kind: 'ok',
                payload: {
                  card: updated.card ?? card,
                  schedulingEngine: 'deferred-neurocore-offline',
                  scheduleDeferred: true,
                },
              };
            }
          },
        );

        if (outcome.kind === 'not_found') {
          res.status(404).json({ error: 'Flashcard not found or access denied.' });
          return;
        }
        if (outcome.kind === 'duplicate') {
          res.status(409).json({ error: outcome.reason });
          return;
        }

        if (outcome.payload.requestId) {
          res.setHeader('X-Request-Id', outcome.payload.requestId);
        }
        res.json(outcome.payload);
      } catch {
        res.status(500).json({ error: 'Unable to record flashcard review.' });
      }
    },
  );

  // Delete an owned flashcard
  router.delete(
    '/:cardId',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const cardId =
        typeof req.params.cardId === 'string' ? req.params.cardId.trim() : '';
      if (!cardId || cardId.length > 100) {
        res.status(400).json({ error: 'A valid cardId is required.' });
        return;
      }

      try {
        const result = await store.deleteOwned(
          req.authUser!.id,
          cardId,
          req.authUser!.accessToken,
        );
        if (!result.deleted) {
          res.status(404).json({ error: 'Flashcard not found or access denied.' });
          return;
        }
        res.json({ deleted: true, storageBackend: result.storageBackend });
      } catch {
        res.status(500).json({ error: 'Unable to delete flashcard.' });
      }
    },
  );

  return router;
}
