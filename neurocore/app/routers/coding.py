from fastapi import APIRouter, Depends

from app.dependencies.auth import verify_internal_secret
from app.engines.coding_engine import (
    analyze_code_statically,
    estimate_code_complexity,
    generate_deterministic_test_cases,
)
from app.schemas.coding import (
    CodingAnalyzeResponse,
    CodingBaseRequest,
    CodingComplexityResponse,
    CodingTestCasesRequest,
    CodingTestCasesResponse,
)

router = APIRouter(
    prefix="/internal/v1/coding",
    tags=["Coding Intelligence Engine"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.post("/analyze", response_model=CodingAnalyzeResponse)
def analyze_coding_submission(payload: CodingBaseRequest) -> CodingAnalyzeResponse:
    """Perform safe AST/lexer static analysis without executing user code."""
    return analyze_code_statically(payload.code, payload.language)


@router.post("/complexity", response_model=CodingComplexityResponse)
def analyze_coding_complexity(payload: CodingBaseRequest) -> CodingComplexityResponse:
    """Estimate cyclomatic complexity, loop nesting depth, and heuristic Big-O complexity."""
    return estimate_code_complexity(payload.code, payload.language)


@router.post("/test-cases", response_model=CodingTestCasesResponse)
def suggest_coding_test_cases(
    payload: CodingTestCasesRequest,
) -> CodingTestCasesResponse:
    """Generate deterministic edge, boundary, and happy-path test-case suggestions."""
    return generate_deterministic_test_cases(
        payload.code,
        payload.language,
        max_cases=payload.max_cases,
    )
