"""Deterministic Quiz Engine for shuffling, MCQ grading, and topic analytics."""

from __future__ import annotations

from collections import defaultdict
import random

from app.schemas.engines import (
    QuizQuestionGrade,
    QuizScoreRequest,
    QuizScoreResponse,
    QuizShuffleRequest,
    QuizShuffleResponse,
    ShuffledQuestion,
    TopicScoreStats,
)


def shuffle_quiz_questions(request: QuizShuffleRequest) -> QuizShuffleResponse:
    """Shuffle question order and/or MCQ options deterministically or randomly."""
    rng = random.Random(request.seed) if request.seed is not None else random.Random()

    items: list[ShuffledQuestion] = []
    for q in request.questions:
        opts = list(q.options)
        if request.shuffle_options:
            rng.shuffle(opts)
        items.append(
            ShuffledQuestion(
                id=q.id,
                question=q.question,
                options=opts,
                correct_answer=q.correct_answer,
                topic=q.topic,
                difficulty=q.difficulty,
            )
        )

    if request.shuffle_questions:
        rng.shuffle(items)

    return QuizShuffleResponse(
        questions=items,
        question_count=len(items),
    )


def score_mcq_quiz(request: QuizScoreRequest) -> QuizScoreResponse:
    """Deterministically grade MCQ answers and compute topic-wise score breakdown."""
    grades: list[QuizQuestionGrade] = []
    topic_buckets: dict[str, dict[str, int | str]] = defaultdict(
        lambda: {"label": "", "total": 0, "correct": 0, "incorrect": 0, "unanswered": 0}
    )

    correct_count = 0
    incorrect_count = 0
    unanswered_count = 0

    for q in request.questions:
        raw_user_answer = request.answers.get(q.id, "")
        user_answer = raw_user_answer.strip() if isinstance(raw_user_answer, str) else ""
        topic_key = q.topic.strip().lower()
        bucket = topic_buckets[topic_key]
        if not bucket["label"]:
            bucket["label"] = q.topic.strip()
        bucket["total"] = int(bucket["total"]) + 1

        if not user_answer:
            unanswered_count += 1
            bucket["unanswered"] = int(bucket["unanswered"]) + 1
            grades.append(
                QuizQuestionGrade(
                    question_id=q.id,
                    topic=q.topic.strip(),
                    user_answer="",
                    correct_answer=q.correct_answer.strip(),
                    is_correct=False,
                    is_unanswered=True,
                )
            )
            continue

        is_correct = user_answer.lower() == q.correct_answer.strip().lower()
        if is_correct:
            correct_count += 1
            bucket["correct"] = int(bucket["correct"]) + 1
        else:
            incorrect_count += 1
            bucket["incorrect"] = int(bucket["incorrect"]) + 1

        grades.append(
            QuizQuestionGrade(
                question_id=q.id,
                topic=q.topic.strip(),
                user_answer=user_answer,
                correct_answer=q.correct_answer.strip(),
                is_correct=is_correct,
                is_unanswered=False,
            )
        )

    total_questions = len(request.questions)
    accuracy_ratio = round(correct_count / total_questions, 4) if total_questions else 0.0
    score_percentage = round(accuracy_ratio * 100.0, 2)

    topic_breakdown: list[TopicScoreStats] = []
    for bucket in topic_buckets.values():
        t_total = int(bucket["total"])
        t_correct = int(bucket["correct"])
        t_incorrect = int(bucket["incorrect"])
        t_unanswered = int(bucket["unanswered"])
        t_acc = round((t_correct / t_total) * 100.0, 2) if t_total else 0.0
        topic_breakdown.append(
            TopicScoreStats(
                topic=str(bucket["label"]),
                total=t_total,
                correct=t_correct,
                incorrect=t_incorrect,
                unanswered=t_unanswered,
                accuracy_percentage=t_acc,
            )
        )

    topic_breakdown.sort(key=lambda item: (item.accuracy_percentage, item.topic.lower()))

    return QuizScoreResponse(
        total_questions=total_questions,
        correct_count=correct_count,
        incorrect_count=incorrect_count,
        unanswered_count=unanswered_count,
        score_percentage=score_percentage,
        accuracy_ratio=accuracy_ratio,
        question_grades=grades,
        topic_breakdown=topic_breakdown,
    )
