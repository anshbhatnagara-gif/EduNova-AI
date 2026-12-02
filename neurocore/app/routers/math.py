from fastapi import APIRouter, Depends, HTTPException, status

from app.dependencies.auth import verify_internal_secret
from app.engines.math_engine import MathValidationError, process_math_request
from app.schemas.engines import MathRequest, MathResponse

router = APIRouter(
    prefix="/internal/v1/math",
    tags=["Math Engine"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.post("/solve", response_model=MathResponse)
def solve_math_expression(payload: MathRequest) -> MathResponse:
    """Safely evaluate, simplify, or solve mathematical expressions via SymPy."""
    try:
        return process_math_request(payload)
    except MathValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc
