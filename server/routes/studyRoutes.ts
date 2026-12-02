import { Router } from 'express';
import {
  createRequireAuthMiddleware,
  type AuthenticatedRequest,
  type TokenVerifier,
} from '../middleware/authMiddleware';
import { createAiRateLimiter } from '../middleware/rateLimiter';
import type { DualAiEngine } from '../services/dualAiEngine';
import {
  createNeuroCoreClient,
  handleNeuroCoreRouteError,
  type NeuroCoreClient,
} from '../services/neurocoreClient';
import type { QuizHistoryStore } from '../services/quizHistoryStore';
import type { AiLanguage } from '../types/ai';
import type { StudyAttemptInput } from '../types/neurocore';

const VALID_LANGUAGES = new Set<AiLanguage>(['auto', 'en', 'hi']);

export interface StudyRoutesOptions {
  engine?: DualAiEngine;
  historyStore: QuizHistoryStore;
  neurocoreClient?: NeuroCoreClient;
  rateLimitPerMinute?: number;
  verifyAuthToken?: TokenVerifier;
}

function sanitizeAttemptsInput(raw: unknown): StudyAttemptInput[] | null {
  if (!Array.isArray(raw) || raw.length > 500) {
    return null;
  }

  const parsed: StudyAttemptInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }
    const obj = item as Record<string, unknown>;
    const topic = typeof obj.topic === 'string' ? obj.topic.trim() : '';
    const totalQuestions = Number(obj.totalQuestions);
    const correctCount = Number(obj.correctCount);
    const unansweredCount =
      obj.unansweredCount === undefined ? 0 : Number(obj.unansweredCount);
    const scorePercentage = Number(obj.scorePercentage);
    const durationSeconds =
      obj.durationSeconds === undefined ? 0 : Number(obj.durationSeconds);
    const createdAt =
      typeof obj.createdAt === 'string' ? obj.createdAt.trim() : '';

    if (
      !topic ||
      topic.length > 150 ||
      !Number.isInteger(totalQuestions) ||
      totalQuestions < 1 ||
      totalQuestions > 200 ||
      !Number.isInteger(correctCount) ||
      correctCount < 0 ||
      !Number.isInteger(unansweredCount) ||
      unansweredCount < 0 ||
      correctCount + unansweredCount > totalQuestions ||
      !Number.isFinite(scorePercentage) ||
      scorePercentage < 0 ||
      scorePercentage > 100 ||
      !Number.isFinite(durationSeconds) ||
      durationSeconds < 0 ||
      durationSeconds > 86_400 ||
      !createdAt ||
      Number.isNaN(Date.parse(createdAt))
    ) {
      return null;
    }

    parsed.push({
      topic,
      totalQuestions,
      correctCount,
      unansweredCount,
      scorePercentage,
      durationSeconds: Math.round(durationSeconds),
      difficulty:
        typeof obj.difficulty === 'string' && obj.difficulty.trim()
          ? obj.difficulty.trim().slice(0, 64)
          : 'Intermediate',
      createdAt,
    });
  }

  return parsed;
}

export function createStudyRoutes(options: StudyRoutesOptions) {
  const router = Router();
  const limiter = createAiRateLimiter(options.rateLimitPerMinute ?? 30);
  const requireAuth = createRequireAuthMiddleware(options.verifyAuthToken);
  const neurocore = options.neurocoreClient ?? createNeuroCoreClient();

  router.post(
    '/analyze',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;

      // Reject attempts to query another user's study profile
      if (
        typeof body.userId === 'string' &&
        body.userId.trim() &&
        body.userId.trim() !== req.authUser!.id
      ) {
        res.status(403).json({
          error: 'Access denied: cannot analyze another user profile.',
        });
        return;
      }

      const weakThresholdPct =
        body.weakThresholdPct === undefined
          ? undefined
          : Number(body.weakThresholdPct);
      const strongThresholdPct =
        body.strongThresholdPct === undefined
          ? undefined
          : Number(body.strongThresholdPct);

      if (
        (weakThresholdPct !== undefined &&
          (!Number.isFinite(weakThresholdPct) ||
            weakThresholdPct < 10 ||
            weakThresholdPct > 90)) ||
        (strongThresholdPct !== undefined &&
          (!Number.isFinite(strongThresholdPct) ||
            strongThresholdPct < 50 ||
            strongThresholdPct > 100))
      ) {
        res.status(400).json({
          error: 'Invalid threshold percentages.',
        });
        return;
      }

      const explain = body.explain === true;
      const language: AiLanguage =
        body.language === undefined
          ? 'en'
          : VALID_LANGUAGES.has(body.language as AiLanguage)
            ? (body.language as AiLanguage)
            : 'en';

      let attempts: StudyAttemptInput[];
      if (body.attempts !== undefined) {
        const sanitized = sanitizeAttemptsInput(body.attempts);
        if (!sanitized) {
          res.status(400).json({
            error: 'attempts must be a valid array of quiz attempt records.',
          });
          return;
        }
        attempts = sanitized;
      } else {
        try {
          const owned = await options.historyStore.listByUser(
            req.authUser!.id,
            req.authUser!.accessToken,
          );
          attempts = owned.history.map((item) => ({
            topic: item.topic,
            totalQuestions: item.totalQuestions,
            correctCount: item.correctCount,
            unansweredCount: item.unansweredCount,
            scorePercentage: item.scorePercentage,
            durationSeconds: item.durationSeconds,
            difficulty: item.difficulty,
            createdAt: item.createdAt,
          }));
        } catch {
          res.status(500).json({
            error: 'Unable to load your quiz history for study analysis.',
          });
          return;
        }
      }

      try {
        const analysis = await neurocore.analyzeStudy(
          {
            attempts,
            weakThresholdPct,
            strongThresholdPct,
          },
          { requestId: req.header('x-request-id') },
        );
        res.setHeader('X-Request-Id', analysis.requestId);

        if (explain && options.engine) {
          try {
            const coaching = await options.engine.generateWithSystemPrompt({
              message: JSON.stringify({
                totalAttempts: analysis.totalAttempts,
                overallAccuracyPercentage: analysis.overallAccuracyPercentage,
                trendDirection: analysis.trendDirection,
                trendDeltaPercentage: analysis.trendDeltaPercentage,
                weakTopics: analysis.weakTopics.map((t) => ({
                  topic: t.topic,
                  accuracyPercentage: t.accuracyPercentage,
                })),
                strongTopics: analysis.strongTopics.map((t) => ({
                  topic: t.topic,
                  accuracyPercentage: t.accuracyPercentage,
                })),
                recommendations: analysis.recommendations,
              }),
              history: [],
              systemPrompt: [
                'You are EduNova AI Study Coach explaining deterministic analytics produced by NeuroCore.',
                'Summarize the student’s strengths, weak areas, trend, and a practical 3-step action plan grounded strictly in the provided JSON metrics.',
                language === 'hi'
                  ? 'Write the explanation in clear natural Hindi (Devanagari script).'
                  : 'Write the explanation in encouraging, concise English.',
              ].join(' '),
              provider: 'auto',
              taskType: 'chat',
              mode: 'Concept Tutor',
              language,
              routingMessage: 'explain study recommendations cleanly',
            });

            res.json({
              ...analysis,
              aiCoachSummary: coaching.reply,
              explanationProvider: coaching.providerUsed,
              hybridUsed: true,
              enginesInvolved: ['neurocore', coaching.providerUsed],
            });
            return;
          } catch {
            // Return NeuroCore deterministic metrics cleanly even if LLM coaching fails
          }
        }

        res.json(analysis);
      } catch (err) {
        handleNeuroCoreRouteError(
          res,
          err,
          'Unable to run study performance analysis.',
        );
      }
    },
  );

  return router;
}
