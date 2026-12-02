export type MathOperation = 'evaluate' | 'simplify' | 'solve';

export interface MathSolveRequest {
  expression: string;
  operation?: MathOperation;
  variable?: string;
}

export interface MathSolveResponse {
  operation: MathOperation;
  inputExpression: string;
  normalizedExpression: string;
  result: string;
  numericValue: number | null;
  solutions: string[];
  variables: string[];
  requestId: string;
}

export interface NeuroCoreQuizQuestionInput {
  id: string;
  question: string;
  options: string[];
  correctAnswer: string;
  topic?: string;
  difficulty?: string;
}

export interface NeuroCoreQuizScoreRequest {
  questions: NeuroCoreQuizQuestionInput[];
  answers: Record<string, string>;
}

export interface NeuroCoreQuizQuestionGrade {
  questionId: string;
  topic: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  isUnanswered: boolean;
}

export interface NeuroCoreTopicScoreStats {
  topic: string;
  total: number;
  correct: number;
  incorrect: number;
  unanswered: number;
  accuracyPercentage: number;
}

export interface NeuroCoreQuizScoreResponse {
  totalQuestions: number;
  correctCount: number;
  incorrectCount: number;
  unansweredCount: number;
  scorePercentage: number;
  accuracyRatio: number;
  questionGrades: NeuroCoreQuizQuestionGrade[];
  topicBreakdown: NeuroCoreTopicScoreStats[];
  requestId: string;
}

export type StudyTrendDirection =
  | 'improving'
  | 'declining'
  | 'steady'
  | 'insufficient_data';

export interface StudyAttemptInput {
  topic: string;
  totalQuestions: number;
  correctCount: number;
  unansweredCount?: number;
  scorePercentage: number;
  durationSeconds?: number;
  difficulty?: string;
  createdAt: string;
}

export interface StudyAnalyzeRequest {
  attempts: StudyAttemptInput[];
  weakThresholdPct?: number;
  strongThresholdPct?: number;
}

export interface StudyTopicPerformance {
  topic: string;
  attemptsCount: number;
  totalQuestions: number;
  totalCorrect: number;
  accuracyPercentage: number;
  averageScorePercentage: number;
  status: 'weak' | 'moderate' | 'strong';
}

export interface StudyRecommendation {
  priority: 'high' | 'medium' | 'low';
  category: string;
  topic: string | null;
  message: string;
}

export interface StudyAnalyzeResponse {
  totalAttempts: number;
  overallAccuracyPercentage: number;
  averageScorePercentage: number;
  averageDurationSeconds: number;
  trendDirection: StudyTrendDirection;
  trendDeltaPercentage: number;
  strongTopics: StudyTopicPerformance[];
  moderateTopics: StudyTopicPerformance[];
  weakTopics: StudyTopicPerformance[];
  recommendations: StudyRecommendation[];
  requestId: string;
}

export type CardDifficulty = 'easy' | 'medium' | 'hard';
export type CardMasteryStatus = 'learning' | 'reviewing' | 'mastered';

export interface FlashcardReviewHistoryEntry {
  quality: number;
  reviewedAt: string;
  intervalDays: number;
}

export interface FlashcardScheduleRequest {
  cardId: string;
  quality: number;
  repetitions?: number;
  intervalDays?: number;
  easeFactor?: number;
  difficulty?: CardDifficulty;
  reviewedAt?: string;
  reviewHistory?: FlashcardReviewHistoryEntry[];
}

export interface FlashcardScheduleResponse {
  cardId: string;
  quality: number;
  repetitions: number;
  intervalDays: number;
  easeFactor: number;
  difficulty: CardDifficulty;
  lapsed: boolean;
  masteryStatus: CardMasteryStatus;
  nextReviewDate: string;
  totalReviews: number;
  averageQuality: number;
  requestId: string;
}

export interface RetrievalPassageInput {
  id: string;
  text: string;
  pageNumber?: number;
  metadata?: Record<string, unknown>;
}

export interface RetrievalRankRequest {
  query: string;
  passages: RetrievalPassageInput[];
  topK?: number;
  k1?: number;
  b?: number;
  minScore?: number;
}

export interface RetrievalScoredPassage {
  id: string;
  text: string;
  pageNumber: number | null;
  score: number;
  matchedTerms: string[];
  metadata: Record<string, unknown>;
}

export interface RetrievalRankResponse {
  query: string;
  queryTokens: string[];
  totalPassagesIndexed: number;
  results: RetrievalScoredPassage[];
  requestId: string;
}

export type CodingFindingCategory =
  | 'syntax'
  | 'security'
  | 'bug-risk'
  | 'quality'
  | 'prompt-injection-comment'
  | 'unsupported-language';

export type CodingSeverityLevel = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type CodingTestCaseCategory =
  | 'happy-path'
  | 'edge-case'
  | 'boundary'
  | 'invalid-input';

export interface CodingBaseRequest {
  code: string;
  language?: string;
}

export interface CodingTestCasesRequest extends CodingBaseRequest {
  maxCases?: number;
}

export interface CodingFinding {
  id: string;
  category: CodingFindingCategory;
  severity: CodingSeverityLevel;
  line: number | null;
  column?: number | null;
  message: string;
  suggestion: string;
}

export interface CodingFunctionSummary {
  name: string;
  params: string[];
  lineno: number;
  cyclomaticComplexity: number;
  maxLoopDepth: number;
  hasRecursion: boolean;
  hasDocstring?: boolean | null;
}

export interface CodingStructureMetrics {
  totalLines: number;
  nonEmptyLines: number;
  commentLines: number;
  functionCount: number;
  classCount: number;
  importCount: number;
  functions: CodingFunctionSummary[];
}

export interface CodingComplexityResponse {
  detectedLanguage: string;
  supported: boolean;
  cyclomaticComplexity: number;
  maxLoopNestingDepth: number;
  recursionDetected: boolean;
  estimatedTimeComplexity: string;
  estimatedSpaceComplexity: string;
  isHeuristic: boolean;
  confidence: 'medium' | 'low' | 'unavailable';
  rationale: string[];
  functions: CodingFunctionSummary[];
  disclaimer: string;
  requestId: string;
}

export interface CodingAnalyzeResponse {
  requestedLanguage: string;
  detectedLanguage: string;
  supported: boolean;
  analysisMode: 'ast-python' | 'lexer-js-ts' | 'unsupported-partial';
  syntaxValid: boolean | null;
  syntaxError: CodingFinding | null;
  structure: CodingStructureMetrics;
  complexity: CodingComplexityResponse;
  findings: CodingFinding[];
  unsupportedFeatures: string[];
  qualityScore: number | null;
  verificationDisclaimer: string;
  requestId: string;
}

export interface CodingTestCaseSuggestion {
  id: string;
  targetFunction: string | null;
  category: CodingTestCaseCategory;
  title: string;
  inputDescription: string;
  expectedBehavior: string;
  sampleAssertion: string;
}

export interface CodingTestCasesResponse {
  detectedLanguage: string;
  supported: boolean;
  targetFunctions: string[];
  suggestions: CodingTestCaseSuggestion[];
  unsupportedFeatures: string[];
  disclaimer: string;
  requestId: string;
}
