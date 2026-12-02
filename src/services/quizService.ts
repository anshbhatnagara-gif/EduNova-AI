import type { AiProviderName, ProviderPreference } from './aiService';

export const QUIZ_FORMATS = [
  'Multiple Choice (MCQ)',
  'Short Concept',
  'Mixed',
] as const;

export type QuizFormat = (typeof QUIZ_FORMATS)[number];

export const QUIZ_DIFFICULTIES = [
  'Foundational',
  'Intermediate',
  'Exam Challenge',
] as const;

export type QuizDifficulty = (typeof QUIZ_DIFFICULTIES)[number];

export const QUIZ_QUESTION_COUNTS = [5, 10, 15, 20] as const;
export type QuizQuestionCount = (typeof QUIZ_QUESTION_COUNTS)[number];

export type QuizLanguage = 'en' | 'hi';
export type QuizQuestionKind = 'mcq' | 'short';

export interface QuizQuestionPublic {
  id: string;
  type: QuizQuestionKind;
  difficulty: QuizDifficulty;
  question: string;
  options: string[];
}

export interface GenerateQuizParams {
  topic: string;
  sourceMaterial?: string;
  questionFormat: QuizFormat;
  difficulty: QuizDifficulty;
  questionCount: QuizQuestionCount;
  language: QuizLanguage;
  provider: ProviderPreference;
  accessToken?: string;
}

export interface GenerateQuizResponse {
  quizId: string;
  quizToken: string;
  topic: string;
  questionFormat: QuizFormat;
  difficulty: QuizDifficulty;
  language: QuizLanguage;
  questionCount: number;
  questions: QuizQuestionPublic[];
  providerUsed: AiProviderName;
  primaryProvider: AiProviderName;
  fallbackUsed: boolean;
  fallbackReason?: string;
  routingReason: string;
  model: string;
}

export interface QuizQuestionReview {
  questionId: string;
  type: QuizQuestionKind;
  difficulty: QuizDifficulty;
  question: string;
  options: string[];
  userAnswer: string;
  correctAnswer: string;
  explanation: string;
  isCorrect: boolean;
  isUnanswered: boolean;
  aiFeedback?: string;
}

export interface EvaluateQuizResponse {
  quizId: string;
  topic: string;
  questionFormat: QuizFormat;
  difficulty: QuizDifficulty;
  language: QuizLanguage;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  scorePercentage: number;
  durationSeconds: number;
  performanceSummary: string;
  reviews: QuizQuestionReview[];
  evaluationProviderUsed?: AiProviderName;
  evaluationFallbackUsed?: boolean;
}

export interface QuizHistoryItem {
  id: string;
  userId: string;
  quizId: string;
  topic: string;
  questionFormat: QuizFormat;
  difficulty: QuizDifficulty;
  language: QuizLanguage;
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  scorePercentage: number;
  durationSeconds: number;
  performanceSummary: string;
  reviews: QuizQuestionReview[];
  providerUsed?: AiProviderName;
  model?: string;
  createdAt: string;
}

function buildHeaders(accessToken?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

async function parseJsonOrThrow<T>(
  response: Response,
  fallbackError: string,
): Promise<T> {
  const data = (await response.json().catch(() => null)) as
    | (T & { error?: string })
    | null;

  if (!response.ok) {
    throw new Error(
      data?.error || `${fallbackError} (status ${response.status}).`,
    );
  }

  if (!data) {
    throw new Error('Server returned an unexpected empty response.');
  }

  return data;
}

export function formatQuizDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export async function generatePracticeQuiz(
  params: GenerateQuizParams,
): Promise<GenerateQuizResponse> {
  let response: Response;
  try {
    response = await fetch('/api/quiz/generate', {
      method: 'POST',
      headers: buildHeaders(params.accessToken),
      body: JSON.stringify({
        topic: params.topic,
        sourceMaterial: params.sourceMaterial ?? '',
        questionFormat: params.questionFormat,
        difficulty: params.difficulty,
        questionCount: params.questionCount,
        language: params.language,
        provider: params.provider,
      }),
    });
  } catch {
    throw new Error(
      'Unable to reach the Quiz AI backend server. Make sure the backend server is running on port 3001.',
    );
  }

  return parseJsonOrThrow<GenerateQuizResponse>(
    response,
    'Quiz generation failed',
  );
}

export async function evaluatePracticeQuiz(params: {
  quizId: string;
  quizToken: string;
  answers: Record<string, string>;
  durationSeconds: number;
  provider?: ProviderPreference;
  accessToken?: string;
}): Promise<EvaluateQuizResponse> {
  let response: Response;
  try {
    response = await fetch('/api/quiz/evaluate', {
      method: 'POST',
      headers: buildHeaders(params.accessToken),
      body: JSON.stringify({
        quizId: params.quizId,
        quizToken: params.quizToken,
        answers: params.answers,
        durationSeconds: params.durationSeconds,
        provider: params.provider ?? 'auto',
      }),
    });
  } catch {
    throw new Error('Unable to reach the backend server to evaluate quiz.');
  }

  return parseJsonOrThrow<EvaluateQuizResponse>(
    response,
    'Quiz evaluation failed',
  );
}

export async function retakePracticeQuiz(params: {
  quizId: string;
  quizToken: string;
  accessToken?: string;
}): Promise<GenerateQuizResponse> {
  const response = await fetch('/api/quiz/retake', {
    method: 'POST',
    headers: buildHeaders(params.accessToken),
    body: JSON.stringify({
      quizId: params.quizId,
      quizToken: params.quizToken,
    }),
  });

  return parseJsonOrThrow<GenerateQuizResponse>(
    response,
    'Quiz retake initialization failed',
  );
}

export async function listQuizHistory(accessToken?: string): Promise<{
  history: QuizHistoryItem[];
}> {
  let response: Response;
  try {
    response = await fetch('/api/quiz/history', {
      method: 'GET',
      headers: buildHeaders(accessToken),
    });
  } catch {
    throw new Error('Unable to load quiz history from backend.');
  }

  return parseJsonOrThrow<{ history: QuizHistoryItem[] }>(
    response,
    'Failed to load quiz history',
  );
}

export async function saveQuizHistory(params: {
  evaluation: EvaluateQuizResponse;
  providerUsed?: AiProviderName;
  model?: string;
  accessToken?: string;
}): Promise<{ attempt: QuizHistoryItem }> {
  const { evaluation, providerUsed, model, accessToken } = params;
  let response: Response;
  try {
    response = await fetch('/api/quiz/history', {
      method: 'POST',
      headers: buildHeaders(accessToken),
      body: JSON.stringify({
        quizId: evaluation.quizId,
        topic: evaluation.topic,
        questionFormat: evaluation.questionFormat,
        difficulty: evaluation.difficulty,
        language: evaluation.language,
        totalQuestions: evaluation.totalQuestions,
        correctCount: evaluation.correctCount,
        incorrectCount: evaluation.incorrectCount,
        unansweredCount: evaluation.unansweredCount,
        scorePercentage: evaluation.scorePercentage,
        durationSeconds: evaluation.durationSeconds,
        performanceSummary: evaluation.performanceSummary,
        reviews: evaluation.reviews,
        providerUsed,
        model,
      }),
    });
  } catch {
    throw new Error('Unable to reach the backend server to save attempt.');
  }

  return parseJsonOrThrow<{ attempt: QuizHistoryItem }>(
    response,
    'Failed to save quiz attempt',
  );
}

export async function getQuizHistoryAttempt(
  attemptId: string,
  accessToken?: string,
): Promise<{ attempt: QuizHistoryItem }> {
  let response: Response;
  try {
    response = await fetch(
      `/api/quiz/history/${encodeURIComponent(attemptId)}`,
      {
        method: 'GET',
        headers: buildHeaders(accessToken),
      },
    );
  } catch {
    throw new Error('Unable to reach the backend server.');
  }

  return parseJsonOrThrow<{ attempt: QuizHistoryItem }>(
    response,
    'Failed to fetch quiz attempt details',
  );
}
