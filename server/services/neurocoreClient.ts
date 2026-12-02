import crypto from 'node:crypto';
import type { Response as ExpressResponse } from 'express';
import { getServerConfig, type ServerConfig } from '../config/env';
import type {
  CardDifficulty,
  CardMasteryStatus,
  CodingAnalyzeResponse,
  CodingBaseRequest,
  CodingComplexityResponse,
  CodingFinding,
  CodingFunctionSummary,
  CodingStructureMetrics,
  CodingTestCaseSuggestion,
  CodingTestCasesRequest,
  CodingTestCasesResponse,
  FlashcardScheduleRequest,
  FlashcardScheduleResponse,
  MathOperation,
  MathSolveRequest,
  MathSolveResponse,
  NeuroCoreQuizScoreRequest,
  NeuroCoreQuizScoreResponse,
  RetrievalRankRequest,
  RetrievalRankResponse,
  StudyAnalyzeRequest,
  StudyAnalyzeResponse,
  StudyRecommendation,
  StudyTopicPerformance,
  StudyTrendDirection,
} from '../types/neurocore';

export type NeuroCoreConnectivityStatus =
  | 'connected'
  | 'unavailable'
  | 'not_configured';

export interface NeuroCoreStatusPayload {
  status: 'ok';
  engine: 'neurocore';
  version: string;
  environment?: string;
  authenticated: true;
  capabilities: string[];
  request_id?: string | null;
}

export interface NeuroCoreHealthReport {
  status: NeuroCoreConnectivityStatus;
  engine: 'neurocore';
  configured: boolean;
  reachable: boolean;
  authenticated: boolean;
  version?: string;
  capabilities?: string[];
  latencyMs?: number;
  requestId?: string;
  reason?: string;
}

export type NeuroCoreErrorCode =
  | 'NOT_CONFIGURED'
  | 'AUTH_FAILED'
  | 'TIMEOUT'
  | 'UNAVAILABLE'
  | 'INVALID_RESPONSE'
  | 'UPSTREAM_VALIDATION';

export class NeuroCoreClientError extends Error {
  readonly code: NeuroCoreErrorCode;
  readonly httpStatus: number;
  readonly requestId?: string;

  constructor(params: {
    message: string;
    code: NeuroCoreErrorCode;
    httpStatus: number;
    requestId?: string;
  }) {
    super(params.message);
    this.name = 'NeuroCoreClientError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.requestId = params.requestId;
  }
}

export interface NeuroCoreClientDeps {
  fetchFn?: typeof fetch;
  getConfig?: () => ServerConfig;
}

export interface NeuroCoreRequestOptions {
  requestId?: string;
}

export interface NeuroCoreClient {
  getStatus: () => Promise<NeuroCoreHealthReport>;
  solveMath: (
    input: MathSolveRequest,
    options?: NeuroCoreRequestOptions,
  ) => Promise<MathSolveResponse>;
  scoreQuiz: (
    input: NeuroCoreQuizScoreRequest,
    options?: NeuroCoreRequestOptions,
  ) => Promise<NeuroCoreQuizScoreResponse>;
  analyzeStudy: (
    input: StudyAnalyzeRequest,
    options?: NeuroCoreRequestOptions,
  ) => Promise<StudyAnalyzeResponse>;
  scheduleFlashcard: (
    input: FlashcardScheduleRequest,
    options?: NeuroCoreRequestOptions,
  ) => Promise<FlashcardScheduleResponse>;
  rankRetrieval: (
    input: RetrievalRankRequest,
    options?: NeuroCoreRequestOptions,
  ) => Promise<RetrievalRankResponse>;
  analyzeCode: (
    input: CodingBaseRequest,
    options?: NeuroCoreRequestOptions,
  ) => Promise<CodingAnalyzeResponse>;
  estimateCodeComplexity: (
    input: CodingBaseRequest,
    options?: NeuroCoreRequestOptions,
  ) => Promise<CodingComplexityResponse>;
  generateCodeTestCases: (
    input: CodingTestCasesRequest,
    options?: NeuroCoreRequestOptions,
  ) => Promise<CodingTestCasesResponse>;
}

const DEFAULT_BASE_URL = 'http://127.0.0.1:8001';
const DEFAULT_TIMEOUT_MS = 5000;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

export function sanitizeRequestId(raw?: string): string {
  if (raw && REQUEST_ID_PATTERN.test(raw.trim())) {
    return raw.trim();
  }
  return crypto.randomUUID();
}

export function handleNeuroCoreRouteError(
  res: ExpressResponse,
  err: unknown,
  fallbackMessage: string,
): void {
  if (err instanceof NeuroCoreClientError) {
    if (err.requestId) {
      res.setHeader('X-Request-Id', err.requestId);
    }
    res.status(err.httpStatus).json({
      error: err.message,
      requestId: err.requestId,
    });
    return;
  }

  const message =
    err instanceof Error && err.message ? err.message : fallbackMessage;
  res.status(502).json({ error: message });
}

function isValidHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function scrubSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join('[REDACTED]');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isTimeoutError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = 'name' in err && typeof err.name === 'string' ? err.name : '';
  const code = 'code' in err && typeof err.code === 'string' ? err.code : '';
  return (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    code === 'ABORT_ERR' ||
    code === 'UND_ERR_CONNECT_TIMEOUT'
  );
}

function isConnectionRefusedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = 'code' in err && typeof err.code === 'string' ? err.code : '';
  if (code === 'ECONNREFUSED') return true;
  const cause = 'cause' in err ? err.cause : undefined;
  if (cause && typeof cause === 'object' && 'code' in cause) {
    return (cause as { code?: unknown }).code === 'ECONNREFUSED';
  }
  const message =
    'message' in err && typeof err.message === 'string' ? err.message : '';
  return /ECONNREFUSED/i.test(message);
}

function validateStatusPayload(raw: unknown): raw is NeuroCoreStatusPayload {
  if (!isRecord(raw)) return false;
  if (raw.status !== 'ok') return false;
  if (raw.engine !== 'neurocore') return false;
  if (typeof raw.version !== 'string' || !raw.version.trim()) return false;
  if (raw.authenticated !== true) return false;
  if (!isStringArray(raw.capabilities)) return false;
  return true;
}

function extractFastApiDetail(raw: unknown, secret: string): string | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.detail === 'string' && raw.detail.trim()) {
    return scrubSecret(raw.detail.trim(), secret);
  }
  if (Array.isArray(raw.detail) && raw.detail.length > 0) {
    const first = raw.detail[0];
    if (isRecord(first) && typeof first.msg === 'string') {
      return scrubSecret(first.msg, secret);
    }
  }
  return null;
}

function parseMathResponse(raw: unknown, requestId: string): MathSolveResponse {
  if (!isRecord(raw)) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore math service returned an invalid payload.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  const validOps = new Set<MathOperation>(['evaluate', 'simplify', 'solve']);
  if (
    !validOps.has(raw.operation as MathOperation) ||
    typeof raw.input_expression !== 'string' ||
    typeof raw.normalized_expression !== 'string' ||
    typeof raw.result !== 'string' ||
    !isStringArray(raw.solutions) ||
    !isStringArray(raw.variables)
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore math response failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  const numericValue =
    raw.numeric_value === null || raw.numeric_value === undefined
      ? null
      : typeof raw.numeric_value === 'number' &&
          Number.isFinite(raw.numeric_value)
        ? raw.numeric_value
        : null;

  return {
    operation: raw.operation as MathOperation,
    inputExpression: raw.input_expression,
    normalizedExpression: raw.normalized_expression,
    result: raw.result,
    numericValue,
    solutions: raw.solutions,
    variables: raw.variables,
    requestId,
  };
}

function parseQuizScoreResponse(
  raw: unknown,
  requestId: string,
): NeuroCoreQuizScoreResponse {
  if (
    !isRecord(raw) ||
    typeof raw.total_questions !== 'number' ||
    typeof raw.correct_count !== 'number' ||
    typeof raw.incorrect_count !== 'number' ||
    typeof raw.unanswered_count !== 'number' ||
    typeof raw.score_percentage !== 'number' ||
    typeof raw.accuracy_ratio !== 'number' ||
    !Array.isArray(raw.question_grades) ||
    !Array.isArray(raw.topic_breakdown)
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore quiz score response failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  const questionGrades = raw.question_grades.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.question_id !== 'string' ||
      typeof item.topic !== 'string' ||
      typeof item.user_answer !== 'string' ||
      typeof item.correct_answer !== 'string' ||
      typeof item.is_correct !== 'boolean' ||
      typeof item.is_unanswered !== 'boolean'
    ) {
      throw new NeuroCoreClientError({
        message: 'NeuroCore quiz grade entry failed schema validation.',
        code: 'INVALID_RESPONSE',
        httpStatus: 502,
        requestId,
      });
    }
    return {
      questionId: item.question_id,
      topic: item.topic,
      userAnswer: item.user_answer,
      correctAnswer: item.correct_answer,
      isCorrect: item.is_correct,
      isUnanswered: item.is_unanswered,
    };
  });

  const topicBreakdown = raw.topic_breakdown.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.topic !== 'string' ||
      typeof item.total !== 'number' ||
      typeof item.correct !== 'number' ||
      typeof item.incorrect !== 'number' ||
      typeof item.unanswered !== 'number' ||
      typeof item.accuracy_percentage !== 'number'
    ) {
      throw new NeuroCoreClientError({
        message: 'NeuroCore topic breakdown entry failed schema validation.',
        code: 'INVALID_RESPONSE',
        httpStatus: 502,
        requestId,
      });
    }
    return {
      topic: item.topic,
      total: item.total,
      correct: item.correct,
      incorrect: item.incorrect,
      unanswered: item.unanswered,
      accuracyPercentage: item.accuracy_percentage,
    };
  });

  return {
    totalQuestions: raw.total_questions,
    correctCount: raw.correct_count,
    incorrectCount: raw.incorrect_count,
    unansweredCount: raw.unanswered_count,
    scorePercentage: raw.score_percentage,
    accuracyRatio: raw.accuracy_ratio,
    questionGrades,
    topicBreakdown,
    requestId,
  };
}

function parseTopicList(
  items: unknown,
  requestId: string,
): StudyTopicPerformance[] {
  if (!Array.isArray(items)) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore study topic list failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }
  return items.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.topic !== 'string' ||
      typeof item.attempts_count !== 'number' ||
      typeof item.total_questions !== 'number' ||
      typeof item.total_correct !== 'number' ||
      typeof item.accuracy_percentage !== 'number' ||
      typeof item.average_score_percentage !== 'number' ||
      (item.status !== 'weak' &&
        item.status !== 'moderate' &&
        item.status !== 'strong')
    ) {
      throw new NeuroCoreClientError({
        message: 'NeuroCore study topic entry failed schema validation.',
        code: 'INVALID_RESPONSE',
        httpStatus: 502,
        requestId,
      });
    }
    const status: StudyTopicPerformance['status'] = item.status;
    return {
      topic: item.topic,
      attemptsCount: item.attempts_count,
      totalQuestions: item.total_questions,
      totalCorrect: item.total_correct,
      accuracyPercentage: item.accuracy_percentage,
      averageScorePercentage: item.average_score_percentage,
      status,
    };
  });
}

function parseStudyAnalyzeResponse(
  raw: unknown,
  requestId: string,
): StudyAnalyzeResponse {
  const validTrends = new Set<StudyTrendDirection>([
    'improving',
    'declining',
    'steady',
    'insufficient_data',
  ]);

  if (
    !isRecord(raw) ||
    typeof raw.total_attempts !== 'number' ||
    typeof raw.overall_accuracy_percentage !== 'number' ||
    typeof raw.average_score_percentage !== 'number' ||
    typeof raw.average_duration_seconds !== 'number' ||
    !validTrends.has(raw.trend_direction as StudyTrendDirection) ||
    typeof raw.trend_delta_percentage !== 'number' ||
    !Array.isArray(raw.recommendations)
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore study analysis response failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  const recommendations: StudyRecommendation[] = raw.recommendations.map((item) => {
    if (
      !isRecord(item) ||
      (item.priority !== 'high' &&
        item.priority !== 'medium' &&
        item.priority !== 'low') ||
      typeof item.category !== 'string' ||
      typeof item.message !== 'string' ||
      (item.topic !== null &&
        item.topic !== undefined &&
        typeof item.topic !== 'string')
    ) {
      throw new NeuroCoreClientError({
        message: 'NeuroCore study recommendation entry failed schema validation.',
        code: 'INVALID_RESPONSE',
        httpStatus: 502,
        requestId,
      });
    }
    const priority: StudyRecommendation['priority'] = item.priority;
    return {
      priority,
      category: item.category,
      topic: item.topic ?? null,
      message: item.message,
    };
  });

  return {
    totalAttempts: raw.total_attempts,
    overallAccuracyPercentage: raw.overall_accuracy_percentage,
    averageScorePercentage: raw.average_score_percentage,
    averageDurationSeconds: raw.average_duration_seconds,
    trendDirection: raw.trend_direction as StudyTrendDirection,
    trendDeltaPercentage: raw.trend_delta_percentage,
    strongTopics: parseTopicList(raw.strong_topics, requestId),
    moderateTopics: parseTopicList(raw.moderate_topics, requestId),
    weakTopics: parseTopicList(raw.weak_topics, requestId),
    recommendations,
    requestId,
  };
}

function parseFlashcardScheduleResponse(
  raw: unknown,
  requestId: string,
): FlashcardScheduleResponse {
  const validDiffs = new Set<CardDifficulty>(['easy', 'medium', 'hard']);
  const validMastery = new Set<CardMasteryStatus>([
    'learning',
    'reviewing',
    'mastered',
  ]);

  if (
    !isRecord(raw) ||
    typeof raw.card_id !== 'string' ||
    typeof raw.quality !== 'number' ||
    typeof raw.repetitions !== 'number' ||
    typeof raw.interval_days !== 'number' ||
    typeof raw.ease_factor !== 'number' ||
    !validDiffs.has(raw.difficulty as CardDifficulty) ||
    typeof raw.lapsed !== 'boolean' ||
    !validMastery.has(raw.mastery_status as CardMasteryStatus) ||
    typeof raw.next_review_date !== 'string' ||
    typeof raw.total_reviews !== 'number' ||
    typeof raw.average_quality !== 'number'
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore flashcard schedule response failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  return {
    cardId: raw.card_id,
    quality: raw.quality,
    repetitions: raw.repetitions,
    intervalDays: raw.interval_days,
    easeFactor: raw.ease_factor,
    difficulty: raw.difficulty as CardDifficulty,
    lapsed: raw.lapsed,
    masteryStatus: raw.mastery_status as CardMasteryStatus,
    nextReviewDate: raw.next_review_date,
    totalReviews: raw.total_reviews,
    averageQuality: raw.average_quality,
    requestId,
  };
}

function parseRetrievalRankResponse(
  raw: unknown,
  requestId: string,
): RetrievalRankResponse {
  if (
    !isRecord(raw) ||
    typeof raw.query !== 'string' ||
    !isStringArray(raw.query_tokens) ||
    typeof raw.total_passages_indexed !== 'number' ||
    !Array.isArray(raw.results)
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore retrieval rank response failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  const results = raw.results.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.text !== 'string' ||
      typeof item.score !== 'number' ||
      !Number.isFinite(item.score) ||
      item.score < 0 ||
      !isStringArray(item.matched_terms) ||
      (item.page_number !== null &&
        item.page_number !== undefined &&
        (typeof item.page_number !== 'number' ||
          !Number.isInteger(item.page_number) ||
          item.page_number < 1))
    ) {
      throw new NeuroCoreClientError({
        message: 'NeuroCore ranked passage entry failed schema validation.',
        code: 'INVALID_RESPONSE',
        httpStatus: 502,
        requestId,
      });
    }
    return {
      id: item.id,
      text: item.text,
      pageNumber: item.page_number ?? null,
      score: item.score,
      matchedTerms: item.matched_terms,
      metadata: isRecord(item.metadata) ? item.metadata : {},
    };
  });

  return {
    query: raw.query,
    queryTokens: raw.query_tokens,
    totalPassagesIndexed: raw.total_passages_indexed,
    results,
    requestId,
  };
}

function parseCodingFinding(raw: unknown, requestId: string): CodingFinding {
  if (
    !isRecord(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.category !== 'string' ||
    typeof raw.severity !== 'string' ||
    typeof raw.message !== 'string' ||
    typeof raw.suggestion !== 'string'
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore coding finding entry failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  return {
    id: raw.id,
    category: raw.category as CodingFinding['category'],
    severity: raw.severity as CodingFinding['severity'],
    line: typeof raw.line === 'number' ? raw.line : null,
    column: typeof raw.column === 'number' ? raw.column : null,
    message: raw.message,
    suggestion: raw.suggestion,
  };
}

function parseCodingFunction(raw: unknown, requestId: string): CodingFunctionSummary {
  if (
    !isRecord(raw) ||
    typeof raw.name !== 'string' ||
    !isStringArray(raw.params) ||
    typeof raw.lineno !== 'number' ||
    typeof raw.cyclomatic_complexity !== 'number' ||
    typeof raw.max_loop_depth !== 'number' ||
    typeof raw.has_recursion !== 'boolean'
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore function summary failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  return {
    name: raw.name,
    params: raw.params,
    lineno: raw.lineno,
    cyclomaticComplexity: raw.cyclomatic_complexity,
    maxLoopDepth: raw.max_loop_depth,
    hasRecursion: raw.has_recursion,
    hasDocstring:
      typeof raw.has_docstring === 'boolean' || raw.has_docstring === null
        ? raw.has_docstring
        : null,
  };
}

function parseCodingComplexityPayload(
  raw: unknown,
  requestId: string,
): CodingComplexityResponse {
  const validConfidence = new Set(['medium', 'low', 'unavailable']);
  if (
    !isRecord(raw) ||
    typeof raw.detected_language !== 'string' ||
    typeof raw.supported !== 'boolean' ||
    typeof raw.cyclomatic_complexity !== 'number' ||
    typeof raw.max_loop_nesting_depth !== 'number' ||
    typeof raw.recursion_detected !== 'boolean' ||
    typeof raw.estimated_time_complexity !== 'string' ||
    typeof raw.estimated_space_complexity !== 'string' ||
    typeof raw.is_heuristic !== 'boolean' ||
    !validConfidence.has(String(raw.confidence)) ||
    !isStringArray(raw.rationale) ||
    !Array.isArray(raw.functions) ||
    typeof raw.disclaimer !== 'string'
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore coding complexity response failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  return {
    detectedLanguage: raw.detected_language,
    supported: raw.supported,
    cyclomaticComplexity: raw.cyclomatic_complexity,
    maxLoopNestingDepth: raw.max_loop_nesting_depth,
    recursionDetected: raw.recursion_detected,
    estimatedTimeComplexity: raw.estimated_time_complexity,
    estimatedSpaceComplexity: raw.estimated_space_complexity,
    isHeuristic: raw.is_heuristic,
    confidence: raw.confidence as CodingComplexityResponse['confidence'],
    rationale: raw.rationale,
    functions: raw.functions.map((f) => parseCodingFunction(f, requestId)),
    disclaimer: raw.disclaimer,
    requestId,
  };
}

function parseCodingAnalyzeResponse(
  raw: unknown,
  requestId: string,
): CodingAnalyzeResponse {
  const validModes = new Set(['ast-python', 'lexer-js-ts', 'unsupported-partial']);
  if (
    !isRecord(raw) ||
    typeof raw.requested_language !== 'string' ||
    typeof raw.detected_language !== 'string' ||
    typeof raw.supported !== 'boolean' ||
    !validModes.has(String(raw.analysis_mode)) ||
    (raw.syntax_valid !== null && typeof raw.syntax_valid !== 'boolean') ||
    !isRecord(raw.structure) ||
    typeof raw.structure.total_lines !== 'number' ||
    typeof raw.structure.non_empty_lines !== 'number' ||
    typeof raw.structure.comment_lines !== 'number' ||
    typeof raw.structure.function_count !== 'number' ||
    typeof raw.structure.class_count !== 'number' ||
    typeof raw.structure.import_count !== 'number' ||
    !Array.isArray(raw.structure.functions) ||
    !Array.isArray(raw.findings) ||
    !isStringArray(raw.unsupported_features) ||
    typeof raw.verification_disclaimer !== 'string'
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore coding analysis response failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  const structure: CodingStructureMetrics = {
    totalLines: raw.structure.total_lines,
    nonEmptyLines: raw.structure.non_empty_lines,
    commentLines: raw.structure.comment_lines,
    functionCount: raw.structure.function_count,
    classCount: raw.structure.class_count,
    importCount: raw.structure.import_count,
    functions: raw.structure.functions.map((f) => parseCodingFunction(f, requestId)),
  };

  return {
    requestedLanguage: raw.requested_language,
    detectedLanguage: raw.detected_language,
    supported: raw.supported,
    analysisMode: raw.analysis_mode as CodingAnalyzeResponse['analysisMode'],
    syntaxValid: raw.syntax_valid,
    syntaxError:
      raw.syntax_error !== null && raw.syntax_error !== undefined
        ? parseCodingFinding(raw.syntax_error, requestId)
        : null,
    structure,
    complexity: parseCodingComplexityPayload(raw.complexity, requestId),
    findings: raw.findings.map((f) => parseCodingFinding(f, requestId)),
    unsupportedFeatures: raw.unsupported_features,
    qualityScore: typeof raw.quality_score === 'number' ? raw.quality_score : null,
    verificationDisclaimer: raw.verification_disclaimer,
    requestId,
  };
}

function parseCodingTestCasesResponse(
  raw: unknown,
  requestId: string,
): CodingTestCasesResponse {
  if (
    !isRecord(raw) ||
    typeof raw.detected_language !== 'string' ||
    typeof raw.supported !== 'boolean' ||
    !isStringArray(raw.target_functions) ||
    !Array.isArray(raw.suggestions) ||
    !isStringArray(raw.unsupported_features) ||
    typeof raw.disclaimer !== 'string'
  ) {
    throw new NeuroCoreClientError({
      message: 'NeuroCore coding test-cases response failed schema validation.',
      code: 'INVALID_RESPONSE',
      httpStatus: 502,
      requestId,
    });
  }

  const suggestions: CodingTestCaseSuggestion[] = raw.suggestions.map((item) => {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      typeof item.category !== 'string' ||
      typeof item.title !== 'string' ||
      typeof item.input_description !== 'string' ||
      typeof item.expected_behavior !== 'string' ||
      typeof item.sample_assertion !== 'string'
    ) {
      throw new NeuroCoreClientError({
        message: 'NeuroCore test-case entry failed schema validation.',
        code: 'INVALID_RESPONSE',
        httpStatus: 502,
        requestId,
      });
    }

    return {
      id: item.id,
      targetFunction:
        typeof item.target_function === 'string' ? item.target_function : null,
      category: item.category as CodingTestCaseSuggestion['category'],
      title: item.title,
      inputDescription: item.input_description,
      expectedBehavior: item.expected_behavior,
      sampleAssertion: item.sample_assertion,
    };
  });

  return {
    detectedLanguage: raw.detected_language,
    supported: raw.supported,
    targetFunctions: raw.target_functions,
    suggestions,
    unsupportedFeatures: raw.unsupported_features,
    disclaimer: raw.disclaimer,
    requestId,
  };
}

export function createNeuroCoreClient(
  deps: NeuroCoreClientDeps = {},
): NeuroCoreClient {
  const invokeFetch = deps.fetchFn ?? fetch;
  const readConfig = deps.getConfig ?? getServerConfig;

  function resolveSettings() {
    const config = readConfig();
    const baseUrl = (config.neurocoreBaseUrl?.trim() || DEFAULT_BASE_URL).replace(
      /\/+$/,
      '',
    );
    const secret = config.neurocoreInternalSecret?.trim() || '';
    const timeoutMs =
      typeof config.neurocoreTimeoutMs === 'number' &&
      Number.isFinite(config.neurocoreTimeoutMs) &&
      config.neurocoreTimeoutMs >= 100
        ? config.neurocoreTimeoutMs
        : DEFAULT_TIMEOUT_MS;

    return { baseUrl, secret, timeoutMs };
  }

  async function postInternalJson<T>(
    endpointPath: string,
    payload: unknown,
    parser: (raw: unknown, requestId: string) => T,
    options?: NeuroCoreRequestOptions,
  ): Promise<T> {
    const { baseUrl, secret, timeoutMs } = resolveSettings();
    const requestId = sanitizeRequestId(options?.requestId);

    if (!secret || !isValidHttpUrl(baseUrl)) {
      throw new NeuroCoreClientError({
        message: !secret
          ? 'NeuroCore internal authentication is not configured.'
          : 'NeuroCore base URL is invalid.',
        code: 'NOT_CONFIGURED',
        httpStatus: 503,
        requestId,
      });
    }

    let response: Response;
    try {
      response = await invokeFetch(`${baseUrl}${endpointPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-NeuroCore-Secret': secret,
          'X-Request-Id': requestId,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (isTimeoutError(err)) {
        throw new NeuroCoreClientError({
          message: `NeuroCore request timed out after ${timeoutMs}ms.`,
          code: 'TIMEOUT',
          httpStatus: 504,
          requestId,
        });
      }
      if (isConnectionRefusedError(err)) {
        throw new NeuroCoreClientError({
          message: 'NeuroCore service is offline or refused connection.',
          code: 'UNAVAILABLE',
          httpStatus: 502,
          requestId,
        });
      }
      throw new NeuroCoreClientError({
        message: 'Unable to reach NeuroCore internal service.',
        code: 'UNAVAILABLE',
        httpStatus: 502,
        requestId,
      });
    }

    const echoedReqId = sanitizeRequestId(
      response.headers.get('x-request-id') ?? requestId,
    );

    if (response.status === 401 || response.status === 403) {
      throw new NeuroCoreClientError({
        message: 'NeuroCore rejected the internal authentication credential.',
        code: 'AUTH_FAILED',
        httpStatus: 502,
        requestId: echoedReqId,
      });
    }

    if (response.status === 503) {
      throw new NeuroCoreClientError({
        message: 'NeuroCore service authentication is not configured.',
        code: 'NOT_CONFIGURED',
        httpStatus: 503,
        requestId: echoedReqId,
      });
    }

    if (response.status === 400 || response.status === 422 || response.status === 413) {
      const errorJson = await response.json().catch(() => null);
      const detail =
        extractFastApiDetail(errorJson, secret) ??
        `NeuroCore rejected input validation (HTTP ${response.status}).`;
      throw new NeuroCoreClientError({
        message: detail,
        code: 'UPSTREAM_VALIDATION',
        httpStatus: response.status,
        requestId: echoedReqId,
      });
    }

    if (!response.ok) {
      throw new NeuroCoreClientError({
        message: `NeuroCore returned HTTP ${response.status}.`,
        code: 'UNAVAILABLE',
        httpStatus: 502,
        requestId: echoedReqId,
      });
    }

    let rawBody: unknown;
    try {
      rawBody = await response.json();
    } catch {
      throw new NeuroCoreClientError({
        message: 'NeuroCore returned malformed JSON.',
        code: 'INVALID_RESPONSE',
        httpStatus: 502,
        requestId: echoedReqId,
      });
    }

    return parser(rawBody, echoedReqId);
  }

  return {
    async getStatus(): Promise<NeuroCoreHealthReport> {
      const { baseUrl, secret, timeoutMs } = resolveSettings();

      if (!secret || !isValidHttpUrl(baseUrl)) {
        return {
          status: 'not_configured',
          engine: 'neurocore',
          configured: false,
          reachable: false,
          authenticated: false,
          reason: !secret
            ? 'NEUROCORE_INTERNAL_SECRET is not configured on Express.'
            : 'NEUROCORE_BASE_URL is not a valid HTTP(S) URL.',
        };
      }

      const requestId = crypto.randomUUID();
      const targetUrl = `${baseUrl}/internal/v1/status`;
      const startedAt = Date.now();

      let response: Response;
      try {
        response = await invokeFetch(targetUrl, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'X-NeuroCore-Secret': secret,
            'X-Request-Id': requestId,
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (err) {
        const latencyMs = Math.max(0, Date.now() - startedAt);

        if (isTimeoutError(err)) {
          return {
            status: 'unavailable',
            engine: 'neurocore',
            configured: true,
            reachable: false,
            authenticated: false,
            latencyMs,
            requestId,
            reason: scrubSecret(
              `NeuroCore request timed out after ${timeoutMs}ms.`,
              secret,
            ),
          };
        }

        if (isConnectionRefusedError(err)) {
          return {
            status: 'unavailable',
            engine: 'neurocore',
            configured: true,
            reachable: false,
            authenticated: false,
            latencyMs,
            requestId,
            reason: 'NeuroCore service refused connection or is offline.',
          };
        }

        return {
          status: 'unavailable',
          engine: 'neurocore',
          configured: true,
          reachable: false,
          authenticated: false,
          latencyMs,
          requestId,
          reason: 'Unable to reach NeuroCore internal service.',
        };
      }

      const latencyMs = Math.max(0, Date.now() - startedAt);

      if (response.status === 401 || response.status === 403) {
        return {
          status: 'unavailable',
          engine: 'neurocore',
          configured: true,
          reachable: true,
          authenticated: false,
          latencyMs,
          requestId,
          reason: 'NeuroCore rejected the internal authentication credential.',
        };
      }

      if (response.status === 503) {
        return {
          status: 'unavailable',
          engine: 'neurocore',
          configured: true,
          reachable: true,
          authenticated: false,
          latencyMs,
          requestId,
          reason:
            'NeuroCore internal authentication is not configured on the Python service.',
        };
      }

      if (!response.ok) {
        return {
          status: 'unavailable',
          engine: 'neurocore',
          configured: true,
          reachable: true,
          authenticated: false,
          latencyMs,
          requestId,
          reason: `NeuroCore returned HTTP ${response.status}.`,
        };
      }

      let rawBody: unknown;
      try {
        rawBody = await response.json();
      } catch {
        return {
          status: 'unavailable',
          engine: 'neurocore',
          configured: true,
          reachable: true,
          authenticated: false,
          latencyMs,
          requestId,
          reason: 'NeuroCore returned malformed JSON.',
        };
      }

      if (!validateStatusPayload(rawBody)) {
        return {
          status: 'unavailable',
          engine: 'neurocore',
          configured: true,
          reachable: true,
          authenticated: false,
          latencyMs,
          requestId,
          reason: 'NeuroCore returned an invalid status payload schema.',
        };
      }

      const echoedId =
        typeof rawBody.request_id === 'string' && rawBody.request_id.trim()
          ? scrubSecret(rawBody.request_id.trim(), secret)
          : requestId;

      return {
        status: 'connected',
        engine: 'neurocore',
        configured: true,
        reachable: true,
        authenticated: true,
        version: rawBody.version,
        capabilities: rawBody.capabilities,
        latencyMs,
        requestId: echoedId,
      };
    },

    async solveMath(input, options) {
      return postInternalJson(
        '/internal/v1/math/solve',
        {
          expression: input.expression,
          operation: input.operation ?? 'simplify',
          variable: input.variable ?? 'x',
        },
        parseMathResponse,
        options,
      );
    },

    async scoreQuiz(input, options) {
      return postInternalJson(
        '/internal/v1/quiz/score',
        {
          questions: input.questions.map((q) => ({
            id: q.id,
            question: q.question,
            options: q.options,
            correct_answer: q.correctAnswer,
            topic: q.topic ?? 'General',
            difficulty: q.difficulty ?? 'Intermediate',
          })),
          answers: input.answers,
        },
        parseQuizScoreResponse,
        options,
      );
    },

    async analyzeStudy(input, options) {
      return postInternalJson(
        '/internal/v1/study/analyze',
        {
          attempts: input.attempts.map((a) => ({
            topic: a.topic,
            total_questions: a.totalQuestions,
            correct_count: a.correctCount,
            unanswered_count: a.unansweredCount ?? 0,
            score_percentage: a.scorePercentage,
            duration_seconds: a.durationSeconds ?? 0,
            difficulty: a.difficulty ?? 'Intermediate',
            created_at: a.createdAt,
          })),
          ...(input.weakThresholdPct !== undefined
            ? { weak_threshold_pct: input.weakThresholdPct }
            : {}),
          ...(input.strongThresholdPct !== undefined
            ? { strong_threshold_pct: input.strongThresholdPct }
            : {}),
        },
        parseStudyAnalyzeResponse,
        options,
      );
    },

    async scheduleFlashcard(input, options) {
      return postInternalJson(
        '/internal/v1/flashcards/schedule',
        {
          card_id: input.cardId,
          quality: input.quality,
          repetitions: input.repetitions ?? 0,
          interval_days: input.intervalDays ?? 0,
          ease_factor: input.easeFactor ?? 2.5,
          difficulty: input.difficulty ?? 'medium',
          ...(input.reviewedAt ? { reviewed_at: input.reviewedAt } : {}),
          review_history: (input.reviewHistory ?? []).map((entry) => ({
            quality: entry.quality,
            reviewed_at: entry.reviewedAt,
            interval_days: entry.intervalDays,
          })),
        },
        parseFlashcardScheduleResponse,
        options,
      );
    },

    async rankRetrieval(input, options) {
      return postInternalJson(
        '/internal/v1/retrieval/rank',
        {
          query: input.query,
          passages: input.passages.map((p) => ({
            id: p.id,
            text: p.text,
            ...(p.pageNumber !== undefined ? { page_number: p.pageNumber } : {}),
            ...(p.metadata ? { metadata: p.metadata } : {}),
          })),
          ...(input.topK !== undefined ? { top_k: input.topK } : {}),
          ...(input.k1 !== undefined ? { k1: input.k1 } : {}),
          ...(input.b !== undefined ? { b: input.b } : {}),
          ...(input.minScore !== undefined ? { min_score: input.minScore } : {}),
        },
        parseRetrievalRankResponse,
        options,
      );
    },

    async analyzeCode(input, options) {
      return postInternalJson(
        '/internal/v1/coding/analyze',
        {
          code: input.code,
          language: input.language ?? 'auto',
        },
        parseCodingAnalyzeResponse,
        options,
      );
    },

    async estimateCodeComplexity(input, options) {
      return postInternalJson(
        '/internal/v1/coding/complexity',
        {
          code: input.code,
          language: input.language ?? 'auto',
        },
        parseCodingComplexityPayload,
        options,
      );
    },

    async generateCodeTestCases(input, options) {
      return postInternalJson(
        '/internal/v1/coding/test-cases',
        {
          code: input.code,
          language: input.language ?? 'auto',
          ...(input.maxCases !== undefined ? { max_cases: input.maxCases } : {}),
        },
        parseCodingTestCasesResponse,
        options,
      );
    },
  };
}
