from datetime import datetime, timedelta, timezone

from app.engines.spaced_repetition import calculate_next_review, rank_due_cards
from app.schemas.engines import (
    FlashcardDueItem,
    ReviewHistoryEntry,
    SpacedRepetitionReviewRequest,
)


def test_sm2_progression_to_mastered() -> None:
    t0 = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)

    r1 = calculate_next_review(
        SpacedRepetitionReviewRequest(
            card_id="card-1",
            quality=5,
            repetitions=0,
            interval_days=0,
            ease_factor=2.5,
            difficulty="medium",
            reviewed_at=t0,
        )
    )
    assert r1.repetitions == 1
    assert r1.interval_days == 1
    assert r1.mastery_status == "learning"
    assert r1.next_review_date == t0 + timedelta(days=1)

    r2 = calculate_next_review(
        SpacedRepetitionReviewRequest(
            card_id="card-1",
            quality=5,
            repetitions=r1.repetitions,
            interval_days=r1.interval_days,
            ease_factor=r1.ease_factor,
            difficulty="medium",
            reviewed_at=r1.next_review_date,
        )
    )
    assert r2.repetitions == 2
    assert r2.interval_days == 6
    assert r2.mastery_status == "reviewing"

    r3 = calculate_next_review(
        SpacedRepetitionReviewRequest(
            card_id="card-1",
            quality=5,
            repetitions=3,
            interval_days=15,
            ease_factor=2.6,
            difficulty="easy",
            reviewed_at=t0,
            review_history=[
                ReviewHistoryEntry(quality=5, reviewed_at=t0, interval_days=1),
                ReviewHistoryEntry(quality=4, reviewed_at=t0, interval_days=6),
            ],
        )
    )
    assert r3.repetitions == 4
    assert r3.mastery_status == "mastered"
    assert r3.total_reviews == 3
    assert r3.average_quality == 4.67


def test_sm2_lapse_resets_schedule_and_respects_difficulty() -> None:
    t0 = datetime(2026, 12, 2, tzinfo=timezone.utc)

    lapsed = calculate_next_review(
        SpacedRepetitionReviewRequest(
            card_id="card-2",
            quality=2,
            repetitions=5,
            interval_days=30,
            ease_factor=2.5,
            difficulty="hard",
            reviewed_at=t0,
        )
    )
    assert lapsed.lapsed is True
    assert lapsed.repetitions == 0
    assert lapsed.interval_days == 1
    assert lapsed.mastery_status == "learning"
    assert lapsed.ease_factor < 2.5

    hard_pass = calculate_next_review(
        SpacedRepetitionReviewRequest(
            card_id="card-2",
            quality=4,
            repetitions=2,
            interval_days=10,
            ease_factor=2.5,
            difficulty="hard",
            reviewed_at=t0,
        )
    )
    easy_pass = calculate_next_review(
        SpacedRepetitionReviewRequest(
            card_id="card-2",
            quality=4,
            repetitions=2,
            interval_days=10,
            ease_factor=2.5,
            difficulty="easy",
            reviewed_at=t0,
        )
    )
    assert easy_pass.interval_days > hard_pass.interval_days


def test_rank_due_cards_prioritizes_overdue_and_hard_cards() -> None:
    now = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)
    cards = [
        FlashcardDueItem(
            card_id="future",
            next_review_date=now + timedelta(days=2),
            difficulty="hard",
        ),
        FlashcardDueItem(
            card_id="due-easy",
            next_review_date=now - timedelta(hours=3),
            difficulty="easy",
        ),
        FlashcardDueItem(
            card_id="due-hard",
            next_review_date=now - timedelta(hours=5),
            difficulty="hard",
            ease_factor=1.6,
        ),
    ]
    ranked = rank_due_cards(cards, as_of=now)
    assert [c.card_id for c in ranked] == ["due-hard", "due-easy", "future"]
    assert ranked[0].is_due is True
    assert ranked[2].is_due is False
