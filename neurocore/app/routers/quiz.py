from fastapi import APIRouter, Depends

from app.dependencies.auth import verify_internal_secret
from app.engines.quiz_engine import score_mcq_quiz
from app.schemas.engines import QuizScoreRequest, QuizScoreResponse

router = APIRouter(
    prefix="/internal/v1/quiz",
    tags=["Quiz Engine"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.post("/score", response_model=QuizScoreResponse)
def score_quiz_submission(payload: QuizScoreRequest) -> QuizScoreResponse:
    """Deterministically grade MCQ submissions and compute topic breakdown."""
    return score_mcq_quiz(payload)
