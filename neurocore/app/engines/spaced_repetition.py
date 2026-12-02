"""SM-2-inspired Spaced Repetition Engine with difficulty scaling and history."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app.schemas.engines import (
    CardDifficulty,
    DueCardPriority,
    FlashcardDueItem,
    MasteryStatus,
    SpacedRepetitionReviewRequest,
    SpacedRepetitionReviewResponse,
)

DIFFICULTY_MULTIPLIER: dict[CardDifficulty, float] = {
    "easy": 1.15,
    "medium": 1.0,
    "hard": 0.80,
}

MIN_EASE_FACTOR = 1.3
MAX_EASE_FACTOR = 3.5
MAX_INTERVAL_DAYS = 365


def _ensure_utc(dt: datetime | None) -> datetime:
    if dt is None:
        return datetime.now(timezone.utc)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def calculate_next_review(
    request: SpacedRepetitionReviewRequest,
) -> SpacedRepetitionReviewResponse:
    """Compute next spaced-repetition interval, ease factor, mastery status, and review date."""
    quality = request.quality
    reviewed_at = _ensure_utc(request.reviewed_at)

    # Classic SM-2 ease factor update clamped to safe bounds
    ef_delta = 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)
    next_ease = round(
        max(MIN_EASE_FACTOR, min(MAX_EASE_FACTOR, request.ease_factor + ef_delta)),
        4,
    )

    lapsed = quality < 3
    if lapsed:
        next_reps = 0
        raw_interval = 1
    else:
        if request.repetitions == 0:
            raw_interval = 1
        elif request.repetitions == 1:
            raw_interval = 6
        else:
            base_interval = max(1, request.interval_days)
            raw_interval = round(base_interval * next_ease)
        next_reps = request.repetitions + 1

    # Apply card difficulty scaling while keeping lapses at 1 day and clamping range
    if lapsed:
        next_interval = 1
    else:
        scaled = round(raw_interval * DIFFICULTY_MULTIPLIER[request.difficulty])
        next_interval = max(1, min(MAX_INTERVAL_DAYS, scaled))

    if lapsed or next_reps < 2:
        mastery_status: MasteryStatus = "learning"
    elif next_reps >= 4 and next_ease >= 2.3:
        mastery_status = "mastered"
    else:
        mastery_status = "reviewing"

    past_qualities = [entry.quality for entry in request.review_history]
    all_qualities = past_qualities + [quality]
    total_reviews = len(all_qualities)
    average_quality = round(sum(all_qualities) / total_reviews, 2)

    next_review_date = reviewed_at + timedelta(days=next_interval)

    return SpacedRepetitionReviewResponse(
        card_id=request.card_id,
        quality=quality,
        repetitions=next_reps,
        interval_days=next_interval,
        ease_factor=next_ease,
        difficulty=request.difficulty,
        lapsed=lapsed,
        mastery_status=mastery_status,
        next_review_date=next_review_date,
        total_reviews=total_reviews,
        average_quality=average_quality,
    )


def rank_due_cards(
    cards: list[FlashcardDueItem],
    as_of: datetime | None = None,
) -> list[DueCardPriority]:
    """Order flashcard decks by overdue urgency and card difficulty."""
    now = _ensure_utc(as_of)
    difficulty_weight: dict[CardDifficulty, float] = {
        "hard": 20.0,
        "medium": 10.0,
        "easy": 0.0,
    }

    prioritized: list[DueCardPriority] = []
    for card in cards:
        due_dt = _ensure_utc(card.next_review_date)
        overdue_hours = round((now - due_dt).total_seconds() / 3600.0, 2)
        is_due = overdue_hours >= 0.0
        priority_score = round(
            overdue_hours + difficulty_weight[card.difficulty] + (3.0 - card.ease_factor) * 5.0,
            2,
        )
        prioritized.append(
            DueCardPriority(
                card_id=card.card_id,
                is_due=is_due,
                overdue_hours=overdue_hours,
                priority_score=priority_score,
            )
        )

    prioritized.sort(key=lambda c: (not c.is_due, -c.priority_score, c.card_id))
    return prioritized
