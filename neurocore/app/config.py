from functools import lru_cache
from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


DEFAULT_CAPABILITIES: tuple[str, ...] = (
    "health",
    "internal-auth",
    "math-solve",
    "quiz-score",
    "study-analyze",
    "flashcards-schedule",
    "retrieval-rank",
    "coding-analyze",
    "coding-complexity",
    "coding-test-cases",
)


class NeuroCoreSettings(BaseSettings):
    """Service configuration for EduNova NeuroCore (API-key independent)."""

    engine_name: str = "neurocore"
    version: str = "0.1.0"
    environment: str = "development"
    host: str = "127.0.0.1"
    port: int = Field(default=8001, ge=1, le=65535)
    log_level: str = "info"
    max_payload_bytes: int = Field(default=2_097_152, ge=1024, le=10_485_760)
    internal_secret: SecretStr | None = Field(default=None)
    capabilities: tuple[str, ...] = DEFAULT_CAPABILITIES

    model_config = SettingsConfigDict(
        env_prefix="NEUROCORE_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("internal_secret", mode="before")
    @classmethod
    def _normalize_internal_secret(cls, value: object) -> object:
        if value is None:
            return None
        if isinstance(value, SecretStr):
            raw = value.get_secret_value().strip()
            return SecretStr(raw) if raw else None
        if isinstance(value, str):
            trimmed = value.strip()
            return trimmed if trimmed else None
        return value

    def get_internal_secret_value(self) -> str | None:
        """Return raw configured secret only for constant-time auth comparison."""
        if self.internal_secret is None:
            return None
        raw = self.internal_secret.get_secret_value().strip()
        return raw if raw else None


@lru_cache
def get_settings() -> NeuroCoreSettings:
    """Return cached NeuroCore runtime configuration."""
    return NeuroCoreSettings()
