from typing import Literal
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Health check payload exposed by GET /health."""

    status: Literal["ok"] = "ok"
    engine: Literal["neurocore"] = "neurocore"
    version: str = Field(..., min_length=1)
    capabilities: list[str]
