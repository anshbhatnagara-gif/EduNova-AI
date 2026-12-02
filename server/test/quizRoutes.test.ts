// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import { createQuizHistoryStore } from '../services/quizHistoryStore';
import { createQuizSessionStore } from '../services/quizSessionStore';
import {
  QUIZ_DIFFICULTIES,
  QUIZ_FORMATS,
  QUIZ_QUESTION_COUNTS,
  type QuizLanguage,
} from '../types/quiz';

const TEST_CONFIG: ServerConfig = {
  port: 3001,
  allowedOrigin: 'http://localhost:5173',
  groqApiKey: 'test-groq-key',
  geminiApiKey: 'test-gemini-key',
  groqModel: 'openai/gpt-oss-20b',
  geminiModel: 'gemini-3.5-flash-lite',
};

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edunova-quiz-test-'));

afterAll(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

function buildMockQuestionsJson(
  count: number,
  format: (typeof QUIZ_FORMATS)[number],
  difficulty: (typeof QUIZ_DIFFICULTIES)[number],
  language: QuizLanguage,
) {
  const questions = Array.from({ length: count }, (_, idx) => {
    const isShort =
      format === 'Short Concept' || (format === 'Mixed' && idx % 3 === 2);

    if (isShort) {
      return {
        type: 'short',
        difficulty,
        question:
          language === 'hi'
            ? `लघु प्रश्न ${idx + 1}: क्लोरोप्लास्ट का मुख्य कार्य क्या है?`
            : `Short Question ${idx + 1}: Explain the role of ATP synthase.`,
        options: [],
        correctAnswer:
          language === 'hi'
            ? 'क्लोरोप्लास्ट प्रकाश ऊर्जा से ग्लूकोज बनाता है।'
            : 'ATP synthase phosphorylates ADP to ATP using a proton gradient.',
        explanation:
          language === 'hi'
            ? 'यह प्रकाश संश्लेषण का केंद्र है।'
            : 'Located across the inner mitochondrial membrane or thylakoid membrane.',
      };
    }

    return {
      type: 'mcq',
      difficulty,
      question:
        language === 'hi'
          ? `प्रश्न ${idx + 1}: कोशिका का पावरहाउस क्या है?`
          : `Question ${idx + 1}: What produces cellular ATP?`,
      options: ['Mitochondria', 'Ribosome', 'Golgi Apparatus', 'Lysosome'],
      correctAnswer: 'Mitochondria',
      explanation: 'Mitochondria carry out oxidative phosphorylation to form ATP.',
    };
  });

  return JSON.stringify({ questions });
}

describe('EduNova AI Quiz Backend Routes, AI Evaluation, Answer Concealment & User Isolation', () => {
  it('supports all formats, difficulties, languages, counts, Groq/Gemini routing, and conceals answers before submission', async () => {
    const geminiMock = vi.fn(async ({ message, systemPrompt, maxTokens }) => {
      const countMatch = message.match(/Question Count:\s*(\d+)/);
      const count = countMatch ? Number(countMatch[1]) : 5;
      const format = message.includes('Format: Short Concept')
        ? 'Short Concept'
        : message.includes('Format: Mixed')
          ? 'Mixed'
          : 'Multiple Choice (MCQ)';
      const difficulty = message.includes('Difficulty: Exam Challenge')
        ? 'Exam Challenge'
        : message.includes('Difficulty: Foundational')
          ? 'Foundational'
          : 'Intermediate';
      const language: QuizLanguage = systemPrompt.includes('Hindi') ? 'hi' : 'en';

      expect(maxTokens).toBeGreaterThanOrEqual(2200);
      return {
        text: buildMockQuestionsJson(count, format, difficulty, language),
        model: 'gemini-3.5-flash-lite',
      };
    });

    const groqMock = vi.fn(async ({ message, systemPrompt }) => {
      const countMatch = message.match(/Question Count:\s*(\d+)/);
      const count = countMatch ? Number(countMatch[1]) : 5;
      const language: QuizLanguage = systemPrompt.includes('Hindi') ? 'hi' : 'en';
      return {
        text: buildMockQuestionsJson(
          count,
          'Multiple Choice (MCQ)',
          'Foundational',
          language,
        ),
        model: 'openai/gpt-oss-20b',
      };
    });

    const engine = createDualAiEngine({
      callGroq: groqMock,
      callGemini: geminiMock,
      getConfig: () => TEST_CONFIG,
    });

    const app = createServerApp({
      engine,
      quizSessionStore: createQuizSessionStore(),
      quizHistoryStore: createQuizHistoryStore({
        storageFilePath: path.join(tempDir, 'all-combos-history.json'),
        enableSupabaseSync: false,
      }),
      rateLimitPerMinute: 100,
    });

    // Test every count (5, 10, 15, 20), format, difficulty, and both languages
    const matrix: Array<{
      format: (typeof QUIZ_FORMATS)[number];
      difficulty: (typeof QUIZ_DIFFICULTIES)[number];
      count: (typeof QUIZ_QUESTION_COUNTS)[number];
      language: QuizLanguage;
      expectedProvider: 'groq' | 'gemini';
    }> = [
      {
        format: 'Multiple Choice (MCQ)',
        difficulty: 'Foundational',
        count: 5,
        language: 'en',
        expectedProvider: 'groq',
      },
      {
        format: 'Short Concept',
        difficulty: 'Intermediate',
        count: 10,
        language: 'hi',
        expectedProvider: 'gemini',
      },
      {
        format: 'Mixed',
        difficulty: 'Exam Challenge',
        count: 15,
        language: 'en',
        expectedProvider: 'gemini',
      },
      {
        format: 'Mixed',
        difficulty: 'Intermediate',
        count: 20,
        language: 'hi',
        expectedProvider: 'gemini',
      },
    ];

    for (const testCase of matrix) {
      const res = await request(app).post('/api/quiz/generate').send({
        topic: 'Cellular Respiration',
        questionFormat: testCase.format,
        difficulty: testCase.difficulty,
        questionCount: testCase.count,
        language: testCase.language,
        provider: 'auto',
      });

      expect(res.status).toBe(200);
      expect(res.body.providerUsed).toBe(testCase.expectedProvider);
      expect(res.body.questions).toHaveLength(testCase.count);
      expect(res.body.quizId).toBeTruthy();
      expect(res.body.quizToken).toBeTruthy();

      // Security check: correct answers and explanations MUST NOT be exposed before submission
      for (const q of res.body.questions) {
        expect(q.correctAnswer).toBeUndefined();
        expect(q.explanation).toBeUndefined();
      }
    }
  });

  it('handles automatic AI fallback and validates bad quiz generation inputs cleanly', async () => {
    const geminiFail = vi.fn().mockRejectedValue(new Error('Gemini unavailable'));
    const groqSuccess = vi.fn().mockResolvedValue({
      text: buildMockQuestionsJson(
        5,
        'Multiple Choice (MCQ)',
        'Intermediate',
        'en',
      ),
      model: 'openai/gpt-oss-20b',
    });

    const engine = createDualAiEngine({
      callGroq: groqSuccess,
      callGemini: geminiFail,
      getConfig: () => TEST_CONFIG,
    });

    const app = createServerApp({
      engine,
      quizSessionStore: createQuizSessionStore(),
      quizHistoryStore: createQuizHistoryStore({
        storageFilePath: path.join(tempDir, 'fallback-history.json'),
        enableSupabaseSync: false,
      }),
      rateLimitPerMinute: 100,
    });

    const fallbackRes = await request(app).post('/api/quiz/generate').send({
      topic: 'Thermodynamics',
      sourceMaterial: 'Entropy increases in spontaneous irreversible processes.',
      questionFormat: 'Multiple Choice (MCQ)',
      difficulty: 'Intermediate',
      questionCount: 5,
      language: 'en',
      provider: 'gemini',
    });

    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.body.providerUsed).toBe('groq');
    expect(fallbackRes.body.fallbackUsed).toBe(true);
    expect(fallbackRes.body.fallbackReason).toMatch(/unavailable/i);

    expect(
      (await request(app).post('/api/quiz/generate').send({ topic: 'A' })).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/quiz/generate')
          .send({ topic: 'Physics', questionCount: 7 })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(app)
          .post('/api/quiz/generate')
          .send({ topic: 'Physics', sourceMaterial: 'z'.repeat(12_500) })
      ).status,
    ).toBe(400);
  });

  it('evaluates Mixed quizzes (deterministic MCQ + AI short-concept grading), scores accurately, and enforces user-isolated quiz history', async () => {
    const geminiMock = vi.fn(async ({ systemPrompt }) => {
      if (systemPrompt.includes('Quiz Grader')) {
        return {
          text: JSON.stringify({
            evaluations: [
              {
                questionId: 'q-3',
                isCorrect: true,
                feedback: 'Accurate explanation of proton-driven ATP synthesis.',
              },
            ],
          }),
          model: 'gemini-3.5-flash-lite',
        };
      }
      return {
        text: buildMockQuestionsJson(5, 'Mixed', 'Intermediate', 'en'),
        model: 'gemini-3.5-flash-lite',
      };
    });

    const engine = createDualAiEngine({
      callGemini: geminiMock,
      callGroq: geminiMock,
      getConfig: () => TEST_CONFIG,
    });

    const verifyAuthToken = vi.fn(async (token: string) => {
      if (token === 'token-alice') return { id: 'alice-1', email: 'alice@edunova.ai' };
      if (token === 'token-bob') return { id: 'bob-2', email: 'bob@edunova.ai' };
      return null;
    });

    const app = createServerApp({
      engine,
      quizSessionStore: createQuizSessionStore(),
      quizHistoryStore: createQuizHistoryStore({
        storageFilePath: path.join(tempDir, 'isolated-history.json'),
        enableSupabaseSync: false,
      }),
      verifyAuthToken,
      rateLimitPerMinute: 100,
    });

    const genRes = await request(app).post('/api/quiz/generate').send({
      topic: 'Bioenergetics',
      questionFormat: 'Mixed',
      difficulty: 'Intermediate',
      questionCount: 5,
      language: 'en',
      provider: 'gemini',
    });

    expect(genRes.status).toBe(200);
    const { quizId, quizToken } = genRes.body;

    // Invalid quizToken is rejected
    const badEval = await request(app).post('/api/quiz/evaluate').send({
      quizId,
      quizToken: 'wrong-token',
      answers: { 'q-1': 'Mitochondria' },
      durationSeconds: 30,
    });
    expect(badEval.status).toBe(403);

    // Submit 1 correct MCQ, 1 wrong MCQ, 1 short concept answer, 2 unanswered
    const evalRes = await request(app).post('/api/quiz/evaluate').send({
      quizId,
      quizToken,
      answers: {
        'q-1': 'Mitochondria',
        'q-2': 'Ribosome',
        'q-3': 'ATP synthase uses the proton gradient to phosphorylate ADP into ATP.',
      },
      durationSeconds: 75,
    });

    expect(evalRes.status).toBe(200);
    expect(evalRes.body.totalQuestions).toBe(5);
    expect(evalRes.body.correctCount).toBe(2);
    expect(evalRes.body.incorrectCount).toBe(1);
    expect(evalRes.body.unansweredCount).toBe(2);
    expect(evalRes.body.scorePercentage).toBe(40);
    expect(evalRes.body.durationSeconds).toBe(75);
    expect(evalRes.body.reviews[2].aiFeedback).toMatch(/proton-driven ATP/i);

    // History requires authentication
    expect((await request(app).get('/api/quiz/history')).status).toBe(401);

    // Alice saves her attempt
    const saveAlice = await request(app)
      .post('/api/quiz/history')
      .set('Authorization', 'Bearer token-alice')
      .send({
        quizId,
        topic: 'Bioenergetics',
        questionFormat: 'Mixed',
        difficulty: 'Intermediate',
        language: 'en',
        totalQuestions: evalRes.body.totalQuestions,
        correctCount: evalRes.body.correctCount,
        incorrectCount: evalRes.body.incorrectCount,
        unansweredCount: evalRes.body.unansweredCount,
        scorePercentage: evalRes.body.scorePercentage,
        durationSeconds: evalRes.body.durationSeconds,
        performanceSummary: evalRes.body.performanceSummary,
        reviews: evalRes.body.reviews,
      });

    expect(saveAlice.status).toBe(201);
    const attemptId = saveAlice.body.attempt.id as string;

    // Alice can read her history and attempt detail
    const aliceList = await request(app)
      .get('/api/quiz/history')
      .set('Authorization', 'Bearer token-alice');
    expect(aliceList.status).toBe(200);
    expect(aliceList.body.history).toHaveLength(1);

    const aliceGetOne = await request(app)
      .get(`/api/quiz/history/${attemptId}`)
      .set('Authorization', 'Bearer token-alice');
    expect(aliceGetOne.status).toBe(200);
    expect(aliceGetOne.body.attempt.id).toBe(attemptId);

    // Bob cannot read Alice's quiz history or attempt ID
    const bobList = await request(app)
      .get('/api/quiz/history')
      .set('Authorization', 'Bearer token-bob');
    expect(bobList.status).toBe(200);
    expect(bobList.body.history).toHaveLength(0);

    const bobGetAlice = await request(app)
      .get(`/api/quiz/history/${attemptId}`)
      .set('Authorization', 'Bearer token-bob');
    expect(bobGetAlice.status).toBe(404);
  });
});
