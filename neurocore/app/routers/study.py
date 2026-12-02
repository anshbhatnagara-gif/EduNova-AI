from fastapi import APIRouter, Depends

from app.dependencies.auth import verify_internal_secret
from app.engines.study_analyzer import analyze_study_performance
from app.schemas.engines import StudyAnalysisRequest, StudyAnalysisResponse

router = APIRouter(
    prefix="/internal/v1/study",
    tags=["Study Analyzer"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.post("/analyze", response_model=StudyAnalysisResponse)
def analyze_study_history(
    payload: StudyAnalysisRequest,
) -> StudyAnalysisResponse:
    """Analyze quiz attempt history for weak/strong topics, trends, and guidance."""
    return analyze_study_performance(payload)
