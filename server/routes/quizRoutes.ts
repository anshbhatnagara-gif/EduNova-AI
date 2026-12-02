import { Router, type Request, type Response } from 'express';
import {
  createRequireAuthMiddleware,
  verifySupabaseAccessToken,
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
import { createQuizAiService } from '../services/quizAiService';
import {
  buildQuizAnalyticsForHistory,
  extractRecentTopicQuestions,
} from '../services/quizAnalyticsService';
import type { QuizHistoryStore } from '../services/quizHistoryStore';
import type { QuizSessionStore } from '../services/quizSessionStore';
import type { AiProviderName, ProviderPreference } from '../types/ai';
import type { NeuroCoreQuizQuestionInput } from '../types/neurocore';
import {
  QUIZ_DIFFICULTIES,
  QUIZ_FORMATS,
  QUIZ_QUESTION_COUNTS,
  type GenerateQuizResponse,
  type QuizDifficulty,
  type QuizFormat,
  type QuizLanguage,
  type QuizQuestionCount,
  type QuizQuestionReview,
  type StoredQuizSession,
} from '../types/quiz';

const VALID_FORMATS = new Set<QuizFormat>(QUIZ_FORMATS);
const VALID_DIFFICULTIES = new Set<QuizDifficulty>(QUIZ_DIFFICULTIES);
const VALID_COUNTS = new Set<number>(QUIZ_QUESTION_COUNTS);
const VALID_LANGUAGES = new Set<QuizLanguage>(['en', 'hi']);
const VALID_PROVIDERS = new Set<ProviderPreference>(['auto', 'groq', 'gemini']);

const MAX_TOPIC_LENGTH = 200;
const MAX_SOURCE_LENGTH = 12_000;
const MAX_ANSWER_LENGTH = 3_000;

export interface QuizRoutesOptions {
  engine: DualAiEngine;
  sessionStore: QuizSessionStore;
  historyStore: QuizHistoryStore;
  neurocoreClient?: NeuroCoreClient;
  rateLimitPerMinute?: number;
  verifyAuthToken?: TokenVerifier;
}

function toPublicQuizResponse(
  stored: StoredQuizSession,
  meta: {
    providerUsed: AiProviderName;
    primaryProvider: AiProviderName;
    fallbackUsed: boolean;
    fallbackReason?: string;
    routingReason: string;
    model: string;
  },
): GenerateQuizResponse {
  // Strictly strip answer keys & explanations before returning questions to client
  const publicQuestions = stored.questions.map(
    ({ id, type, difficulty: itemDiff, question, options: opts }) => ({
      id,
      type,
      difficulty: itemDiff,
      question,
      options: opts,
    }),
  );

  return {
    quizId: stored.quizId,
    quizToken: stored.quizToken,
    topic: stored.topic,
    questionFormat: stored.questionFormat,
    difficulty: stored.difficulty,
    language: stored.language,
    questionCount: publicQuestions.length,
    questions: publicQuestions,
    providerUsed: meta.providerUsed,
    primaryProvider: meta.primaryProvider,
    fallbackUsed: meta.fallbackUsed,
    fallbackReason: meta.fallbackReason,
    routingReason: meta.routingReason,
    model: meta.model,
  };
}

function sanitizeScoreQuestions(
  raw: unknown,
): NeuroCoreQuizQuestionInput[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 200) {
    return null;
  }

  const parsed: NeuroCoreQuizQuestionInput[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return null;
    }
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const question =
      typeof obj.question === 'string' ? obj.question.trim() : '';
    const correctAnswer =
      typeof obj.correctAnswer === 'string'
        ? obj.correctAnswer.trim()
        : typeof obj.correct_answer === 'string'
          ? obj.correct_answer.trim()
          : '';
    const options = Array.isArray(obj.options)
      ? obj.options
          .filter((o): o is string => typeof o === 'string')
          .map((o) => o.trim())
          .filter(Boolean)
      : [];

    if (
      !id ||
      id.length > 64 ||
      !question ||
      question.length > 2000 ||
      options.length < 2 ||
      options.length > 8 ||
      !correctAnswer ||
      correctAnswer.length > 1000
    ) {
      return null;
    }

    parsed.push({
      id,
      question,
      options,
      correctAnswer,
      topic:
        typeof obj.topic === 'string' && obj.topic.trim()
          ? obj.topic.trim().slice(0, 120)
          : 'General',
      difficulty:
        typeof obj.difficulty === 'string' && obj.difficulty.trim()
          ? obj.difficulty.trim().slice(0, 64)
          : 'Intermediate',
    });
  }

  return parsed;
}

function sendBadRequest(res: Response, error: string): void {
  res.status(400).json({ error });
}

async function resolveOptionalAvoidQuestions(
  req: Request,
  topic: string,
  explicitAvoid: unknown,
  historyStore: QuizHistoryStore,
  verifyToken: TokenVerifier,
): Promise<string[]> {
  const collected: string[] = [];
  if (Array.isArray(explicitAvoid)) {
    for (const q of explicitAvoid.slice(0, 8)) {
      if (typeof q === 'string' && q.trim()) {
        collected.push(q.trim().slice(0, 150));
      }
    }
  }

  const authHeader = req.header('authorization') ?? '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const accessToken = match?.[1]?.trim();
  if (accessToken) {
    try {
      const user = await verifyToken(accessToken);
      if (user?.id) {
        const owned = await historyStore.listByUser(user.id, accessToken);
        const recentStems = extractRecentTopicQuestions(owned.history, topic, 8);
        for (const stem of recentStems) {
          if (!collected.includes(stem)) {
            collected.push(stem);
          }
        }
      }
    } catch {
      // Optional enrichment only; never block quiz generation
    }
  }

  return collected.slice(0, 8);
}

export function createQuizRoutes(options: QuizRoutesOptions) {
  const router = Router();
  const limiter = createAiRateLimiter(options.rateLimitPerMinute ?? 30);
  const neurocore = options.neurocoreClient ?? createNeuroCoreClient();
  const quizAi = createQuizAiService(options.engine, neurocore);
  const tokenVerifier = options.verifyAuthToken ?? verifySupabaseAccessToken;
  const requireAuth = createRequireAuthMiddleware(options.verifyAuthToken);

  router.post('/generate', limiter, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;

    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    if (topic.length < 2 || topic.length > MAX_TOPIC_LENGTH) {
      sendBadRequest(
        res,
        `Target Topic or Unit must be between 2 and ${MAX_TOPIC_LENGTH} characters.`,
      );
      return;
    }

    const sourceMaterial =
      body.sourceMaterial === undefined
        ? ''
        : typeof body.sourceMaterial === 'string'
          ? body.sourceMaterial.trim()
          : null;

    if (sourceMaterial === null) {
      sendBadRequest(res, 'sourceMaterial must be plain text.');
      return;
    }

    if (sourceMaterial.length > MAX_SOURCE_LENGTH) {
      sendBadRequest(
        res,
        `Source material exceeds the ${MAX_SOURCE_LENGTH.toLocaleString()} character limit.`,
      );
      return;
    }

    const questionFormat =
      body.questionFormat === undefined
        ? 'Multiple Choice (MCQ)'
        : (body.questionFormat as QuizFormat);
    if (!VALID_FORMATS.has(questionFormat)) {
      sendBadRequest(
        res,
        'questionFormat must be Multiple Choice (MCQ), Short Concept, or Mixed.',
      );
      return;
    }

    const difficulty =
      body.difficulty === undefined
        ? 'Intermediate'
        : (body.difficulty as QuizDifficulty);
    if (!VALID_DIFFICULTIES.has(difficulty)) {
      sendBadRequest(
        res,
        'difficulty must be Foundational, Intermediate, or Exam Challenge.',
      );
      return;
    }

    const rawCount = body.questionCount === undefined ? 5 : Number(body.questionCount);
    if (!VALID_COUNTS.has(rawCount)) {
      sendBadRequest(res, 'questionCount must be 5, 10, 15, or 20.');
      return;
    }
    const questionCount = rawCount as QuizQuestionCount;

    const language =
      body.language === undefined ? 'en' : (body.language as QuizLanguage);
    if (!VALID_LANGUAGES.has(language)) {
      sendBadRequest(res, 'language must be either en or hi.');
      return;
    }

    const provider =
      body.provider === undefined
        ? 'auto'
        : (body.provider as ProviderPreference);
    if (!VALID_PROVIDERS.has(provider)) {
      sendBadRequest(res, 'provider must be one of auto, groq, or gemini.');
      return;
    }

    const avoidQuestions = await resolveOptionalAvoidQuestions(
      req,
      topic,
      body.avoidQuestions,
      options.historyStore,
      tokenVerifier,
    );

    try {
      const generated = await quizAi.generateQuiz({
        topic,
        sourceMaterial,
        questionFormat,
        difficulty,
        questionCount,
        language,
        provider,
        avoidQuestions,
      });

      const stored = options.sessionStore.save({
        topic,
        sourceMaterial,
        questionFormat,
        difficulty,
        language,
        questionCount: generated.questions.length,
        questions: generated.questions,
        providerUsed: generated.providerUsed,
        primaryProvider: generated.primaryProvider,
        fallbackUsed: generated.fallbackUsed,
        routingReason: generated.routingReason,
        model: generated.model,
      });

      res.json(toPublicQuizResponse(stored, generated));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to generate quiz.';
      res.status(502).json({ error: message });
    }
  });

  router.post('/retake', limiter, (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const quizId = typeof body.quizId === 'string' ? body.quizId.trim() : '';
    const quizToken =
      typeof body.quizToken === 'string' ? body.quizToken.trim() : '';

    if (!quizId || !quizToken) {
      sendBadRequest(res, 'A valid quizId and quizToken are required.');
      return;
    }

    const cloned = options.sessionStore.createRetakeSession(quizId, quizToken);
    if (!cloned) {
      res.status(403).json({
        error: 'Quiz session expired or access denied. Please generate a new quiz.',
      });
      return;
    }

    res.json(
      toPublicQuizResponse(cloned, {
        providerUsed: cloned.providerUsed,
        primaryProvider: cloned.primaryProvider,
        fallbackUsed: cloned.fallbackUsed,
        routingReason: cloned.routingReason,
        model: cloned.model,
      }),
    );
  });

  router.post('/evaluate', limiter, async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;

    const quizId = typeof body.quizId === 'string' ? body.quizId.trim() : '';
    const quizToken =
      typeof body.quizToken === 'string' ? body.quizToken.trim() : '';

    if (!quizId || !quizToken) {
      sendBadRequest(res, 'A valid quizId and quizToken are required.');
      return;
    }

    if (
      !body.answers ||
      typeof body.answers !== 'object' ||
      Array.isArray(body.answers)
    ) {
      sendBadRequest(res, 'answers must be an object mapping question IDs to responses.');
      return;
    }

    const rawDuration = Number(body.durationSeconds ?? 0);
    const durationSeconds =
      Number.isFinite(rawDuration) && rawDuration >= 0
        ? Math.min(Math.round(rawDuration), 86_400)
        : 0;

    const provider =
      body.provider === undefined
        ? 'auto'
        : (body.provider as ProviderPreference);
    if (!VALID_PROVIDERS.has(provider)) {
      sendBadRequest(res, 'provider must be one of auto, groq, or gemini.');
      return;
    }

    const claim = options.sessionStore.claimSubmission(quizId, quizToken);
    if (claim.status === 'unauthorized') {
      res.status(403).json({
        error: 'Quiz session expired or access denied. Please generate a new quiz.',
      });
      return;
    }

    if (claim.status === 'already_submitted') {
      res.status(409).json({
        error:
          'This quiz session has already been evaluated. Duplicate submissions are not permitted.',
      });
      return;
    }

    const { session } = claim;
    const validQuestionIds = new Set(session.questions.map((q) => q.id));
    const cleanedAnswers: Record<string, string> = {};
    for (const [qId, val] of Object.entries(
      body.answers as Record<string, unknown>,
    )) {
      if (validQuestionIds.has(qId) && typeof val === 'string') {
        cleanedAnswers[qId] = val.slice(0, MAX_ANSWER_LENGTH);
      }
    }

    try {
      const evaluation = await quizAi.evaluateSubmission({
        session,
        answers: cleanedAnswers,
        durationSeconds,
        provider,
      });

      res.json(evaluation);
    } catch (err) {
      options.sessionStore.releaseSubmissionClaim(quizId);
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to evaluate quiz answers.';
      res.status(502).json({ error: message });
    }
  });

  async function handleGetAnalytics(
    req: AuthenticatedRequest,
    res: Response,
  ): Promise<void> {
    try {
      const owned = await options.historyStore.listByUser(
        req.authUser!.id,
        req.authUser!.accessToken,
      );
      const analytics = await buildQuizAnalyticsForHistory({
        history: owned.history,
        storageBackend: owned.storageBackend,
        neurocoreClient: neurocore,
        requestId: req.header('x-request-id'),
      });
      if (analytics.requestId) {
        res.setHeader('X-Request-Id', analytics.requestId);
      }
      res.json(analytics);
    } catch {
      res.status(500).json({ error: 'Unable to compute quiz analytics.' });
    }
  }

  router.get('/analytics', limiter, requireAuth, handleGetAnalytics);
  router.get('/recommendations', limiter, requireAuth, handleGetAnalytics);

  router.get(
    '/history',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      try {
        const result = await options.historyStore.listByUser(
          req.authUser!.id,
          req.authUser!.accessToken,
        );
        res.json(result);
      } catch {
        res.status(500).json({ error: 'Unable to load quiz history.' });
      }
    },
  );

  router.post(
    '/history',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;

      const quizId = typeof body.quizId === 'string' ? body.quizId.trim() : '';
      const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
      const questionFormat = body.questionFormat as QuizFormat;
      const difficulty = body.difficulty as QuizDifficulty;
      const language = (body.language ?? 'en') as QuizLanguage;

      if (!quizId || topic.length < 1 || topic.length > MAX_TOPIC_LENGTH) {
        sendBadRequest(res, 'A valid quizId and topic are required.');
        return;
      }

      if (
        !VALID_FORMATS.has(questionFormat) ||
        !VALID_DIFFICULTIES.has(difficulty) ||
        !VALID_LANGUAGES.has(language)
      ) {
        sendBadRequest(res, 'Invalid quiz format, difficulty, or language.');
        return;
      }

      const totalQuestions = Number(body.totalQuestions);
      const correctCount = Number(body.correctCount);
      const incorrectCount = Number(body.incorrectCount);
      const unansweredCount = Number(body.unansweredCount);
      const scorePercentage = Number(body.scorePercentage);
      const durationSeconds = Number(body.durationSeconds ?? 0);

      if (
        !Number.isInteger(totalQuestions) ||
        totalQuestions < 1 ||
        totalQuestions > 50 ||
        !Number.isInteger(correctCount) ||
        correctCount < 0 ||
        !Number.isInteger(incorrectCount) ||
        incorrectCount < 0 ||
        !Number.isInteger(unansweredCount) ||
        unansweredCount < 0 ||
        correctCount + incorrectCount + unansweredCount !== totalQuestions ||
        !Number.isFinite(scorePercentage) ||
        scorePercentage < 0 ||
        scorePercentage > 100
      ) {
        sendBadRequest(res, 'Invalid quiz score statistics.');
        return;
      }

      if (!Array.isArray(body.reviews) || body.reviews.length !== totalQuestions) {
        sendBadRequest(res, 'reviews array must match totalQuestions count.');
        return;
      }

      const reviews = body.reviews.slice(0, 50) as QuizQuestionReview[];
      const reviewCorrect = reviews.filter(
        (r) => !r.isUnanswered && r.isCorrect === true,
      ).length;
      const reviewUnanswered = reviews.filter((r) => r.isUnanswered === true).length;
      const expectedScorePct = Math.round((reviewCorrect / totalQuestions) * 100);

      if (
        reviewCorrect !== correctCount ||
        reviewUnanswered !== unansweredCount ||
        Math.abs(Math.round(scorePercentage) - expectedScorePct) > 1
      ) {
        sendBadRequest(
          res,
          'Submitted score statistics do not match question review results.',
        );
        return;
      }

      const performanceSummary =
        typeof body.performanceSummary === 'string'
          ? body.performanceSummary.slice(0, 1000)
          : '';
      const providerUsed =
        body.providerUsed === 'groq' ||
        body.providerUsed === 'gemini' ||
        body.providerUsed === 'neurocore'
          ? (body.providerUsed as AiProviderName)
          : undefined;
      const model =
        typeof body.model === 'string' ? body.model.slice(0, 120) : undefined;

      try {
        const existing = await options.historyStore.listByUser(
          req.authUser!.id,
          req.authUser!.accessToken,
        );
        if (existing.history.some((item) => item.quizId === quizId)) {
          res.status(409).json({
            error: 'Quiz attempt for this session has already been recorded.',
          });
          return;
        }

        const result = await options.historyStore.create(
          req.authUser!.id,
          {
            quizId,
            topic,
            questionFormat,
            difficulty,
            language,
            totalQuestions,
            correctCount,
            incorrectCount,
            unansweredCount,
            scorePercentage: expectedScorePct,
            durationSeconds: Math.max(0, Math.round(durationSeconds)),
            performanceSummary,
            reviews,
            providerUsed,
            model,
          },
          req.authUser!.accessToken,
        );
        res.status(201).json(result);
      } catch {
        res.status(500).json({ error: 'Unable to save quiz attempt.' });
      }
    },
  );

  router.get(
    '/history/:id',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const historyId =
        typeof req.params.id === 'string' ? req.params.id.trim() : '';
      if (!historyId || historyId.length > 100) {
        sendBadRequest(res, 'A valid history ID is required.');
        return;
      }

      try {
        const result = await options.historyStore.getOwnedById(
          req.authUser!.id,
          historyId,
          req.authUser!.accessToken,
        );

        if (!result.attempt) {
          res.status(404).json({
            error: 'Quiz attempt not found or access denied.',
          });
          return;
        }

        res.json(result);
      } catch {
        res.status(500).json({ error: 'Unable to retrieve quiz attempt.' });
      }
    },
  );

  router.post(
    '/score',
    limiter,
    requireAuth,
    async (req: AuthenticatedRequest, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;

      if (
        !body.answers ||
        typeof body.answers !== 'object' ||
        Array.isArray(body.answers)
      ) {
        sendBadRequest(
          res,
          'answers must be an object mapping question IDs to responses.',
        );
        return;
      }

      const cleanedAnswers: Record<string, string> = {};
      for (const [qId, val] of Object.entries(
        body.answers as Record<string, unknown>,
      )) {
        if (typeof val === 'string') {
          cleanedAnswers[qId] = val.slice(0, MAX_ANSWER_LENGTH);
        }
      }

      let questions: NeuroCoreQuizQuestionInput[];

      if (body.quizId !== undefined || body.quizToken !== undefined) {
        const quizId =
          typeof body.quizId === 'string' ? body.quizId.trim() : '';
        const quizToken =
          typeof body.quizToken === 'string' ? body.quizToken.trim() : '';

        if (!quizId || !quizToken) {
          sendBadRequest(res, 'A valid quizId and quizToken are required.');
          return;
        }

        const { session, authorized } = options.sessionStore.getAuthorized(
          quizId,
          quizToken,
        );
        if (!session || !authorized) {
          res.status(403).json({
            error: 'Quiz session expired or access denied.',
          });
          return;
        }

        const mcqItems = session.questions.filter((q) => q.type === 'mcq');
        if (mcqItems.length === 0) {
          sendBadRequest(
            res,
            'This quiz session has no multiple-choice questions for MCQ scoring.',
          );
          return;
        }

        questions = mcqItems.map((q) => ({
          id: q.id,
          question: q.question,
          options: q.options,
          correctAnswer: q.correctAnswer,
          topic: session.topic,
          difficulty: q.difficulty,
        }));
      } else {
        const sanitized = sanitizeScoreQuestions(body.questions);
        if (!sanitized) {
          sendBadRequest(
            res,
            'Provide either quizId/quizToken or a valid non-empty questions array.',
          );
          return;
        }
        questions = sanitized;
      }

      try {
        const result = await neurocore.scoreQuiz(
          { questions, answers: cleanedAnswers },
          { requestId: req.header('x-request-id') },
        );
        res.setHeader('X-Request-Id', result.requestId);
        res.json(result);
      } catch (err) {
        handleNeuroCoreRouteError(res, err, 'Failed to score quiz submission.');
      }
    },
  );

  return router;
}
