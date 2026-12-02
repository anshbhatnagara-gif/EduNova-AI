from typing import Annotated

from fastapi import APIRouter, Depends, Header, Query

from app.config import NeuroCoreSettings, get_settings
from app.dependencies.auth import verify_internal_secret
from app.schemas.internal import (
    InternalAuthHeaders,
    InternalStatusQuery,
    InternalStatusResponse,
)

router = APIRouter(
    prefix="/internal/v1",
    tags=["Internal"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.get("/status", response_model=InternalStatusResponse)
def get_internal_status(
    query: Annotated[InternalStatusQuery, Query()],
    headers: Annotated[InternalAuthHeaders, Header()],
    settings: NeuroCoreSettings = Depends(get_settings),
) -> InternalStatusResponse:
    """Return engine metadata and capabilities to authenticated callers."""
    return InternalStatusResponse(
        status="ok",
        engine="neurocore",
        version=settings.version,
        environment=settings.environment,
        authenticated=True,
        capabilities=list(settings.capabilities) if query.include_capabilities else [],
        request_id=headers.x_request_id or None,
    )
