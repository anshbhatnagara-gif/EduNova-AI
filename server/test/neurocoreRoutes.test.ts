// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import { createNeuroCoreClient } from '../services/neurocoreClient';
import { createPdfStore } from '../services/pdfStore';
import { createQuizHistoryStore } from '../services/quizHistoryStore';
import { createQuizSessionStore } from '../services/quizSessionStore';

const INTERNAL_SECRET = 'phase5a-shared-secret-never-leak';

function makeConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 3001,
    allowedOrigin: 'http://localhost:5173',
    groqApiKey: 'test-groq-key',
    geminiApiKey: 'test-gemini-key',
    groqModel: 'openai/gpt-oss-20b',
    geminiModel: 'gemini-3.5-flash-lite',
    neurocoreBaseUrl: 'http://127.0.0.1:8001',
    neurocoreInternalSecret: INTERNAL_SECRET,
    neurocoreTimeoutMs: 5000,
    ...overrides,
  };
}

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edunova-phase5a-'));

afterAll(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

function createTestVerifier() {
  return vi.fn(async (token: string) => {
    if (token === 'token-alice') {
      return { id: 'user-alice', email: 'alice@edunova.ai' };
    }
    if (token === 'token-bob') {
      return { id: 'user-bob', email: 'bob@edunova.ai' };
    }
    return null;
  });
}

describe('Phase 5A: Express Integration for All Five NeuroCore Endpoints', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('proxies all five authenticated capabilities to NeuroCore, validates responses, preserves requestId, and isolates per-user data', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      expect(headers.get('X-NeuroCore-Secret')).toBe(INTERNAL_SECRET);
      const reqId = headers.get('X-Request-Id');
      expect(reqId).toBeTruthy();

      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;

      if (url.endsWith('/internal/v1/math/solve')) { 
        return new Response(
          JSON.stringify({
            operation: 'solve',
            input_expression: body.expression,
            normalized_expression: '2*x + 3 = 11',
            result: '4',
            numeric_value: null,
            solutions: ['4'],
            variables: ['x'],
          }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'X-Request-Id': reqId!,
            },
          },
        );
      }

      if (url.endsWith('/internal/v1/quiz/score')) {
        return new Response(
          JSON.stringify({
            total_questions: 1,
            correct_count: 1,
            incorrect_count: 0,
            unanswered_count: 0,
            score_percentage: 100.0,
            accuracy_ratio: 1.0,
            question_grades: [
              {
                question_id: 'q-1',
                topic: 'Physics',
                user_answer: 'Ohm',
                correct_answer: 'Ohm',
                is_correct: true,
                is_unanswered: false,
              },
            ],
            topic_breakdown: [
              {
                topic: 'Physics',
                total: 1,
                correct: 1,
                incorrect: 0,
                unanswered: 0,
                accuracy_percentage: 100.0,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/internal/v1/study/analyze')) {
        const attempts = (body.attempts as Array<{ topic: string }>) ?? [];
        const hasAlgebra = attempts.some((a) => a.topic === 'Algebra');
        return new Response(
          JSON.stringify({
            total_attempts: attempts.length,
            overall_accuracy_percentage: hasAlgebra ? 40.0 : 0.0,
            average_score_percentage: hasAlgebra ? 40.0 : 0.0,
            average_duration_seconds: 120.0,
            trend_direction: 'insufficient_data',
            trend_delta_percentage: 0.0,
            strong_topics: [],
            moderate_topics: [],
            weak_topics: hasAlgebra
              ? [
                  {
                    topic: 'Algebra',
                    attempts_count: 1,
                    total_questions: 5,
                    total_correct: 2,
                    accuracy_percentage: 40.0,
                    average_score_percentage: 40.0,
                    status: 'weak',
                  },
                ]
              : [],
            recommendations: [
              {
                priority: 'high',
                category: hasAlgebra ? 'remediation' : 'getting-started',
                topic: hasAlgebra ? 'Algebra' : null,
                message: 'Study recommendation',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/internal/v1/flashcards/schedule')) {
        return new Response(
          JSON.stringify({
            card_id: body.card_id,
            quality: body.quality,
            repetitions: 3,
            interval_days: 15,
            ease_factor: 2.6,
            difficulty: body.difficulty,
            lapsed: false,
            mastery_status: 'reviewing',
            next_review_date: '2026-12-17T10:00:00+00:00',
            total_reviews: 1,
            average_quality: 5.0,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.endsWith('/internal/v1/retrieval/rank')) {
        return new Response(
          JSON.stringify({
            query: body.query,
            query_tokens: ['chloroplast', 'photosynthesis'],
            total_passages_indexed: 2,
            results: [
              {
                id: 'p2-c0',
                text: 'Chloroplasts perform photosynthesis.',
                page_number: 2,
                score: 1.85,
                matched_terms: ['chloroplast', 'photosynthesis'],
                metadata: { chunkIndex: 0 },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;

    const historyStore = createQuizHistoryStore({
      storageFilePath: path.join(tempDir, 'history.json'),
      enableSupabaseSync: false,
    });
    await historyStore.create('user-alice', {
      quizId: 'q-alice-1',
      topic: 'Algebra',
      questionFormat: 'Multiple Choice (MCQ)',
      difficulty: 'Foundational',
      language: 'en',
      totalQuestions: 5,
      correctCount: 2,
      incorrectCount: 3,
      unansweredCount: 0,
      scorePercentage: 40,
      durationSeconds: 120,
      performanceSummary: 'Practice Algebra',
      reviews: [],
    });

    const quizSessionStore = createQuizSessionStore();
    const quizSession = quizSessionStore.save({
      topic: 'Physics',
      sourceMaterial: '',
      questionFormat: 'Multiple Choice (MCQ)',
      difficulty: 'Foundational',
      language: 'en',
      questionCount: 1,
      questions: [
        {
          id: 'q-1',
          type: 'mcq',
          difficulty: 'Foundational',
          question: 'SI unit of resistance?',
          options: ['Ohm', 'Volt', 'Watt', 'Ampere'],
          correctAnswer: 'Ohm',
          explanation: 'Resistance is measured in Ohms.',
        },
      ],
      providerUsed: 'groq',
      primaryProvider: 'groq',
      fallbackUsed: false,
      routingReason: 'Test',
      model: 'openai/gpt-oss-20b',
    });

    const pdfStore = createPdfStore();
    const pdfDoc = pdfStore.save({
      fileName: 'bio.pdf',
      fileSizeBytes: 1024,
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: 'General introduction page.' },
        { pageNumber: 2, text: 'Chloroplasts perform photosynthesis.' },
      ],
      chunks: [
        { id: 'p1-c0', pageNumber: 1, chunkIndex: 0, text: 'General introduction page.' },
        { id: 'p2-c0', pageNumber: 2, chunkIndex: 0, text: 'Chloroplasts perform photosynthesis.' },
      ],
      totalCharacters: 64,
    });

    const app = createServerApp({
      engine: createDualAiEngine({ getConfig: () => makeConfig() }),
      neurocoreClient: createNeuroCoreClient({
        fetchFn: fetchMock,
        getConfig: () => makeConfig(),
      }),
      quizSessionStore,
      quizHistoryStore: historyStore,
      pdfStore,
      verifyAuthToken: createTestVerifier(),
      rateLimitPerMinute: 100,
    });

    // 1. Math solve + preserved X-Request-Id
    const mathRes = await request(app)
      .post('/api/math/solve')
      .set('Authorization', 'Bearer token-alice')
      .set('X-Request-Id', 'req-math-123')
      .send({ expression: '2x + 3 = 11', operation: 'solve', variable: 'x' });
    expect(mathRes.status).toBe(200);
    expect(mathRes.headers['x-request-id']).toBe('req-math-123');
    expect(mathRes.body.requestId).toBe('req-math-123');
    expect(mathRes.body.solutions).toEqual(['4']);

    // 2. Quiz score using stored quizSessionStore keys + timing-safe token
    const quizRes = await request(app)
      .post('/api/quiz/score')
      .set('Authorization', 'Bearer token-alice')
      .set('X-Request-Id', 'req-quiz-456')
      .send({
        quizId: quizSession.quizId,
        quizToken: quizSession.quizToken,
        answers: { 'q-1': 'Ohm' },
      });
    expect(quizRes.status).toBe(200);
    expect(quizRes.body.requestId).toBe('req-quiz-456');
    expect(quizRes.body.scorePercentage).toBe(100);
    expect(quizRes.body.topicBreakdown[0].topic).toBe('Physics');

    // Wrong quizToken rejected with 403
    const badQuizToken = await request(app)
      .post('/api/quiz/score')
      .set('Authorization', 'Bearer token-alice')
      .send({
        quizId: quizSession.quizId,
        quizToken: 'wrong-token',
        answers: { 'q-1': 'Ohm' },
      });
    expect(badQuizToken.status).toBe(403);

    // 3. Study analyze enforces user isolation (Alice sees Algebra; Bob sees 0 attempts)
    const aliceStudy = await request(app)
      .post('/api/study/analyze')
      .set('Authorization', 'Bearer token-alice')
      .send({});
    expect(aliceStudy.status).toBe(200);
    expect(aliceStudy.body.totalAttempts).toBe(1);
    expect(aliceStudy.body.weakTopics[0].topic).toBe('Algebra');

    const bobStudy = await request(app)
      .post('/api/study/analyze')
      .set('Authorization', 'Bearer token-bob')
      .send({});
    expect(bobStudy.status).toBe(200);
    expect(bobStudy.body.totalAttempts).toBe(0);

    // Cross-user study probe rejected with 403
    const probeStudy = await request(app)
      .post('/api/study/analyze')
      .set('Authorization', 'Bearer token-bob')
      .send({ userId: 'user-alice' });
    expect(probeStudy.status).toBe(403);

    // 4. Flashcard schedule
    const cardRes = await request(app)
      .post('/api/flashcards/schedule')
      .set('Authorization', 'Bearer token-alice')
      .send({
        cardId: 'card-42',
        quality: 5,
        repetitions: 2,
        intervalDays: 6,
        difficulty: 'medium',
      });
    expect(cardRes.status).toBe(200);
    expect(cardRes.body.cardId).toBe('card-42');
    expect(cardRes.body.intervalDays).toBe(15);
    expect(cardRes.body.masteryStatus).toBe('reviewing');

    // Cross-user flashcard schedule attempt rejected with 403
    const probeCard = await request(app)
      .post('/api/flashcards/schedule')
      .set('Authorization', 'Bearer token-bob')
      .send({ userId: 'user-alice', cardId: 'card-42', quality: 4 });
    expect(probeCard.status).toBe(403);

    // 5. PDF BM25 rank requires both auth JWT and document access token
    const pdfRankRes = await request(app)
      .post('/api/pdf/rank')
      .set('Authorization', 'Bearer token-alice')
      .set('x-pdf-access-token', pdfDoc.accessToken)
      .send({ documentId: pdfDoc.id, query: 'chloroplast photosynthesis', topK: 3 });
    expect(pdfRankRes.status).toBe(200);
    expect(pdfRankRes.body.documentId).toBe(pdfDoc.id);
    expect(pdfRankRes.body.results[0].id).toBe('p2-c0');

    const pdfWrongDocToken = await request(app)
      .post('/api/pdf/rank')
      .set('Authorization', 'Bearer token-alice')
      .set('x-pdf-access-token', 'wrong-doc-token')
      .send({ documentId: pdfDoc.id, query: 'chloroplast' });
    expect(pdfWrongDocToken.status).toBe(403);

    // Ensure secret never leaked in any response body
    for (const r of [mathRes, quizRes, aliceStudy, cardRes, pdfRankRes]) {
      expect(JSON.stringify(r.body)).not.toContain(INTERNAL_SECRET);
    }
  });

  it('blocks unauthenticated callers with HTTP 401 across all five Express NeuroCore routes', async () => {
    const app = createServerApp({
      engine: createDualAiEngine({ getConfig: () => makeConfig() }),
      verifyAuthToken: createTestVerifier(),
      rateLimitPerMinute: 100,
    });

    const checks = [
      request(app).post('/api/math/solve').send({ expression: '2+2' }),
      request(app).post('/api/quiz/score').send({ questions: [], answers: {} }),
      request(app).post('/api/study/analyze').send({}),
      request(app).post('/api/flashcards/schedule').send({ cardId: 'c1', quality: 4 }),
      request(app).post('/api/pdf/rank').send({ documentId: 'd1', query: 'abc' }),
    ];

    const results = await Promise.all(checks);
    for (const res of results) {
      expect(res.status).toBe(401);
    }
  });

  it('handles NeuroCore auth rejection (502), timeouts (504), unconfigured secrets (503), and malformed responses (502) safely', async () => {
    const appArgs = {
      engine: createDualAiEngine({ getConfig: () => makeConfig() }),
      verifyAuthToken: createTestVerifier(),
      rateLimitPerMinute: 100,
    };

    // Auth failed upstream -> 502 without leaking secret
    const authFailApp = createServerApp({
      ...appArgs,
      neurocoreClient: createNeuroCoreClient({
        getConfig: () => makeConfig(),
        fetchFn: vi.fn(async () => new Response('{"detail":"bad"}', { status: 401 })) as unknown as typeof fetch,
      }),
    });
    const authFailRes = await request(authFailApp)
      .post('/api/math/solve')
      .set('Authorization', 'Bearer token-alice')
      .send({ expression: '2+2', operation: 'evaluate' });
    expect(authFailRes.status).toBe(502);
    expect(authFailRes.body.error).toMatch(/rejected/i);
    expect(JSON.stringify(authFailRes.body)).not.toContain(INTERNAL_SECRET);

    // Timeout -> 504 Gateway Timeout
    const timeoutErr = Object.assign(new Error(`Timeout ${INTERNAL_SECRET}`), {
      name: 'TimeoutError',
    });
    const timeoutApp = createServerApp({
      ...appArgs,
      neurocoreClient: createNeuroCoreClient({
        getConfig: () => makeConfig({ neurocoreTimeoutMs: 500 }),
        fetchFn: vi.fn().mockRejectedValue(timeoutErr) as unknown as typeof fetch,
      }),
    });
    const timeoutRes = await request(timeoutApp)
      .post('/api/flashcards/schedule')
      .set('Authorization', 'Bearer token-alice')
      .send({ cardId: 'c1', quality: 4 });
    expect(timeoutRes.status).toBe(504);
    expect(timeoutRes.body.error).toMatch(/timed out/i);
    expect(JSON.stringify(timeoutRes.body)).not.toContain(INTERNAL_SECRET);

    // Missing config -> 503 Service Unavailable
    const unconfApp = createServerApp({
      ...appArgs,
      neurocoreClient: createNeuroCoreClient({
        getConfig: () => makeConfig({ neurocoreInternalSecret: '' }),
      }),
    });
    const unconfRes = await request(unconfApp)
      .post('/api/study/analyze')
      .set('Authorization', 'Bearer token-alice')
      .send({});
    expect(unconfRes.status).toBe(503);

    // Malformed / schema-invalid upstream JSON -> 502 Bad Gateway
    const malformedApp = createServerApp({
      ...appArgs,
      neurocoreClient: createNeuroCoreClient({
        getConfig: () => makeConfig(),
        fetchFn: vi.fn(
          async () =>
            new Response(JSON.stringify({ wrong: 'shape' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
        ) as unknown as typeof fetch,
      }),
    });
    const malformedRes = await request(malformedApp)
      .post('/api/quiz/score')
      .set('Authorization', 'Bearer token-alice')
      .send({
        questions: [
          {
            id: 'q1',
            question: 'Q?',
            options: ['A', 'B'],
            correctAnswer: 'A',
          },
        ],
        answers: { q1: 'A' },
      });
    expect(malformedRes.status).toBe(502);
    expect(malformedRes.body.error).toMatch(/schema validation/i);
  });

  it('rejects invalid request bodies with HTTP 400 before contacting NeuroCore', async () => {
    const fetchSpy = vi.fn();
    const app = createServerApp({
      engine: createDualAiEngine({ getConfig: () => makeConfig() }),
      neurocoreClient: createNeuroCoreClient({
        getConfig: () => makeConfig(),
        fetchFn: fetchSpy as unknown as typeof fetch,
      }),
      verifyAuthToken: createTestVerifier(),
      rateLimitPerMinute: 100,
    });

    const badRequests = [
      request(app)
        .post('/api/math/solve')
        .set('Authorization', 'Bearer token-alice')
        .send({ expression: '   ', operation: 'evaluate' }),
      request(app)
        .post('/api/math/solve')
        .set('Authorization', 'Bearer token-alice')
        .send({ expression: '2+2', operation: 'exec' }),
      request(app)
        .post('/api/flashcards/schedule')
        .set('Authorization', 'Bearer token-alice')
        .send({ cardId: 'c1', quality: 9 }),
      request(app)
        .post('/api/study/analyze')
        .set('Authorization', 'Bearer token-alice')
        .send({ weakThresholdPct: 99 }),
      request(app)
        .post('/api/quiz/score')
        .set('Authorization', 'Bearer token-alice')
        .send({ questions: [], answers: {} }),
    ];

    const responses = await Promise.all(badRequests);
    for (const res of responses) {
      expect(res.status).toBe(400);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
