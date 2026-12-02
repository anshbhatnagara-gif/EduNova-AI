// @vitest-environment node
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import {
  createNeuroCoreClient,
  NeuroCoreClientError,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import { createPdfStore } from '../services/pdfStore';
import { createQuizSessionStore } from '../services/quizSessionStore';
import {
  defaultTriEngineRouter,
  detectMathIntent,
} from '../services/smartRouter';

const TEST_SECRET = 'tri-engine-internal-secret-do-not-leak';

const TEST_CONFIG: ServerConfig = {
  port: 3001,
  allowedOrigin: 'http://localhost:5173',
  groqApiKey: 'test-groq-key',
  geminiApiKey: 'test-gemini-key',
  groqModel: 'openai/gpt-oss-20b',
  geminiModel: 'gemini-3.5-flash-lite',
  neurocoreBaseUrl: 'http://127.0.0.1:8001',
  neurocoreInternalSecret: TEST_SECRET,
  neurocoreTimeoutMs: 5000,
};

function makeStubNeuroCore(overrides: Partial<NeuroCoreClient> = {}): NeuroCoreClient {
  return {
    getStatus: vi.fn(async () => ({
      status: 'connected' as const,
      engine: 'neurocore' as const,
      configured: true,
      reachable: true,
      authenticated: true,
      version: '0.1.0',
      capabilities: ['math-solve', 'quiz-score', 'study-analyze', 'retrieval-rank'],
    })),
    solveMath: vi.fn<NeuroCoreClient['solveMath']>(
      async ({ expression, operation = 'solve', variable = 'x' }) => ({
        operation,
        inputExpression: expression,
        normalizedExpression: expression,
        result: operation === 'solve' ? '4' : '14',
        numericValue: operation === 'evaluate' ? 14 : null,
        solutions: operation === 'solve' ? ['4'] : [],
        variables: operation === 'evaluate' ? [] : [variable],
        requestId: 'req-math-1',
      }),
    ),
    scoreQuiz: vi.fn<NeuroCoreClient['scoreQuiz']>(
      async ({ questions, answers }) => ({
        totalQuestions: questions.length,
        correctCount: questions.filter(
          (q) =>
            (answers[q.id] ?? '').trim().toLowerCase() ===
            q.correctAnswer.trim().toLowerCase(),
        ).length,
        incorrectCount: 0,
        unansweredCount: 0,
        scorePercentage: 100,
        accuracyRatio: 1,
        questionGrades: questions.map((q) => ({
          questionId: q.id,
          topic: q.topic ?? 'General',
          userAnswer: answers[q.id] ?? '',
          correctAnswer: q.correctAnswer,
          isCorrect:
            (answers[q.id] ?? '').trim().toLowerCase() ===
            q.correctAnswer.trim().toLowerCase(),
          isUnanswered: !(answers[q.id] ?? '').trim(),
        })),
        topicBreakdown: [
          {
            topic: questions[0]?.topic ?? 'General',
            total: questions.length,
            correct: questions.length,
            incorrect: 0,
            unanswered: 0,
            accuracyPercentage: 100,
          },
        ],
        requestId: 'req-quiz-1',
      }),
    ),
    analyzeStudy: vi.fn(async () => ({
      totalAttempts: 2,
      overallAccuracyPercentage: 55,
      averageScorePercentage: 55,
      averageDurationSeconds: 100,
      trendDirection: 'improving' as const,
      trendDeltaPercentage: 15,
      strongTopics: [],
      moderateTopics: [],
      weakTopics: [
        {
          topic: 'Linear Algebra',
          attemptsCount: 2,
          totalQuestions: 10,
          totalCorrect: 5,
          accuracyPercentage: 50,
          averageScorePercentage: 50,
          status: 'weak' as const,
        },
      ],
      recommendations: [
        {
          priority: 'high' as const,
          category: 'remediation',
          topic: 'Linear Algebra',
          message: 'Practice eigenvalue decompositions.',
        },
      ],
      requestId: 'req-study-1',
    })),
    scheduleFlashcard: vi.fn(async ({ cardId, quality }) => ({
      cardId,
      quality,
      repetitions: 1,
      intervalDays: 1,
      easeFactor: 2.5,
      difficulty: 'medium' as const,
      lapsed: false,
      masteryStatus: 'learning' as const,
      nextReviewDate: '2026-12-03T00:00:00Z',
      totalReviews: 1,
      averageQuality: quality,
      requestId: 'req-card-1',
    })),
    rankRetrieval: vi.fn(async ({ query, passages }) => ({
      query,
      queryTokens: ['mitochondria', 'atp'],
      totalPassagesIndexed: passages.length,
      results: [
        {
          id: passages[passages.length - 1].id,
          text: passages[passages.length - 1].text,
          pageNumber: passages[passages.length - 1].pageNumber ?? 2,
          score: 2.4,
          matchedTerms: ['mitochondria', 'atp'],
          metadata: {},
        },
      ],
      requestId: 'req-bm25-1',
    })),
    analyzeCode: vi.fn(),
    estimateCodeComplexity: vi.fn(),
    generateCodeTestCases: vi.fn(),
    ...overrides,
  };
}

describe('Phase 5B: Tri-Engine Architecture, Smart Routing & Hybrid Workflows', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('routes math cleanly to NeuroCore, simple chat to Groq, complex/coding to Gemini, and supports explicit selection', () => {
    expect(detectMathIntent('What is gravity?')).toBeUndefined();
    expect(detectMathIntent('Explain osmosis simply')).toBeUndefined();

    const mathRoute = defaultTriEngineRouter.route({
      provider: 'auto',
      taskType: 'chat',
      mode: 'Concept Tutor',
      message: 'solve 2x + 3 = 11',
    });
    expect(mathRoute.primary).toBe('neurocore');
    expect(mathRoute.hybridMode).toBe(false);

    const hybridMathRoute = defaultTriEngineRouter.route({
      provider: 'auto',
      taskType: 'chat',
      mode: 'Concept Tutor',
      message: 'solve 2x + 3 = 11 and explain step by step',
    });
    expect(hybridMathRoute.primary).toBe('neurocore');
    expect(hybridMathRoute.hybridMode).toBe(true);

    const fastRoute = defaultTriEngineRouter.route({
      provider: 'auto',
      taskType: 'chat',
      mode: 'Concept Tutor',
      message: 'What is Newton first law?',
    });
    expect(fastRoute.primary).toBe('groq');

    const complexRoute = defaultTriEngineRouter.route({
      provider: 'auto',
      taskType: 'coding',
      mode: 'Concept Tutor',
      message: 'Explain merge sort',
    });
    expect(complexRoute.primary).toBe('gemini');

    const explicitNeuro = defaultTriEngineRouter.route({
      provider: 'neurocore',
      taskType: 'math',
      mode: 'Concept Tutor',
      message: '2 + 3 * sqrt(16)',
    });
    expect(explicitNeuro.primary).toBe('neurocore');
    expect(explicitNeuro.fallbackChain).toEqual(['neurocore', 'gemini', 'groq']);
  });

  it('never sends standalone deterministic math queries to Groq/Gemini when NeuroCore succeeds', async () => {
    const callGroq = vi.fn();
    const callGemini = vi.fn();
    const neurocore = makeStubNeuroCore();

    const engine = createDualAiEngine({
      callGroq,
      callGemini,
      neurocoreClient: neurocore,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine, neurocoreClient: neurocore });

    const res = await request(app).post('/api/ai/chat').send({
      message: 'solve 2x + 3 = 11',
      provider: 'auto',
      mode: 'Concept Tutor',
    });

    expect(res.status).toBe(200);
    expect(neurocore.solveMath).toHaveBeenCalledTimes(1);
    expect(callGroq).not.toHaveBeenCalled();
    expect(callGemini).not.toHaveBeenCalled();
    expect(res.body.providerUsed).toBe('neurocore');
    expect(res.body.hybridUsed).toBe(false);
    expect(res.body.reply).toContain('4');
  });

  it('executes Hybrid Math (NeuroCore solves -> Gemini explains step-by-step)', async () => {
    const callGroq = vi.fn();
    const callGemini = vi.fn(async ({ message }) => {
      expect(message).toContain('Verified Result: 4');
      return {
        text: 'Step 1: Subtract 3 -> 2x = 8. Step 2: Divide by 2 -> x = 4.',
        model: 'gemini-3.5-flash-lite',
      };
    });
    const neurocore = makeStubNeuroCore();

    const engine = createDualAiEngine({
      callGroq,
      callGemini,
      neurocoreClient: neurocore,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({ engine, neurocoreClient: neurocore });

    const chatRes = await request(app).post('/api/ai/chat').send({
      message: 'solve 2x + 3 = 11 and explain step by step',
      provider: 'auto',
    });

    expect(chatRes.status).toBe(200);
    expect(neurocore.solveMath).toHaveBeenCalledTimes(1);
    expect(callGemini).toHaveBeenCalledTimes(1);
    expect(chatRes.body.providerUsed).toBe('neurocore');
    expect(chatRes.body.hybridUsed).toBe(true);
    expect(chatRes.body.enginesInvolved).toEqual(['neurocore', 'gemini']);
    expect(chatRes.body.reply).toContain('4');
    expect(chatRes.body.reply).toContain('Subtract 3');

    // Also verify POST /api/math/solve with explain: true hybrid option
    const mathApiRes = await request(createServerApp({
      engine,
      neurocoreClient: neurocore,
      verifyAuthToken: async () => ({ id: 'alice', email: 'alice@edunova.ai' }),
    }))
      .post('/api/math/solve')
      .set('Authorization', 'Bearer ok')
      .send({ expression: '2x + 3 = 11', operation: 'solve', explain: true });

    expect(mathApiRes.status).toBe(200);
    expect(mathApiRes.body.hybridUsed).toBe(true);
    expect(mathApiRes.body.explanation).toContain('Subtract 3');
  });

  it('executes Hybrid PDF (BM25 retrieval -> Gemini) and falls back cleanly when NeuroCore is offline', async () => {
    const callGemini = vi.fn(async ({ message }) => {
      expect(message).toContain('Mitochondria synthesize ATP');
      return {
        text: 'Mitochondria synthesize ATP [Page 2].',
        model: 'gemini-3.5-flash-lite',
      };
    });

    const pdfStore = createPdfStore();
    const doc = pdfStore.save({
      fileName: 'cells.pdf',
      fileSizeBytes: 500,
      pageCount: 2,
      pages: [
        { pageNumber: 1, text: 'Nucleus stores DNA.' },
        { pageNumber: 2, text: 'Mitochondria synthesize ATP.' },
      ],
      chunks: [
        { id: 'p1-c0', pageNumber: 1, chunkIndex: 0, text: 'Nucleus stores DNA.' },
        { id: 'p2-c0', pageNumber: 2, chunkIndex: 0, text: 'Mitochondria synthesize ATP.' },
      ],
      totalCharacters: 47,
    });

    const neurocore = makeStubNeuroCore();
    const engine = createDualAiEngine({
      callGemini,
      neurocoreClient: neurocore,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({
      engine,
      pdfStore,
      neurocoreClient: neurocore,
      rateLimitPerMinute: 100,
    });

    const hybridPdf = await request(app)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'Which organelle makes ATP?',
        history: [],
        provider: 'auto',
        language: 'en',
      });

    expect(hybridPdf.status).toBe(200);
    expect(neurocore.rankRetrieval).toHaveBeenCalledTimes(1);
    expect(hybridPdf.body.hybridUsed).toBe(true);
    expect(hybridPdf.body.enginesInvolved).toEqual(['neurocore', 'gemini']);

    // Offline NeuroCore -> automatic fallback to TS chunker; PDF chat still returns 200
    const offlineNeuro = makeStubNeuroCore({
      rankRetrieval: vi.fn().mockRejectedValue(
        new NeuroCoreClientError({
          message: 'offline',
          code: 'UNAVAILABLE',
          httpStatus: 502,
        }),
      ),
    });
    const fallbackApp = createServerApp({
      engine: createDualAiEngine({
        callGemini,
        neurocoreClient: offlineNeuro,
        getConfig: () => TEST_CONFIG,
      }),
      pdfStore,
      neurocoreClient: offlineNeuro,
      rateLimitPerMinute: 100,
    });

    const fallbackRes = await request(fallbackApp)
      .post('/api/pdf/chat')
      .set('x-pdf-access-token', doc.accessToken)
      .send({
        documentId: doc.id,
        question: 'Which organelle makes ATP?',
        history: [],
        provider: 'auto',
        language: 'en',
      });
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.reply).toContain('[Page 2]');
  });

  it('executes Hybrid Quiz scoring and Hybrid Study explanations', async () => {
    const neurocore = makeStubNeuroCore();
    const callGroq = vi.fn().mockResolvedValue({
      text: 'Focus on eigenvalues next session!',
      model: 'openai/gpt-oss-20b',
    });

    const quizSessionStore = createQuizSessionStore();
    const qs = quizSessionStore.save({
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
          question: 'Unit of power?',
          options: ['Watt', 'Newton', 'Ohm', 'Volt'],
          correctAnswer: 'Watt',
          explanation: 'Watt is power.',
        },
      ],
      providerUsed: 'groq',
      primaryProvider: 'groq',
      fallbackUsed: false,
      routingReason: 'quiz',
      model: 'openai/gpt-oss-20b',
    });

    const engine = createDualAiEngine({
      callGroq,
      callGemini: callGroq,
      neurocoreClient: neurocore,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({
      engine,
      quizSessionStore,
      neurocoreClient: neurocore,
      verifyAuthToken: async () => ({ id: 'alice', email: 'alice@edunova.ai' }),
      rateLimitPerMinute: 100,
    });

    const evalRes = await request(app).post('/api/quiz/evaluate').send({
      quizId: qs.quizId,
      quizToken: qs.quizToken,
      answers: { 'q-1': 'Watt' },
      durationSeconds: 20,
    });
    expect(evalRes.status).toBe(200);
    expect(neurocore.scoreQuiz).toHaveBeenCalledTimes(1);
    expect(evalRes.body.scorePercentage).toBe(100);
    expect(evalRes.body.evaluationProviderUsed).toBe('neurocore');

    const studyRes = await request(app)
      .post('/api/study/analyze')
      .set('Authorization', 'Bearer ok')
      .send({ explain: true });
    expect(studyRes.status).toBe(200);
    expect(neurocore.analyzeStudy).toHaveBeenCalledTimes(1);
    expect(studyRes.body.hybridUsed).toBe(true);
    expect(studyRes.body.aiCoachSummary).toContain('eigenvalues');
  });

  it('falls back safely without infinite loops when NeuroCore is unavailable or returns malformed responses', async () => {
    const callGemini = vi.fn().mockRejectedValue(new Error('Gemini busy'));
    const callGroq = vi.fn().mockResolvedValue({
      text: 'x equals 4 (Groq fallback).',
      model: 'openai/gpt-oss-20b',
    });

    const malformedClient = createNeuroCoreClient({
      getConfig: () => TEST_CONFIG,
      fetchFn: vi.fn(
        async () =>
          new Response('not-valid-json', {
            status: 200,
            headers: { 'Content-Type': 'text/plain' },
          }),
      ) as unknown as typeof fetch,
    });

    const engine = createDualAiEngine({
      callGroq,
      callGemini,
      neurocoreClient: malformedClient,
      getConfig: () => TEST_CONFIG,
    });
    const app = createServerApp({
      engine,
      neurocoreClient: malformedClient,
      rateLimitPerMinute: 100,
    });

    // NeuroCore fails with malformed JSON -> Gemini fails -> Groq succeeds (max 1 attempt each)
    const res = await request(app).post('/api/ai/chat').send({
      message: 'solve 2x + 3 = 11',
      provider: 'auto',
    });

    expect(res.status).toBe(200);
    expect(callGemini).toHaveBeenCalledTimes(1);
    expect(callGroq).toHaveBeenCalledTimes(1);
    expect(res.body.primaryProvider).toBe('neurocore');
    expect(res.body.providerUsed).toBe('groq');
    expect(res.body.fallbackUsed).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain(TEST_SECRET);

    // Health endpoint reflects tri-engine architecture
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.triEngine.architecture).toBe('tri-engine');
    expect(healthRes.body.triEngine.router).toBe('TriEngineRouter');
  });
});
