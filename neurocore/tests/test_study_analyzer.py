from datetime import datetime, timezone

from app.engines.study_analyzer import analyze_study_performance
from app.schemas.engines import QuizAttemptRecord, StudyAnalysisRequest


def test_study_analyzer_empty_history() -> None:
    res = analyze_study_performance(StudyAnalysisRequest(attempts=[]))
    assert res.total_attempts == 0
    assert res.trend_direction == "insufficient_data"
    assert len(res.recommendations) == 1
    assert res.recommendations[0].category == "getting-started"


def test_study_analyzer_detects_weak_strong_topics_and_improving_trend() -> None:
    attempts = [
        QuizAttemptRecord(
            topic="Thermodynamics",
            total_questions=10,
            correct_count=4,
            unanswered_count=2,
            score_percentage=40.0,
            duration_seconds=180,
            created_at=datetime(2026, 11, 20, tzinfo=timezone.utc),
        ),
        QuizAttemptRecord(
            topic="Thermodynamics",
            total_questions=10,
            correct_count=5,
            unanswered_count=2,
            score_percentage=50.0,
            duration_seconds=160,
            created_at=datetime(2026, 11, 22, tzinfo=timezone.utc),
        ),
        QuizAttemptRecord(
            topic="Kinematics",
            total_questions=10,
            correct_count=9,
            unanswered_count=0,
            score_percentage=90.0,
            duration_seconds=120,
            created_at=datetime(2026, 11, 25, tzinfo=timezone.utc),
        ),
        QuizAttemptRecord(
            topic="Kinematics",
            total_questions=10,
            correct_count=9,
            unanswered_count=0,
            score_percentage=90.0,
            duration_seconds=110,
            created_at=datetime(2026, 11, 28, tzinfo=timezone.utc),
        ),
    ]

    res = analyze_study_performance(StudyAnalysisRequest(attempts=attempts))
    assert res.total_attempts == 4
    assert res.trend_direction == "improving"
    assert res.trend_delta_percentage == 45.0
    assert [t.topic for t in res.weak_topics] == ["Thermodynamics"]
    assert [t.topic for t in res.strong_topics] == ["Kinematics"]
    assert any(
        r.category == "remediation" and r.topic == "Thermodynamics" and r.priority == "high"
        for r in res.recommendations
    )


def test_study_analyzer_flags_declining_trend_and_pacing() -> None:
    attempts = [
        QuizAttemptRecord(
            topic="Organic Chemistry",
            total_questions=10,
            correct_count=9,
            unanswered_count=0,
            score_percentage=90.0,
            created_at=datetime(2026, 12, 1, tzinfo=timezone.utc),
        ),
        QuizAttemptRecord(
            topic="Organic Chemistry",
            total_questions=10,
            correct_count=5,
            unanswered_count=4,
            score_percentage=50.0,
            created_at=datetime(2026, 12, 2, tzinfo=timezone.utc),
        ),
    ]

    res = analyze_study_performance(StudyAnalysisRequest(attempts=attempts))
    assert res.trend_direction == "declining"
    categories = {r.category for r in res.recommendations}
    assert "trend-alert" in categories
    assert "pacing" in categories
