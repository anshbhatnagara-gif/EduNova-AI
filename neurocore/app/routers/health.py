from fastapi import APIRouter, Depends

from app.config import NeuroCoreSettings, get_settings
from app.schemas.health import HealthResponse

router = APIRouter(tags=["Health"])


@router.get("/health", response_model=HealthResponse)
def health_check(
    settings: NeuroCoreSettings = Depends(get_settings),
) -> HealthResponse:
    """Report NeuroCore engine readiness and advertised capabilities."""
    return HealthResponse(
        status="ok",
        engine="neurocore",
        version=settings.version,
        capabilities=list(settings.capabilities),
    )
