"""Deterministic rule-based Study Analyzer for quiz history and recommendations."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone

from app.schemas.engines import (
    QuizAttemptRecord,
    StudyAnalysisRequest,
    StudyAnalysisResponse,
    StudyRecommendation,
    TopicPerformance,
    TrendDirection,
)


def _sort_key_utc(attempt: QuizAttemptRecord) -> float:
    dt = attempt.created_at
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.timestamp()


def _compute_trend(
    ordered_attempts: list[QuizAttemptRecord],
) -> tuple[TrendDirection, float]:
    if len(ordered_attempts) < 2:
        return "insufficient_data", 0.0

    midpoint = max(1, len(ordered_attempts) // 2)
    baseline = ordered_attempts[:midpoint]
    recent = ordered_attempts[midpoint:]

    baseline_avg = sum(a.score_percentage for a in baseline) / len(baseline)
    recent_avg = sum(a.score_percentage for a in recent) / len(recent)
    delta = round(recent_avg - baseline_avg, 2)

    if delta >= 4.0:
        return "improving", delta
    if delta <= -4.0:
        return "declining", delta
    return "steady", delta


def analyze_study_performance(request: StudyAnalysisRequest) -> StudyAnalysisResponse:
    """Analyze quiz history to surface weak/strong topics, trends, and next steps."""
    attempts = sorted(request.attempts, key=_sort_key_utc)
    total_attempts = len(attempts)

    if total_attempts == 0:
        return StudyAnalysisResponse(
            total_attempts=0,
            overall_accuracy_percentage=0.0,
            average_score_percentage=0.0,
            average_duration_seconds=0.0,
            trend_direction="insufficient_data",
            trend_delta_percentage=0.0,
            strong_topics=[],
            moderate_topics=[],
            weak_topics=[],
            recommendations=[
                StudyRecommendation(
                    priority="medium",
                    category="getting-started",
                    topic=None,
                    message=(
                        "Complete your first practice quiz to unlock topic strengths, "
                        "accuracy trends, and tailored study recommendations."
                    ),
                )
            ],
        )

    total_q = sum(a.total_questions for a in attempts)
    total_correct = sum(min(a.correct_count, a.total_questions) for a in attempts)
    total_unanswered = sum(a.unanswered_count for a in attempts)

    overall_accuracy = round((total_correct / total_q) * 100.0, 2) if total_q else 0.0
    average_score = round(
        sum(a.score_percentage for a in attempts) / total_attempts, 2
    )
    average_duration = round(
        sum(a.duration_seconds for a in attempts) / total_attempts, 2
    )

    trend_direction, trend_delta = _compute_trend(attempts)

    topic_map: dict[str, dict[str, object]] = defaultdict(
        lambda: {
            "label": "",
            "attempts": 0,
            "total_q": 0,
            "total_correct": 0,
            "score_sum": 0.0,
        }
    )

    for attempt in attempts:
        key = attempt.topic.strip().lower()
        bucket = topic_map[key]
        if not bucket["label"]:
            bucket["label"] = attempt.topic.strip()
        bucket["attempts"] = int(bucket["attempts"]) + 1
        bucket["total_q"] = int(bucket["total_q"]) + attempt.total_questions
        bucket["total_correct"] = int(bucket["total_correct"]) + min(
            attempt.correct_count, attempt.total_questions
        )
        bucket["score_sum"] = float(bucket["score_sum"]) + attempt.score_percentage

    strong_topics: list[TopicPerformance] = []
    moderate_topics: list[TopicPerformance] = []
    weak_topics: list[TopicPerformance] = []

    strong_cutoff = max(request.strong_threshold_pct, request.weak_threshold_pct)
    for bucket in topic_map.values():
        t_q = int(bucket["total_q"])
        t_correct = int(bucket["total_correct"])
        t_attempts = int(bucket["attempts"])
        acc = round((t_correct / t_q) * 100.0, 2) if t_q else 0.0
        avg_s = round(float(bucket["score_sum"]) / t_attempts, 2) if t_attempts else 0.0

        if acc < request.weak_threshold_pct:
            status = "weak"
        elif acc >= strong_cutoff:
            status = "strong"
        else:
            status = "moderate"

        entry = TopicPerformance(
            topic=str(bucket["label"]),
            attempts_count=t_attempts,
            total_questions=t_q,
            total_correct=t_correct,
            accuracy_percentage=acc,
            average_score_percentage=avg_s,
            status=status,
        )

        if status == "weak":
            weak_topics.append(entry)
        elif status == "strong":
            strong_topics.append(entry)
        else:
            moderate_topics.append(entry)

    weak_topics.sort(key=lambda item: (item.accuracy_percentage, item.topic.lower()))
    moderate_topics.sort(key=lambda item: (item.accuracy_percentage, item.topic.lower()))
    strong_topics.sort(key=lambda item: (-item.accuracy_percentage, item.topic.lower()))

    recommendations: list[StudyRecommendation] = []

    for weak in weak_topics[:3]:
        recommendations.append(
            StudyRecommendation(
                priority="high",
                category="remediation",
                topic=weak.topic,
                message=(
                    f"Prioritize '{weak.topic}' ({weak.accuracy_percentage}% accuracy). "
                    "Generate a Structured Outline in Notes Generator and retake a "
                    "Foundational quiz before advancing."
                ),
            )
        )

    if trend_direction == "declining":
        recommendations.append(
            StudyRecommendation(
                priority="high",
                category="trend-alert",
                topic=None,
                message=(
                    f"Recent quiz performance dipped by {abs(trend_delta)} points. "
                    "Review explanations from missed attempts and schedule shorter "
                    "spaced-repetition sessions."
                ),
            )
        )
    elif trend_direction == "improving":
        recommendations.append(
            StudyRecommendation(
                priority="low",
                category="momentum",
                topic=None,
                message=(
                    f"Accuracy improved by +{trend_delta} points across recent attempts. "
                    "Keep up consistent review intervals to lock in long-term recall."
                ),
            )
        )

    if total_q > 0 and (total_unanswered / total_q) >= 0.15:
        recommendations.append(
            StudyRecommendation(
                priority="medium",
                category="pacing",
                topic=None,
                message=(
                    "More than 15% of quiz items were left unanswered. Try practicing "
                    "5-question timed sprints to build pacing confidence."
                ),
            )
        )

    for moderate in moderate_topics[:2]:
        recommendations.append(
            StudyRecommendation(
                priority="medium",
                category="consolidation",
                topic=moderate.topic,
                message=(
                    f"Consolidate '{moderate.topic}' ({moderate.accuracy_percentage}% accuracy) "
                    "with Intermediate mixed-format questions."
                ),
            )
        )

    if strong_topics and not weak_topics:
        top = strong_topics[0]
        recommendations.append(
            StudyRecommendation(
                priority="low",
                category="advancement",
                topic=top.topic,
                message=(
                    f"Strong mastery in '{top.topic}' ({top.accuracy_percentage}%). "
                    "Step up to Exam Challenge difficulty or introduce new syllabus units."
                ),
            )
        )

    return StudyAnalysisResponse(
        total_attempts=total_attempts,
        overall_accuracy_percentage=overall_accuracy,
        average_score_percentage=average_score,
        average_duration_seconds=average_duration,
        trend_direction=trend_direction,
        trend_delta_percentage=trend_delta,
        strong_topics=strong_topics,
        moderate_topics=moderate_topics,
        weak_topics=weak_topics,
        recommendations=recommendations,
    )
