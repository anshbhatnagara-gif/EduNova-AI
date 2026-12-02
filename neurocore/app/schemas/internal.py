from typing import Literal
from pydantic import BaseModel, ConfigDict, Field


class InternalAuthHeaders(BaseModel):
    """Validated metadata headers accepted on internal protected routes."""

    model_config = ConfigDict(extra="ignore", populate_by_name=True)

    x_request_id: str | None = Field(
        default=None,
        alias="X-Request-Id",
        max_length=64,
        pattern=r"^[A-Za-z0-9._-]*$",
        description="Optional correlation identifier propagated by Express.",
    )


class InternalStatusQuery(BaseModel):
    """Strict Pydantic query model for GET /internal/v1/status."""

    model_config = ConfigDict(extra="forbid")

    include_capabilities: bool = Field(
        default=True,
        description="Include the engine capability flags in the status response.",
    )


class InternalStatusResponse(BaseModel):
    """Authenticated status payload returned to trusted Express services."""

    status: Literal["ok"] = "ok"
    engine: Literal["neurocore"] = "neurocore"
    version: str = Field(..., min_length=1)
    environment: str = Field(..., min_length=1)
    authenticated: Literal[True] = True
    capabilities: list[str]
    request_id: str | None = None
