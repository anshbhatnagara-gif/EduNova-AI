import type { AiProviderName, ProviderPreference } from './ai';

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

export interface QuizQuestionWithKey extends QuizQuestionPublic {
  correctAnswer: string;
  explanation: string;
}

export interface StoredQuizSession {
  quizId: string;
  quizToken: string;
  topic: string;
  sourceMaterial: string;
  questionFormat: QuizFormat;
  difficulty: QuizDifficulty;
  language: QuizLanguage;
  questionCount: number;
  questions: QuizQuestionWithKey[];
  providerUsed: AiProviderName;
  primaryProvider: AiProviderName;
  fallbackUsed: boolean;
  routingReason: string;
  model: string;
  createdAt: number;
  submittedAt?: number;
}

export interface GenerateQuizInput {
  topic: string;
  sourceMaterial?: string;
  questionFormat: QuizFormat;
  difficulty: QuizDifficulty;
  questionCount: QuizQuestionCount;
  language: QuizLanguage;
  provider?: ProviderPreference;
  avoidQuestions?: string[];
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
  modelAnswer?: string;
  explanation: string;
  isCorrect: boolean;
  isUnanswered: boolean;
  marks?: number;
  maxMarks?: number;
  missingConcepts?: string[];
  aiFeedback?: string;
}

export interface EvaluateQuizInput {
  quizId: string;
  quizToken: string;
  answers: Record<string, string>;
  durationSeconds: number;
  provider?: ProviderPreference;
}

export interface QuizTopicBreakdown {
  topic: string;
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  accuracyPercentage: number;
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
  mcqScoringEngine?: 'neurocore' | 'local-fallback';
  topicBreakdown?: QuizTopicBreakdown[];
}

export interface AdaptiveQuizRecommendation {
  topic: string;
  suggestedDifficulty: QuizDifficulty;
  suggestedFormat: QuizFormat;
  suggestedQuestionCount: QuizQuestionCount;
  reason: string;
  basis: 'weak-topic' | 'moderate-topic' | 'advancement' | 'baseline';
  historyBacked: boolean;
}

export interface QuizAnalyticsResponse {
  historyBacked: boolean;
  storageBackend: 'supabase' | 'server-store';
  analyticsEngine: 'neurocore' | 'local-fallback';
  totalAttempts: number;
  overallAccuracyPercentage: number;
  averageScorePercentage: number;
  averageDurationSeconds: number;
  trendDirection: 'improving' | 'declining' | 'steady' | 'insufficient_data';
  trendDeltaPercentage: number;
  topicPerformance: Array<{
    topic: string;
    attemptsCount: number;
    totalQuestions: number;
    totalCorrect: number;
    accuracyPercentage: number;
    averageScorePercentage: number;
    status: 'weak' | 'moderate' | 'strong';
  }>;
  strongTopics: Array<{
    topic: string;
    attemptsCount: number;
    totalQuestions: number;
    totalCorrect: number;
    accuracyPercentage: number;
    averageScorePercentage: number;
    status: 'weak' | 'moderate' | 'strong';
  }>;
  moderateTopics: Array<{
    topic: string;
    attemptsCount: number;
    totalQuestions: number;
    totalCorrect: number;
    accuracyPercentage: number;
    averageScorePercentage: number;
    status: 'weak' | 'moderate' | 'strong';
  }>;
  weakTopics: Array<{
    topic: string;
    attemptsCount: number;
    totalQuestions: number;
    totalCorrect: number;
    accuracyPercentage: number;
    averageScorePercentage: number;
    status: 'weak' | 'moderate' | 'strong';
  }>;
  recommendations: Array<{
    priority: 'high' | 'medium' | 'low';
    category: string;
    topic: string | null;
    message: string;
  }>;
  adaptiveRecommendations: AdaptiveQuizRecommendation[];
  recentQuestionCountTracked: number;
  requestId?: string;
}

export interface QuizHistoryRecord {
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

export type CreateQuizHistoryInput = Omit<
  QuizHistoryRecord,
  'id' | 'userId' | 'createdAt'
>;
