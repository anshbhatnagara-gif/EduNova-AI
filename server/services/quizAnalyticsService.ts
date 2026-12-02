import type {
  StudyAnalyzeResponse,
  StudyAttemptInput,
  StudyRecommendation,
  StudyTopicPerformance,
  StudyTrendDirection,
} from '../types/neurocore';
import type {
  AdaptiveQuizRecommendation,
  QuizAnalyticsResponse,
  QuizHistoryRecord,
} from '../types/quiz';
import type { NeuroCoreClient } from './neurocoreClient';

function computeLocalStudyAnalytics(
  attempts: StudyAttemptInput[],
): Omit<StudyAnalyzeResponse, 'requestId'> {
  if (attempts.length === 0) {
    return {
      totalAttempts: 0,
      overallAccuracyPercentage: 0,
      averageScorePercentage: 0,
      averageDurationSeconds: 0,
      trendDirection: 'insufficient_data',
      trendDeltaPercentage: 0,
      strongTopics: [],
      moderateTopics: [],
      weakTopics: [],
      recommendations: [
        {
          priority: 'medium',
          category: 'getting-started',
          topic: null,
          message:
            'Complete your first practice quiz to unlock topic strengths, accuracy trends, and tailored study recommendations.',
        },
      ],
    };
  }

  const ordered = [...attempts].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
  const totalAttempts = ordered.length;
  const totalQ = ordered.reduce((s, a) => s + a.totalQuestions, 0);
  const totalCorrect = ordered.reduce(
    (s, a) => s + Math.min(a.correctCount, a.totalQuestions),
    0,
  );
  const overallAccuracy =
    totalQ > 0 ? Math.round((totalCorrect / totalQ) * 10000) / 100 : 0;
  const avgScore =
    Math.round(
      (ordered.reduce((s, a) => s + a.scorePercentage, 0) / totalAttempts) *
        100,
    ) / 100;
  const avgDuration =
    Math.round(
      (ordered.reduce((s, a) => s + (a.durationSeconds ?? 0), 0) /
        totalAttempts) *
        100,
    ) / 100;

  let trendDirection: StudyTrendDirection = 'insufficient_data';
  let trendDelta = 0;
  if (totalAttempts >= 2) {
    const mid = Math.max(1, Math.floor(totalAttempts / 2));
    const baseline = ordered.slice(0, mid);
    const recent = ordered.slice(mid);
    const baseAvg =
      baseline.reduce((s, a) => s + a.scorePercentage, 0) / baseline.length;
    const recAvg =
      recent.reduce((s, a) => s + a.scorePercentage, 0) / recent.length;
    trendDelta = Math.round((recAvg - baseAvg) * 100) / 100;
    if (trendDelta >= 4) trendDirection = 'improving';
    else if (trendDelta <= -4) trendDirection = 'declining';
    else trendDirection = 'steady';
  }

  const map = new Map<
    string,
    { label: string; attempts: number; q: number; correct: number; scoreSum: number }
  >();
  for (const a of ordered) {
    const key = a.topic.trim().toLowerCase();
    const bucket = map.get(key) ?? {
      label: a.topic.trim(),
      attempts: 0,
      q: 0,
      correct: 0,
      scoreSum: 0,
    };
    bucket.attempts += 1;
    bucket.q += a.totalQuestions;
    bucket.correct += Math.min(a.correctCount, a.totalQuestions);
    bucket.scoreSum += a.scorePercentage;
    map.set(key, bucket);
  }

  const weakTopics: StudyTopicPerformance[] = [];
  const moderateTopics: StudyTopicPerformance[] = [];
  const strongTopics: StudyTopicPerformance[] = [];

  for (const bucket of map.values()) {
    const acc =
      bucket.q > 0 ? Math.round((bucket.correct / bucket.q) * 10000) / 100 : 0;
    const avgTopicScore =
      Math.round((bucket.scoreSum / bucket.attempts) * 100) / 100;
    const status = acc < 60 ? 'weak' : acc >= 80 ? 'strong' : 'moderate';
    const item: StudyTopicPerformance = {
      topic: bucket.label,
      attemptsCount: bucket.attempts,
      totalQuestions: bucket.q,
      totalCorrect: bucket.correct,
      accuracyPercentage: acc,
      averageScorePercentage: avgTopicScore,
      status,
    };
    if (status === 'weak') weakTopics.push(item);
    else if (status === 'strong') strongTopics.push(item);
    else moderateTopics.push(item);
  }

  weakTopics.sort((a, b) => a.accuracyPercentage - b.accuracyPercentage);
  moderateTopics.sort((a, b) => a.accuracyPercentage - b.accuracyPercentage);
  strongTopics.sort((a, b) => b.accuracyPercentage - a.accuracyPercentage);

  const recommendations: StudyRecommendation[] = [];
  for (const weak of weakTopics.slice(0, 3)) {
    recommendations.push({
      priority: 'high',
      category: 'remediation',
      topic: weak.topic,
      message: `Prioritize '${weak.topic}' (${weak.accuracyPercentage}% accuracy) with targeted revision and a Foundational quiz.`,
    });
  }
  if (trendDirection === 'declining') {
    recommendations.push({
      priority: 'high',
      category: 'trend-alert',
      topic: null,
      message: `Recent scores declined by ${Math.abs(trendDelta)} percentage points. Review missed explanations carefully.`,
    });
  }

  return {
    totalAttempts,
    overallAccuracyPercentage: overallAccuracy,
    averageScorePercentage: avgScore,
    averageDurationSeconds: avgDuration,
    trendDirection,
    trendDeltaPercentage: trendDelta,
    strongTopics,
    moderateTopics,
    weakTopics,
    recommendations,
  };
}

export function buildAdaptiveQuizRecommendations(
  analysis: Pick<
    StudyAnalyzeResponse,
    'totalAttempts' | 'weakTopics' | 'moderateTopics' | 'strongTopics'
  >,
): AdaptiveQuizRecommendation[] {
  if (analysis.totalAttempts === 0) {
    return [
      {
        topic: 'Core Syllabus Fundamentals',
        suggestedDifficulty: 'Foundational',
        suggestedFormat: 'Multiple Choice (MCQ)',
        suggestedQuestionCount: 5,
        reason:
          'No persisted quiz history exists yet. Complete a baseline quiz to unlock adaptive weak-topic targeting.',
        basis: 'baseline',
        historyBacked: false,
      },
    ];
  }

  const recs: AdaptiveQuizRecommendation[] = [];

  for (const weak of analysis.weakTopics.slice(0, 3)) {
    const suggestedDifficulty =
      weak.accuracyPercentage < 45 ? 'Foundational' : 'Intermediate';
    recs.push({
      topic: weak.topic,
      suggestedDifficulty,
      suggestedFormat:
        weak.accuracyPercentage < 45 ? 'Multiple Choice (MCQ)' : 'Mixed',
      suggestedQuestionCount: 5,
      reason: `Based on ${weak.attemptsCount} saved attempt(s) with ${weak.accuracyPercentage}% accuracy on '${weak.topic}', rebuilding at ${suggestedDifficulty} difficulty is recommended.`,
      basis: 'weak-topic',
      historyBacked: true,
    });
  }

  for (const mod of analysis.moderateTopics.slice(0, 2)) {
    recs.push({
      topic: mod.topic,
      suggestedDifficulty: 'Intermediate',
      suggestedFormat: 'Mixed',
      suggestedQuestionCount: 10,
      reason: `'${mod.topic}' is at ${mod.accuracyPercentage}% accuracy across ${mod.attemptsCount} attempt(s). Mixed Intermediate practice strengthens recall.`,
      basis: 'moderate-topic',
      historyBacked: true,
    });
  }

  if (recs.length === 0 && analysis.strongTopics.length > 0) {
    const top = analysis.strongTopics[0];
    recs.push({
      topic: top.topic,
      suggestedDifficulty: 'Exam Challenge',
      suggestedFormat: 'Mixed',
      suggestedQuestionCount: 10,
      reason: `High mastery observed on '${top.topic}' (${top.accuracyPercentage}% accuracy). Step up to Exam Challenge questions.`,
      basis: 'advancement',
      historyBacked: true,
    });
  }

  return recs;
}

export function extractRecentTopicQuestions(
  history: QuizHistoryRecord[],
  topic: string,
  limit = 8,
): string[] {
  const target = topic.trim().toLowerCase();
  if (!target) return [];

  const seen = new Set<string>();
  const collected: string[] = [];

  for (const attempt of history) {
    const attemptTopic = attempt.topic.trim().toLowerCase();
    if (
      attemptTopic !== target &&
      !attemptTopic.includes(target) &&
      !target.includes(attemptTopic)
    ) {
      continue;
    }

    for (const review of attempt.reviews) {
      const q = review.question.trim();
      const key = q.toLowerCase().replace(/\s+/g, ' ');
      if (!q || seen.has(key)) continue;
      seen.add(key);
      collected.push(q);
      if (collected.length >= limit) {
        return collected;
      }
    }
  }

  return collected;
}

export async function buildQuizAnalyticsForHistory(params: {
  history: QuizHistoryRecord[];
  storageBackend: 'supabase' | 'server-store';
  neurocoreClient?: NeuroCoreClient;
  requestId?: string;
}): Promise<QuizAnalyticsResponse> {
  const attempts: StudyAttemptInput[] = params.history.map((item) => ({
    topic: item.topic,
    totalQuestions: item.totalQuestions,
    correctCount: item.correctCount,
    unansweredCount: item.unansweredCount,
    scorePercentage: item.scorePercentage,
    durationSeconds: item.durationSeconds,
    difficulty: item.difficulty,
    createdAt: item.createdAt,
  }));

  let analysis: Omit<StudyAnalyzeResponse, 'requestId'>;
  let analyticsEngine: 'neurocore' | 'local-fallback' = 'local-fallback';
  let resolvedRequestId: string | undefined;

  if (params.neurocoreClient) {
    try {
      const remote = await params.neurocoreClient.analyzeStudy(
        { attempts },
        { requestId: params.requestId },
      );
      analysis = remote;
      analyticsEngine = 'neurocore';
      resolvedRequestId = remote.requestId;
    } catch {
      analysis = computeLocalStudyAnalytics(attempts);
    }
  } else {
    analysis = computeLocalStudyAnalytics(attempts);
  }

  const topicPerformance = [
    ...analysis.weakTopics,
    ...analysis.moderateTopics,
    ...analysis.strongTopics,
  ];

  const distinctRecentQuestions = new Set<string>();
  for (const item of params.history) {
    for (const r of item.reviews) {
      if (r.question) {
        distinctRecentQuestions.add(r.question.trim().toLowerCase());
      }
    }
  }

  return {
    historyBacked: analysis.totalAttempts > 0,
    storageBackend: params.storageBackend,
    analyticsEngine,
    totalAttempts: analysis.totalAttempts,
    overallAccuracyPercentage: analysis.overallAccuracyPercentage,
    averageScorePercentage: analysis.averageScorePercentage,
    averageDurationSeconds: analysis.averageDurationSeconds,
    trendDirection: analysis.trendDirection,
    trendDeltaPercentage: analysis.trendDeltaPercentage,
    topicPerformance,
    strongTopics: analysis.strongTopics,
    moderateTopics: analysis.moderateTopics,
    weakTopics: analysis.weakTopics,
    recommendations: analysis.recommendations,
    adaptiveRecommendations: buildAdaptiveQuizRecommendations(analysis),
    recentQuestionCountTracked: distinctRecentQuestions.size,
    requestId: resolvedRequestId,
  };
}
