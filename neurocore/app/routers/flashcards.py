from fastapi import APIRouter, Depends

from app.dependencies.auth import verify_internal_secret
from app.engines.spaced_repetition import calculate_next_review
from app.schemas.engines import (
    SpacedRepetitionReviewRequest,
    SpacedRepetitionReviewResponse,
)

router = APIRouter(
    prefix="/internal/v1/flashcards",
    tags=["Spaced Repetition Engine"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.post("/schedule", response_model=SpacedRepetitionReviewResponse)
def schedule_flashcard_review(
    payload: SpacedRepetitionReviewRequest,
) -> SpacedRepetitionReviewResponse:
    """Calculate next SM-2 spaced-repetition interval, date, and mastery status."""
    return calculate_next_review(payload)
