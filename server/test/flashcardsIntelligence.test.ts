// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import { parseGeneratedFlashcardsJson } from '../services/flashcardsAiService';
import { createFlashcardsStore } from '../services/flashcardsStore';
import {
  NeuroCoreClientError,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import { createPdfStore } from '../services/pdfStore';
import type { FlashcardScheduleRequest } from '../types/neurocore';

const TEST_CONFIG: ServerConfig = {
  port: 3001,
  allowedOrigin: 'http://localhost:5173',
  groqApiKey: 'test-groq-key',
  geminiApiKey: 'test-gemini-key',
  groqModel: 'openai/gpt-oss-20b',
  geminiModel: 'gemini-3.5-flash-lite',
  neurocoreBaseUrl: 'http://127.0.0.1:8001',
  neurocoreInternalSecret: 'phase5e-internal-secret-do-not-leak',
  neurocoreTimeoutMs: 5000,
};

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edunova-phase5e-'));

afterAll(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

function createVerifier() {
  return vi.fn(async (token: string) => {
    if (token === 'alice-jwt') return { id: 'user-alice', email: 'alice@edunova.ai' };
    if (token === 'bob-jwt') return { id: 'user-bob', email: 'bob@edunova.ai' };
    return null;
  });
}

function makeNeuroCoreStub(
  overrides: Partial<NeuroCoreClient> = {},
): NeuroCoreClient {
  return {
    getStatus: vi.fn(async () => ({
      status: 'connected' as const,
      engine: 'neurocore' as const,
      configured: true,
      reachable: true,
      authenticated: true,
      version: '0.1.0',
      capabilities: ['flashcards-schedule', 'retrieval-rank'],
    })),
    solveMath: vi.fn(),
    scoreQuiz: vi.fn(),
    analyzeStudy: vi.fn(),
    rankRetrieval: vi.fn(async ({ query, passages }) => ({
      query,
      queryTokens: ['mitochondria', 'atp'],
      totalPassagesIndexed: passages.length,
      results: [
        {
          id: passages[passages.length - 1].id,
          text: passages[passages.length - 1].text,
          pageNumber: passages[passages.length - 1].pageNumber ?? 2,
          score: 2.5,
          matchedTerms: ['mitochondria', 'atp'],
          metadata: {},
        },
      ],
      requestId: 'req-bm25-fc',
    })),
    scheduleFlashcard: vi.fn(async (input: FlashcardScheduleRequest) => {
      const quality = input.quality;
      const reps = input.repetitions ?? 0;
      const ease = input.easeFactor ?? 2.5;
      const prevInterval = input.intervalDays ?? 0;
      const difficulty = input.difficulty ?? 'medium';
      const mult = difficulty === 'easy' ? 1.15 : difficulty === 'hard' ? 0.8 : 1.0;

      const delta = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02);
      const nextEase =
        Math.round(Math.max(1.3, Math.min(3.5, ease + delta)) * 10000) / 10000;
      const lapsed = quality < 3;
      const nextReps = lapsed ? 0 : reps + 1;
      const rawInterval = lapsed
        ? 1
        : reps === 0
          ? 1
          : reps === 1
            ? 6
            : Math.round(Math.max(1, prevInterval) * nextEase);
      const nextInterval = lapsed
        ? 1
        : Math.max(1, Math.min(365, Math.round(rawInterval * mult)));
      const masteryStatus: 'learning' | 'reviewing' | 'mastered' =
        lapsed || nextReps < 2
          ? 'learning'
          : nextReps >= 4 && nextEase >= 2.3
            ? 'mastered'
            : 'reviewing';

      const baseTime = input.reviewedAt ? Date.parse(input.reviewedAt) : Date.now();
      const nextDate = new Date(baseTime + nextInterval * 86_400_000).toISOString();
      const allQualities = [...(input.reviewHistory ?? []).map((h) => h.quality), quality];
      const totalReviews = allQualities.length;
      const avgQ =
        Math.round(
          (allQualities.reduce((s, q) => s + q, 0) / totalReviews) * 100,
        ) / 100;

      return {
        cardId: input.cardId,
        quality,
        repetitions: nextReps,
        intervalDays: nextInterval,
        easeFactor: nextEase,
        difficulty,
        lapsed,
        masteryStatus,
        nextReviewDate: nextDate,
        totalReviews,
        averageQuality: avgQ,
        requestId: 'req-sm2-5e',
      };
    }),
    analyzeCode: vi.fn(),
    estimateCodeComplexity: vi.fn(),
    generateCodeTestCases: vi.fn(),
    ...overrides,
  };
}

describe('Phase 5E: Intelligent Flashcards & Spaced Repetition Integration', () => {
  it('generates English/Hindi topic & PDF flashcards via Groq/Gemini, validates, and prevents duplicates', async () => {
    const callGroq = vi.fn(async ({ systemPrompt }) => {
      if (systemPrompt.includes('Hindi')) {
        return {
          text: JSON.stringify({
            flashcards: [
              {
                front: 'प्रकाश संश्लेषण कहाँ होता है?',
                back: 'प्रकाश संश्लेषण क्लोरोप्लास्ट में होता है।',
                difficulty: 'easy',
              },
              {
                front: 'ATP का पूरा नाम क्या है?',
                back: 'एडेनोसिन ट्राइफॉस्फेट (Adenosine Triphosphate)।',
                difficulty: 'medium',
              },
            ],
          }),
          model: 'openai/gpt-oss-20b',
        };
      }
      return {
        text: JSON.stringify({
          flashcards: [
            {
              front: 'What is Newton’s first law?',
              back: 'An object remains at rest or uniform motion unless acted on by a net external force.',
              difficulty: 'medium',
            },
            // Duplicate within same AI output must be dropped
            {
              front: 'What is Newton’s first law?',
              back: 'Duplicate prompt ignored.',
              difficulty: 'medium',
            },
          ],
        }),
        model: 'openai/gpt-oss-20b',
      };
    });

    const callGemini = vi.fn(async ({ message }) => {
      expect(message).toContain('Mitochondria synthesize ATP');
      return {
        text: JSON.stringify({
          flashcards: [
            {
              front: 'Where does mitochondrial ATP synthesis take place?',
              back: 'Across the inner mitochondrial membrane via oxidative phosphorylation.',
              difficulty: 'hard',
            },
          ],
        }),
        model: 'gemini-3.5-flash-lite',
      };
    });

    const neurocore = makeNeuroCoreStub();
    const pdfStore = createPdfStore();
    const pdfDoc = pdfStore.save({
      fileName: 'cell_respiration.pdf',
      fileSizeBytes: 1024,
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: 'Glycolysis breaks down glucose in cytoplasm.' },
        { pageNumber: 2, text: 'Mitochondria synthesize ATP on cristae.' },
      ],
      chunks: [
        { id: 'p1-c0', pageNumber: 1, chunkIndex: 0, text: 'Glycolysis breaks down glucose in cytoplasm.' },
        { id: 'p2-c0', pageNumber: 2, chunkIndex: 0, text: 'Mitochondria synthesize ATP on cristae.' },
      ],
      totalCharacters: 90,
    });

    const app = createServerApp({
      engine: createDualAiEngine({
        callGroq,
        callGemini,
        neurocoreClient: neurocore,
        getConfig: () => TEST_CONFIG,
      }),
      neurocoreClient: neurocore,
      flashcardsStore: createFlashcardsStore({
        storageFilePath: path.join(tempDir, 'gen-cards.json'),
        enableSupabaseSync: false,
      }),
      pdfStore,
      verifyAuthToken: createVerifier(),
      rateLimitPerMinute: 100,
    });

    // Unauthenticated generate blocked (401)
    expect(
      (await request(app).post('/api/flashcards/generate').send({ topic: 'Physics' }))
        .status,
    ).toBe(401);

    // 1. English Topic generation -> Groq primary, duplicate removed
    const enRes = await request(app)
      .post('/api/flashcards/generate')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        topic: 'Classical Mechanics',
        count: 5,
        difficulty: 'medium',
        language: 'en',
        provider: 'auto',
      });
    expect(enRes.status).toBe(201);
    expect(enRes.body.providerUsed).toBe('groq');
    expect(enRes.body.cards).toHaveLength(1);
    expect(enRes.body.cards[0].id).toBeTruthy();

    // 2. Regenerating same topic deduplicates against existing cards cleanly
    const dupRegen = await request(app)
      .post('/api/flashcards/generate')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        topic: 'Classical Mechanics',
        count: 5,
        difficulty: 'medium',
        language: 'en',
        provider: 'auto',
      });
    expect(dupRegen.status).toBe(502); // All candidates matched existing fronts

    // 3. Hindi flashcards generation
    const hiRes = await request(app)
      .post('/api/flashcards/generate')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        topic: 'पादप जीवविज्ञान',
        count: 4,
        difficulty: 'medium',
        language: 'hi',
        provider: 'auto',
      });
    expect(hiRes.status).toBe(201);
    expect(hiRes.body.cards).toHaveLength(2);
    expect(hiRes.body.cards[0].front).toContain('प्रकाश संश्लेषण');
    expect(hiRes.body.cards[0].language).toBe('hi');

    // 4. PDF-grounded flashcard generation uses BM25 + Gemini and validates PDF access token
    const missingPdfToken = await request(app)
      .post('/api/flashcards/generate')
      .set('Authorization', 'Bearer alice-jwt')
      .send({ documentId: pdfDoc.id, topic: 'Mitochondria ATP' });
    expect(missingPdfToken.status).toBe(401);

    const pdfRes = await request(app)
      .post('/api/flashcards/generate')
      .set('Authorization', 'Bearer alice-jwt')
      .set('x-pdf-access-token', pdfDoc.accessToken)
      .send({
        documentId: pdfDoc.id,
        topic: 'Mitochondria ATP',
        count: 3,
        difficulty: 'hard',
        language: 'en',
      });
    expect(pdfRes.status).toBe(201);
    expect(pdfRes.body.providerUsed).toBe('gemini');
    expect(pdfRes.body.matchedPages).toEqual([2]);
    expect(pdfRes.body.cards[0].sourceDocumentId).toBe(pdfDoc.id);

    // Malformed AI JSON rejection check
    expect(() =>
      parseGeneratedFlashcardsJson('not json at all', {
        deckTopic: 'Test',
        defaultDifficulty: 'medium',
        language: 'en',
        count: 5,
      }),
    ).toThrow(/valid structured flashcard JSON/i);
  });

  it('tracks quality ratings 0-5 through NeuroCore SM-2, due/upcoming/new filtering, duplicate protection, and recommendations', async () => {
    const neurocore = makeNeuroCoreStub();
    const storeFile = path.join(tempDir, 'sm2-schedule.json');

    const app = createServerApp({
      engine: createDualAiEngine({ getConfig: () => TEST_CONFIG }),
      neurocoreClient: neurocore,
      flashcardsStore: createFlashcardsStore({
        storageFilePath: storeFile,
        enableSupabaseSync: false,
      }),
      verifyAuthToken: createVerifier(),
      rateLimitPerMinute: 100,
    });

    // Create 2 cards (1 hard, 1 easy)
    const cardHardRes = await request(app)
      .post('/api/flashcards')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        deckTopic: 'Thermodynamics',
        front: 'State the Second Law of Thermodynamics.',
        back: 'Total entropy of an isolated system never decreases.',
        difficulty: 'hard',
        language: 'en',
      });
    const cardEasyRes = await request(app)
      .post('/api/flashcards')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        deckTopic: 'Optics',
        front: 'What is Snell’s Law?',
        back: 'n1 * sin(theta1) = n2 * sin(theta2).',
        difficulty: 'easy',
        language: 'en',
      });

    expect(cardHardRes.status).toBe(201);
    expect(cardEasyRes.status).toBe(201);
    const hardCard = cardHardRes.body.card;
    const easyCard = cardEasyRes.body.card;

    // Duplicate manual card rejected with 409
    const dupCardRes = await request(app)
      .post('/api/flashcards')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        deckTopic: 'Optics',
        front: 'What is Snell’s Law?',
        back: 'Same card.',
      });
    expect(dupCardRes.status).toBe(409);

    // Initially both cards are in 'new' bucket and NOT in 'upcoming'
    const initialDue = await request(app)
      .get('/api/flashcards/due')
      .set('Authorization', 'Bearer alice-jwt');
    expect(initialDue.status).toBe(200);
    expect(initialDue.body.stats.newCount).toBe(2);
    expect(initialDue.body.stats.upcomingCount).toBe(0);
    expect(initialDue.body.newCards[0].id).toBe(hardCard.id); // Hard prioritized over easy

    // Invalid quality rating (6 or -1) blocked (400)
    expect(
      (
        await request(app)
          .post(`/api/flashcards/${easyCard.id}/review`)
          .set('Authorization', 'Bearer alice-jwt')
          .send({ quality: 6 })
      ).status,
    ).toBe(400);

    // Quality ratings 0-5 test:
    // Review easyCard across 4 progressive timestamps with quality 4, 5, 5, 5 -> 'mastered'
    const t1 = '2026-12-01T10:00:00.000Z';
    const r1 = await request(app)
      .post(`/api/flashcards/${easyCard.id}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 4, reviewedAt: t1, idempotencyKey: 'rev-1' });
    expect(r1.status).toBe(200);
    expect(r1.body.schedulingEngine).toBe('neurocore');
    expect(r1.body.card.repetitions).toBe(1);
    expect(r1.body.card.masteryStatus).toBe('learning');

    // Duplicate review with same idempotencyKey or timestamp MUST be blocked (409)
    const dupReview = await request(app)
      .post(`/api/flashcards/${easyCard.id}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 4, reviewedAt: t1, idempotencyKey: 'rev-1' });
    expect(dupReview.status).toBe(409);

    const dupTimestamp = await request(app)
      .post(`/api/flashcards/${easyCard.id}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 5, reviewedAt: t1 });
    expect(dupTimestamp.status).toBe(409);

    // Continue SM-2 reviews on t2, t3, t4
    const r2 = await request(app)
      .post(`/api/flashcards/${easyCard.id}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 5, reviewedAt: '2026-12-02T10:00:00.000Z' });
    expect(r2.body.card.masteryStatus).toBe('reviewing');
    expect(r2.body.card.repetitions).toBe(2);

    await request(app)
      .post(`/api/flashcards/${easyCard.id}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 5, reviewedAt: '2026-12-10T10:00:00.000Z' });

    const r4 = await request(app)
      .post(`/api/flashcards/${easyCard.id}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 5, reviewedAt: '2026-12-28T10:00:00.000Z' });
    expect(r4.status).toBe(200);
    expect(r4.body.card.repetitions).toBe(4);
    expect(r4.body.card.masteryStatus).toBe('mastered');
    expect(r4.body.card.totalReviews).toBe(4);

    // Review hardCard with lapse (quality 0) then passing (quality 3)
    const hardFail = await request(app)
      .post(`/api/flashcards/${hardCard.id}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 0, reviewedAt: '2026-12-01T10:00:00.000Z' });
    expect(hardFail.body.card.lapsed).toBe(true);
    expect(hardFail.body.card.repetitions).toBe(0);
    expect(hardFail.body.card.intervalDays).toBe(1);
    expect(hardFail.body.card.nextReviewDate).toBe('2026-12-02T10:00:00.000Z');

    // Check due-card filtering at 2026-12-03 (hardCard is overdue & due; easyCard is upcoming in Jan/Feb!)
    const asOfDec03 = '2026-12-03T12:00:00.000Z';
    const dueDec03 = await request(app)
      .get(`/api/flashcards/due?asOf=${encodeURIComponent(asOfDec03)}`)
      .set('Authorization', 'Bearer alice-jwt');
    expect(dueDec03.status).toBe(200);
    expect(dueDec03.body.dueCards.map((c: { id: string }) => c.id)).toEqual([
      hardCard.id,
    ]);
    expect(dueDec03.body.upcomingCards.map((c: { id: string }) => c.id)).toEqual([
      easyCard.id,
    ]);

    // Check recommendations & daily workload + no duplicate cards in prioritizedQueue
    const recsRes = await request(app)
      .get(`/api/flashcards/recommendations?asOf=${encodeURIComponent(asOfDec03)}`)
      .set('Authorization', 'Bearer alice-jwt');
    expect(recsRes.status).toBe(200);
    expect(recsRes.body.stats.masteredCount).toBe(1);
    expect(recsRes.body.stats.masteryPercentage).toBe(50);
    expect(recsRes.body.dailyWorkloadRecommendation.dueReviewTarget).toBe(1);
    expect(recsRes.body.prioritizedQueue[0].id).toBe(hardCard.id);
    expect(recsRes.body.weakDecks[0].deckTopic).toBe('Thermodynamics');

    // Review history check
    const histRes = await request(app)
      .get(`/api/flashcards/${easyCard.id}/history`)
      .set('Authorization', 'Bearer alice-jwt');
    expect(histRes.status).toBe(200);
    expect(histRes.body.reviewHistory).toHaveLength(4);
    expect(histRes.body.averageQuality).toBe(4.75);
  });

  it('persists flashcards across backend restart, isolates users strictly, and falls back when NeuroCore is offline', async () => {
    const persistentFile = path.join(tempDir, 'restart-persistence.json');
    const neurocore = makeNeuroCoreStub();
    const verifier = createVerifier();

    // Server Instance 1: creates card & reviews it via NeuroCore SM-2
    const app1 = createServerApp({
      engine: createDualAiEngine({ getConfig: () => TEST_CONFIG }),
      neurocoreClient: neurocore,
      flashcardsStore: createFlashcardsStore({
        storageFilePath: persistentFile,
        enableSupabaseSync: false,
      }),
      verifyAuthToken: verifier,
      rateLimitPerMinute: 100,
    });

    const createdRes = await request(app1)
      .post('/api/flashcards')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        deckTopic: 'Organic Chemistry',
        front: 'What is Markovnikov’s rule?',
        back: 'In HX addition to alkenes, H attaches to the less substituted carbon.',
        difficulty: 'medium',
        language: 'en',
      });
    expect(createdRes.status).toBe(201);
    const cardId = createdRes.body.card.id as string;

    const revRes = await request(app1)
      .post(`/api/flashcards/${cardId}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 5, reviewedAt: '2026-12-01T08:00:00.000Z' });
    expect(revRes.status).toBe(200);
    const savedNextDate = revRes.body.card.nextReviewDate;

    // Simulate backend restart: brand-new store & brand-new Express app pointing to persistentFile,
    // AND NeuroCore offline on Restart Instance 2
    const offlineNeuro = makeNeuroCoreStub({
      scheduleFlashcard: vi.fn().mockRejectedValue(
        new NeuroCoreClientError({
          message: 'NeuroCore service offline',
          code: 'UNAVAILABLE',
          httpStatus: 502,
        }),
      ),
    });

    const appAfterRestart = createServerApp({
      engine: createDualAiEngine({ getConfig: () => TEST_CONFIG }),
      neurocoreClient: offlineNeuro,
      flashcardsStore: createFlashcardsStore({
        storageFilePath: persistentFile,
        enableSupabaseSync: false,
      }),
      verifyAuthToken: verifier,
      rateLimitPerMinute: 100,
    });

    // Verify Alice's card, easeFactor, repetitions, masteryStatus & history survived restart!
    const reloaded = await request(appAfterRestart)
      .get('/api/flashcards')
      .set('Authorization', 'Bearer alice-jwt');
    expect(reloaded.status).toBe(200);
    expect(reloaded.body.cards).toHaveLength(1);
    expect(reloaded.body.cards[0].id).toBe(cardId);
    expect(reloaded.body.cards[0].repetitions).toBe(1);
    expect(reloaded.body.cards[0].nextReviewDate).toBe(savedNextDate);
    expect(reloaded.body.cards[0].reviewHistory).toHaveLength(1);

    // User isolation: Bob sees 0 cards and gets 404 when probing/reviewing/deleting Alice's card
    const bobList = await request(appAfterRestart)
      .get('/api/flashcards')
      .set('Authorization', 'Bearer bob-jwt');
    expect(bobList.status).toBe(200);
    expect(bobList.body.cards).toHaveLength(0);

    expect(
      (
        await request(appAfterRestart)
          .get(`/api/flashcards/${cardId}/history`)
          .set('Authorization', 'Bearer bob-jwt')
      ).status,
    ).toBe(404);
    expect(
      (
        await request(appAfterRestart)
          .post(`/api/flashcards/${cardId}/review`)
          .set('Authorization', 'Bearer bob-jwt')
          .send({ quality: 5 })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(appAfterRestart)
          .delete(`/api/flashcards/${cardId}`)
          .set('Authorization', 'Bearer bob-jwt')
      ).status,
    ).toBe(404);

    // NeuroCore unavailable fallback on review: safely preserves review attempt without failing or faking SM-2
    const offlineReview = await request(appAfterRestart)
      .post(`/api/flashcards/${cardId}/review`)
      .set('Authorization', 'Bearer alice-jwt')
      .send({ quality: 4, reviewedAt: '2026-12-03T08:00:00.000Z' });
    expect(offlineReview.status).toBe(200);
    expect(offlineReview.body.schedulingEngine).toBe('deferred-neurocore-offline');
    expect(offlineReview.body.scheduleDeferred).toBe(true);
    expect(offlineReview.body.card.totalReviews).toBe(2);
    expect(offlineReview.body.card.reviewHistory).toHaveLength(2);
    // Secret check: internal secret never leaked anywhere
    expect(JSON.stringify(offlineReview.body)).not.toContain(
      TEST_CONFIG.neurocoreInternalSecret,
    );
  });
});
