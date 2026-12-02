// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createServerApp } from '../app';
import type { ServerConfig } from '../config/env';
import { createDualAiEngine } from '../services/dualAiEngine';
import {
  NeuroCoreClientError,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import { parseGeneratedQuizJson } from '../services/quizAiService';
import { createQuizHistoryStore } from '../services/quizHistoryStore';
import { createQuizSessionStore } from '../services/quizSessionStore';

const TEST_CONFIG: ServerConfig = {
  port: 3001,
  allowedOrigin: 'http://localhost:5173',
  groqApiKey: 'test-groq-key',
  geminiApiKey: 'test-gemini-key',
  groqModel: 'openai/gpt-oss-20b',
  geminiModel: 'gemini-3.5-flash-lite',
  neurocoreBaseUrl: 'http://127.0.0.1:8001',
  neurocoreInternalSecret: 'phase5d-internal-secret-value',
  neurocoreTimeoutMs: 5000,
};

const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'edunova-phase5d-'));

afterAll(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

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
      capabilities: ['quiz-score', 'study-analyze'],
    })),
    solveMath: vi.fn(),
    scoreQuiz: vi.fn<NeuroCoreClient['scoreQuiz']>(
      async ({ questions, answers }) => {
        let correctCount = 0;
        let incorrectCount = 0;
        let unansweredCount = 0;

        const questionGrades = questions.map((q) => {
          const userAnswer = (answers[q.id] ?? '').trim();
          const isUnanswered = !userAnswer;
          if (isUnanswered) {
            unansweredCount += 1;
            return {
              questionId: q.id,
              topic: q.topic ?? 'General',
              userAnswer: '',
              correctAnswer: q.correctAnswer,
              isCorrect: false,
              isUnanswered: true,
            };
          }
          const isCorrect =
            userAnswer.toLowerCase() === q.correctAnswer.trim().toLowerCase();
          if (isCorrect) correctCount += 1;
          else incorrectCount += 1;
          return {
            questionId: q.id,
            topic: q.topic ?? 'General',
            userAnswer,
            correctAnswer: q.correctAnswer,
            isCorrect,
            isUnanswered: false,
          };
        });

        const total = questions.length;
        const accuracyRatio = total ? correctCount / total : 0;
        return {
          totalQuestions: total,
          correctCount,
          incorrectCount,
          unansweredCount,
          scorePercentage: Math.round(accuracyRatio * 100),
          accuracyRatio,
          questionGrades,
          topicBreakdown: [
            {
              topic: questions[0]?.topic ?? 'General',
              total,
              correct: correctCount,
              incorrect: incorrectCount,
              unanswered: unansweredCount,
              accuracyPercentage: Math.round(accuracyRatio * 100),
            },
          ],
          requestId: 'req-nc-quiz-5d',
        };
      },
    ),
    analyzeStudy: vi.fn<NeuroCoreClient['analyzeStudy']>(
      async ({ attempts }) => {
        if (attempts.length === 0) {
          return {
            totalAttempts: 0,
            overallAccuracyPercentage: 0,
            averageScorePercentage: 0,
            averageDurationSeconds: 0,
            trendDirection: 'insufficient_data' as const,
            trendDeltaPercentage: 0,
            strongTopics: [],
            moderateTopics: [],
            weakTopics: [],
            recommendations: [
              {
                priority: 'medium' as const,
                category: 'getting-started',
                topic: null,
                message: 'Complete a quiz first.',
              },
            ],
            requestId: 'req-study-empty',
          };
        }

        const topicBuckets = new Map<
          string,
          { label: string; totalQ: number; totalCorrect: number; count: number }
        >();
        for (const a of attempts) {
          const key = a.topic.trim().toLowerCase();
          const cur = topicBuckets.get(key) ?? {
            label: a.topic.trim(),
            totalQ: 0,
            totalCorrect: 0,
            count: 0,
          };
          cur.totalQ += a.totalQuestions;
          cur.totalCorrect += a.correctCount;
          cur.count += 1;
          topicBuckets.set(key, cur);
        }

        const weakTopics = [];
        const strongTopics = [];
        const moderateTopics = [];

        for (const b of topicBuckets.values()) {
          const acc = Math.round((b.totalCorrect / b.totalQ) * 10000) / 100;
          const status: 'weak' | 'moderate' | 'strong' =
            acc < 60 ? 'weak' : acc >= 80 ? 'strong' : 'moderate';
          const perf = {
            topic: b.label,
            attemptsCount: b.count,
            totalQuestions: b.totalQ,
            totalCorrect: b.totalCorrect,
            accuracyPercentage: acc,
            averageScorePercentage: acc,
            status,
          };
          if (status === 'weak') weakTopics.push(perf);
          else if (status === 'strong') strongTopics.push(perf);
          else moderateTopics.push(perf);
        }

        const sumQ = attempts.reduce((s, a) => s + a.totalQuestions, 0);
        const sumC = attempts.reduce((s, a) => s + a.correctCount, 0);
        const overallAcc = sumQ ? Math.round((sumC / sumQ) * 10000) / 100 : 0;

        return {
          totalAttempts: attempts.length,
          overallAccuracyPercentage: overallAcc,
          averageScorePercentage: overallAcc,
          averageDurationSeconds: 60,
          trendDirection: 'improving' as const,
          trendDeltaPercentage: 15,
          strongTopics,
          moderateTopics,
          weakTopics,
          recommendations: weakTopics.map((w) => ({
            priority: 'high' as const,
            category: 'remediation',
            topic: w.topic,
            message: `Focus revision on ${w.topic} (${w.accuracyPercentage}% accuracy).`,
          })),
          requestId: 'req-study-5d',
        };
      },
    ),
    scheduleFlashcard: vi.fn(),
    rankRetrieval: vi.fn(),
    analyzeCode: vi.fn(),
    estimateCodeComplexity: vi.fn(),
    generateCodeTestCases: vi.fn(),
    ...overrides,
  };
}

describe('Phase 5D: Advanced Quiz Intelligence Integration', () => {
  it('routes fast MCQ to Groq and Exam Challenge/Short/Mixed to Gemini, while rejecting malformed AI JSON & duplicates', async () => {
    const callGroq = vi.fn(async ({ message }) => {
      if (message.includes('Do NOT repeat')) {
        expect(message).toContain('Old repeated question?');
      }
      return {
        text: JSON.stringify({
          questions: [
            {
              type: 'mcq',
              difficulty: 'Foundational',
              question: 'What is the SI unit of electrical resistance?',
              options: ['Ohm', 'Watt', 'Volt', 'Tesla'],
              correctAnswer: 'Ohm',
              explanation: 'Resistance is measured in Ohms.',
            },
            // Duplicate question prompt must be filtered out
            {
              type: 'mcq',
              difficulty: 'Foundational',
              question: 'What is the SI unit of electrical resistance?',
              options: ['Ohm', 'Watt', 'Volt', 'Tesla'],
              correctAnswer: 'Ohm',
              explanation: 'Duplicate item.',
            },
            // Duplicate options (< 4 unique) must be skipped
            {
              type: 'mcq',
              difficulty: 'Foundational',
              question: 'Invalid duplicate option prompt here?',
              options: ['Same', 'Same', 'Other', 'Fourth'],
              correctAnswer: 'Same',
              explanation: 'Bad.',
            },
          ],
        }),
        model: 'openai/gpt-oss-20b',
      };
    });

    const callGemini = vi.fn(async () => ({
      text: JSON.stringify({
        questions: [
          {
            type: 'short',
            difficulty: 'Exam Challenge',
            question: 'Derive the equivalent resistance for resistors in parallel.',
            options: [],
            correctAnswer: '1/Req equals the sum of reciprocals 1/R1 + 1/R2 + ...',
            explanation: 'Voltage across parallel branches is identical.',
          },
        ],
      }),
      model: 'gemini-3.5-flash-lite',
    }));

    const neurocore = makeNeuroCoreStub();
    const app = createServerApp({
      engine: createDualAiEngine({
        callGroq,
        callGemini,
        neurocoreClient: neurocore,
        getConfig: () => TEST_CONFIG,
      }),
      neurocoreClient: neurocore,
      quizSessionStore: createQuizSessionStore(),
      quizHistoryStore: createQuizHistoryStore({
        storageFilePath: path.join(tempDir, 'gen-history.json'),
        enableSupabaseSync: false,
      }),
      rateLimitPerMinute: 100,
    });

    // Fast Foundational MCQ -> Groq primary, answer concealed, duplicates/bad options filtered
    const groqRes = await request(app).post('/api/quiz/generate').send({
      topic: 'Electric Circuits',
      questionFormat: 'Multiple Choice (MCQ)',
      difficulty: 'Foundational',
      questionCount: 5,
      language: 'en',
      avoidQuestions: ['Old repeated question?'],
    });
    expect(groqRes.status).toBe(200);
    expect(groqRes.body.providerUsed).toBe('groq');
    expect(groqRes.body.questions).toHaveLength(1);
    expect(groqRes.body.questions[0].correctAnswer).toBeUndefined();

    // Exam Challenge -> Gemini primary
    const geminiRes = await request(app).post('/api/quiz/generate').send({
      topic: 'Electric Circuits',
      questionFormat: 'Short Concept',
      difficulty: 'Exam Challenge',
      questionCount: 5,
      language: 'en',
    });
    expect(geminiRes.status).toBe(200);
    expect(geminiRes.body.providerUsed).toBe('gemini');
    expect(geminiRes.body.questions[0].type).toBe('short');

    // Malformed AI generation JSON rejection check
    expect(() =>
      parseGeneratedQuizJson('{not valid json!!!', {
        questionFormat: 'Multiple Choice (MCQ)',
        defaultDifficulty: 'Foundational',
        questionCount: 5,
      }),
    ).toThrow(/valid structured quiz json|malformed json/i);
    expect(() =>
      parseGeneratedQuizJson('{"questions": [broken json}', {
        questionFormat: 'Multiple Choice (MCQ)',
        defaultDifficulty: 'Foundational',
        questionCount: 5,
      }),
    ).toThrow(/malformed json/i);
  });

  it('scores MCQs via NeuroCore, evaluates short answers with marks/missingConcepts/modelAnswer, and blocks duplicate submissions', async () => {
    const neurocore = makeNeuroCoreStub();

    const callGemini = vi.fn(async ({ systemPrompt }) => {
      if (systemPrompt.includes('Quiz Grader')) {
        return {
          text: JSON.stringify({
            evaluations: [
              {
                questionId: 'q-2',
                marks: 8,
                isCorrect: true,
                feedback: 'Strong explanation of proton gradient and ATP synthase.',
                missingConcepts: ['Mention F0F1 subunits briefly'],
              },
            ],
          }),
          model: 'gemini-3.5-flash-lite',
        };
      }
      return {
        text: JSON.stringify({
          questions: [
            {
              type: 'mcq',
              difficulty: 'Intermediate',
              question: 'Where does oxidative phosphorylation occur?',
              options: ['Mitochondria', 'Ribosome', 'Vacuole', 'Golgi'],
              correctAnswer: 'Mitochondria',
              explanation: 'Mitochondria house the electron transport chain.',
            },
            {
              type: 'short',
              difficulty: 'Intermediate',
              question: 'Explain chemiosmotic coupling in ATP synthesis.',
              options: [],
              correctAnswer:
                'Proton electrochemical gradient across inner mitochondrial membrane drives ATP synthase.',
              explanation: 'Protons flow back through ATP synthase to phosphorylate ADP.',
            },
            {
              type: 'short',
              difficulty: 'Intermediate',
              question: 'Define substrate-level phosphorylation.',
              options: [],
              correctAnswer: 'Direct phosphate transfer from substrate to ADP forming ATP.',
              explanation: 'Occurs in glycolysis without oxygen.',
            },
          ],
        }),
        model: 'gemini-3.5-flash-lite',
      };
    });

    const app = createServerApp({
      engine: createDualAiEngine({
        callGemini,
        callGroq: callGemini,
        neurocoreClient: neurocore,
        getConfig: () => TEST_CONFIG,
      }),
      neurocoreClient: neurocore,
      quizSessionStore: createQuizSessionStore(),
      quizHistoryStore: createQuizHistoryStore({
        storageFilePath: path.join(tempDir, 'eval-history.json'),
        enableSupabaseSync: false,
      }),
      rateLimitPerMinute: 100,
    });

    const genRes = await request(app).post('/api/quiz/generate').send({
      topic: 'Bioenergetics',
      questionFormat: 'Mixed',
      difficulty: 'Intermediate',
      questionCount: 5,
      language: 'en',
    });
    expect(genRes.status).toBe(200);
    const { quizId, quizToken } = genRes.body;

    // Invalid token -> 403
    const invalidTokenRes = await request(app).post('/api/quiz/evaluate').send({
      quizId,
      quizToken: 'tampered-token',
      answers: { 'q-1': 'Mitochondria' },
    });
    expect(invalidTokenRes.status).toBe(403);

    // Valid submission: q-1 correct MCQ (NeuroCore), q-2 solid short answer, q-3 trivial "idk" short answer
    const evalRes = await request(app).post('/api/quiz/evaluate').send({
      quizId,
      quizToken,
      answers: {
        'q-1': 'Mitochondria',
        'q-2': 'Proton gradient drives ATP synthase across inner membrane.',
        'q-3': 'idk',
      },
      durationSeconds: 95,
    });

    expect(evalRes.status).toBe(200);
    expect(neurocore.scoreQuiz).toHaveBeenCalledTimes(1);
    expect(evalRes.body.mcqScoringEngine).toBe('neurocore');
    expect(evalRes.body.correctCount).toBe(2);
    expect(evalRes.body.incorrectCount).toBe(1);
    expect(evalRes.body.scorePercentage).toBe(67);

    // Short answer structured rubric output checks
    expect(evalRes.body.reviews[1].marks).toBe(8);
    expect(evalRes.body.reviews[1].maxMarks).toBe(10);
    expect(evalRes.body.reviews[1].missingConcepts).toEqual([
      'Mention F0F1 subunits briefly',
    ]);
    expect(evalRes.body.reviews[1].modelAnswer).toContain('Proton electrochemical gradient');

    // Trivial "idk" answer handled safely without LLM hallucination -> 0 marks + missingConcepts
    expect(evalRes.body.reviews[2].marks).toBe(0);
    expect(evalRes.body.reviews[2].isCorrect).toBe(false);
    expect(evalRes.body.reviews[2].missingConcepts.length).toBeGreaterThan(0);

    // Duplicate submission with SAME quizId/quizToken MUST fail with 409 Conflict
    const duplicateEval = await request(app).post('/api/quiz/evaluate').send({
      quizId,
      quizToken,
      answers: { 'q-1': 'Mitochondria' },
      durationSeconds: 10,
    });
    expect(duplicateEval.status).toBe(409);

    // Genuine retake issues a fresh quizId and quizToken
    const retakeRes = await request(app).post('/api/quiz/retake').send({
      quizId,
      quizToken,
    });
    expect(retakeRes.status).toBe(200);
    expect(retakeRes.body.quizId).not.toBe(quizId);
    expect(retakeRes.body.quizToken).not.toBe(quizToken);
    expect(retakeRes.body.questions[0].correctAnswer).toBeUndefined();
  });

  it('handles Hindi quizzes, malformed AI evaluator fallback, and NeuroCore unavailable fallback cleanly', async () => {
    const offlineNeuro = makeNeuroCoreStub({
      scoreQuiz: vi.fn().mockRejectedValue(
        new NeuroCoreClientError({
          message: 'Connection refused',
          code: 'UNAVAILABLE',
          httpStatus: 502,
        }),
      ),
      analyzeStudy: vi.fn().mockRejectedValue(
        new NeuroCoreClientError({
          message: 'Connection refused',
          code: 'UNAVAILABLE',
          httpStatus: 502,
        }),
      ),
    });

    const callGemini = vi.fn(async ({ systemPrompt }) => {
      if (systemPrompt.includes('Quiz Grader')) {
        // Deliberately return malformed non-JSON to verify safe deterministic rubric fallback
        return {
          text: 'INVALID NON-JSON RESPONSE FROM AI',
          model: 'gemini-3.5-flash-lite',
        };
      }
      return {
        text: JSON.stringify({
          questions: [
            {
              type: 'mcq',
              difficulty: 'Foundational',
              question: 'कोशिका का ऊर्जा केंद्र कौन-सा अंगक है?',
              options: ['माइटोकॉन्ड्रिया', 'राइबोसोम', 'लाइसोसोम', 'केंद्रक'],
              correctAnswer: 'माइटोकॉन्ड्रिया',
              explanation: 'माइटोकॉन्ड्रिया में ATP ऊर्जा का निर्माण होता है।',
            },
            {
              type: 'short',
              difficulty: 'Intermediate',
              question: 'क्लोरोप्लास्ट का कार्य लिखिए।',
              options: [],
              correctAnswer: 'क्लोरोप्लास्ट प्रकाश संश्लेषण द्वारा ग्लूकोज बनाता है।',
              explanation: 'इसमें क्लोरोफिल होता है।',
            },
          ],
        }),
        model: 'gemini-3.5-flash-lite',
      };
    });

    const verifyAuthToken = vi.fn(async (t: string) =>
      t === 'alice-jwt' ? { id: 'alice', email: 'alice@edunova.ai' } : null,
    );

    const app = createServerApp({
      engine: createDualAiEngine({
        callGemini,
        callGroq: callGemini,
        neurocoreClient: offlineNeuro,
        getConfig: () => TEST_CONFIG,
      }),
      neurocoreClient: offlineNeuro,
      quizSessionStore: createQuizSessionStore(),
      quizHistoryStore: createQuizHistoryStore({
        storageFilePath: path.join(tempDir, 'hi-fallback-history.json'),
        enableSupabaseSync: false,
      }),
      verifyAuthToken,
      rateLimitPerMinute: 100,
    });

    const genRes = await request(app).post('/api/quiz/generate').send({
      topic: 'कोशिका जीवविज्ञान',
      questionFormat: 'Mixed',
      difficulty: 'Intermediate',
      questionCount: 5,
      language: 'hi',
    });
    expect(genRes.status).toBe(200);

    const evalRes = await request(app).post('/api/quiz/evaluate').send({
      quizId: genRes.body.quizId,
      quizToken: genRes.body.quizToken,
      answers: {
        'q-1': 'माइटोकॉन्ड्रिया',
        'q-2': 'क्लोरोप्लास्ट प्रकाश संश्लेषण द्वारा ग्लूकोज बनाता है।',
      },
      durationSeconds: 45,
    });

    // NeuroCore MCQ failed -> local MCQ fallback; Gemini short-eval malformed -> Hindi Devanagari local rubric fallback
    expect(evalRes.status).toBe(200);
    expect(evalRes.body.mcqScoringEngine).toBe('local-fallback');
    expect(evalRes.body.correctCount).toBe(2);
    expect(evalRes.body.scorePercentage).toBe(100);
    expect(evalRes.body.reviews[1].marks).toBe(10);

    // Analytics still works in local-fallback mode when NeuroCore is offline
    const emptyAnalytics = await request(app)
      .get('/api/quiz/analytics')
      .set('Authorization', 'Bearer alice-jwt');
    expect(emptyAnalytics.status).toBe(200);
    expect(emptyAnalytics.body.analyticsEngine).toBe('local-fallback');
    expect(emptyAnalytics.body.historyBacked).toBe(false);
    expect(emptyAnalytics.body.adaptiveRecommendations[0].historyBacked).toBe(false);
  });

  it('computes NeuroCore analytics & adaptive recommendations, rejects score manipulation, and enforces user isolation', async () => {
    const neurocore = makeNeuroCoreStub();
    const verifyAuthToken = vi.fn(async (token: string) => {
      if (token === 'alice-jwt') return { id: 'user-alice', email: 'alice@edunova.ai' };
      if (token === 'bob-jwt') return { id: 'user-bob', email: 'bob@edunova.ai' };
      return null;
    });

    const historyStore = createQuizHistoryStore({
      storageFilePath: path.join(tempDir, 'analytics-isolation.json'),
      enableSupabaseSync: false,
    });

    const callGroq = vi.fn(async ({ message: _message }: { message: string }) => ({
      text: JSON.stringify({
        questions: [
          {
            type: 'mcq',
            difficulty: 'Foundational',
            question: 'What is Newton’s second law?',
            options: ['F = ma', 'E = mc^2', 'V = IR', 'PV = nRT'],
            correctAnswer: 'F = ma',
            explanation: 'Force equals mass times acceleration.',
          },
        ],
      }),
      model: 'openai/gpt-oss-20b',
    }));

    const app = createServerApp({
      engine: createDualAiEngine({
        callGroq,
        callGemini: callGroq,
        neurocoreClient: neurocore,
        getConfig: () => TEST_CONFIG,
      }),
      neurocoreClient: neurocore,
      quizSessionStore: createQuizSessionStore(),
      quizHistoryStore: historyStore,
      verifyAuthToken,
      rateLimitPerMinute: 100,
    });

    // Save Alice's history via legitimate HTTP POST /api/quiz/history & verify tampering + duplicate guards
    const tamperedSave = await request(app)
      .post('/api/quiz/history')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        quizId: 'quiz-fake-1',
        topic: 'Thermodynamics',
        questionFormat: 'Multiple Choice (MCQ)',
        difficulty: 'Intermediate',
        language: 'en',
        totalQuestions: 2,
        correctCount: 2, // Claimed 100%, but reviews below show 0 correct!
        incorrectCount: 0,
        unansweredCount: 0,
        scorePercentage: 100,
        durationSeconds: 30,
        reviews: [
          {
            questionId: 'q-1',
            type: 'mcq',
            difficulty: 'Intermediate',
            question: 'Q1',
            options: ['A', 'B', 'C', 'D'],
            userAnswer: 'B',
            correctAnswer: 'A',
            explanation: 'E1',
            isCorrect: false,
            isUnanswered: false,
          },
          {
            questionId: 'q-2',
            type: 'mcq',
            difficulty: 'Intermediate',
            question: 'Q2',
            options: ['A', 'B', 'C', 'D'],
            userAnswer: 'B',
            correctAnswer: 'A',
            explanation: 'E2',
            isCorrect: false,
            isUnanswered: false,
          },
        ],
      });
    expect(tamperedSave.status).toBe(400);

    // Valid weak attempt on Thermodynamics (25% accuracy -> Foundational adaptive recommendation)
    await historyStore.create('user-alice', {
      quizId: 'quiz-thermo-1',
      topic: 'Thermodynamics',
      questionFormat: 'Multiple Choice (MCQ)',
      difficulty: 'Intermediate',
      language: 'en',
      totalQuestions: 4,
      correctCount: 1,
      incorrectCount: 3,
      unansweredCount: 0,
      scorePercentage: 25,
      durationSeconds: 90,
      performanceSummary: 'Review entropy.',
      reviews: [
        {
          questionId: 'q-1',
          type: 'mcq',
          difficulty: 'Intermediate',
          question: 'Repeated Thermodynamics Question?',
          options: ['A', 'B', 'C', 'D'],
          userAnswer: 'B',
          correctAnswer: 'A',
          explanation: 'E',
          isCorrect: false,
          isUnanswered: false,
        },
      ],
    });

    // Valid strong attempt on Optics (100% accuracy)
    await historyStore.create('user-alice', {
      quizId: 'quiz-optics-1',
      topic: 'Optics',
      questionFormat: 'Multiple Choice (MCQ)',
      difficulty: 'Intermediate',
      language: 'en',
      totalQuestions: 4,
      correctCount: 4,
      incorrectCount: 0,
      unansweredCount: 0,
      scorePercentage: 100,
      durationSeconds: 50,
      performanceSummary: 'Mastered.',
      reviews: [],
    });

    // Duplicate POST /api/quiz/history with existing quizId is blocked with 409
    const dupHistoryRes = await request(app)
      .post('/api/quiz/history')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        quizId: 'quiz-optics-1',
        topic: 'Optics',
        questionFormat: 'Multiple Choice (MCQ)',
        difficulty: 'Intermediate',
        language: 'en',
        totalQuestions: 1,
        correctCount: 1,
        incorrectCount: 0,
        unansweredCount: 0,
        scorePercentage: 100,
        durationSeconds: 10,
        reviews: [
          {
            questionId: 'q-1',
            type: 'mcq',
            difficulty: 'Intermediate',
            question: 'Q',
            options: ['A', 'B', 'C', 'D'],
            userAnswer: 'A',
            correctAnswer: 'A',
            explanation: 'E',
            isCorrect: true,
            isUnanswered: false,
          },
        ],
      });
    expect(dupHistoryRes.status).toBe(409);

    // Unauthenticated analytics blocked with 401
    expect((await request(app).get('/api/quiz/analytics')).status).toBe(401);

    // Alice's analytics & adaptive recommendations
    const aliceAnalytics = await request(app)
      .get('/api/quiz/analytics')
      .set('Authorization', 'Bearer alice-jwt');
    expect(aliceAnalytics.status).toBe(200);
    expect(aliceAnalytics.body.historyBacked).toBe(true);
    expect(aliceAnalytics.body.analyticsEngine).toBe('neurocore');
    expect(aliceAnalytics.body.overallAccuracyPercentage).toBe(62.5);
    expect(aliceAnalytics.body.weakTopics[0].topic).toBe('Thermodynamics');
    expect(aliceAnalytics.body.strongTopics[0].topic).toBe('Optics');
    expect(aliceAnalytics.body.adaptiveRecommendations[0]).toMatchObject({
      topic: 'Thermodynamics',
      suggestedDifficulty: 'Foundational',
      basis: 'weak-topic',
      historyBacked: true,
    });

    // Authenticated Quiz Generation automatically excludes Alice's prior Thermodynamics question
    await request(app)
      .post('/api/quiz/generate')
      .set('Authorization', 'Bearer alice-jwt')
      .send({
        topic: 'Thermodynamics',
        questionFormat: 'Multiple Choice (MCQ)',
        difficulty: 'Foundational',
        questionCount: 5,
        language: 'en',
      });
    expect(callGroq).toHaveBeenCalled();
    expect(callGroq.mock.calls.at(-1)?.[0].message).toContain(
      'Repeated Thermodynamics Question?',
    );

    // Bob's /api/quiz/recommendations stays completely isolated from Alice
    const bobRecs = await request(app)
      .get('/api/quiz/recommendations')
      .set('Authorization', 'Bearer bob-jwt');
    expect(bobRecs.status).toBe(200);
    expect(bobRecs.body.totalAttempts).toBe(0);
    expect(bobRecs.body.historyBacked).toBe(false);
    expect(bobRecs.body.adaptiveRecommendations[0].basis).toBe('baseline');
  });
});
