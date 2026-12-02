import hmac
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status

from app.config import NeuroCoreSettings, get_settings


def verify_internal_secret(
    x_neurocore_secret: Annotated[
        str | None,
        Header(alias="X-NeuroCore-Secret"),
    ] = None,
    settings: NeuroCoreSettings = Depends(get_settings),
) -> None:
    """Validate internal Express-to-NeuroCore shared-secret authentication.

    Fails closed (HTTP 503) if NEUROCORE_INTERNAL_SECRET is unconfigured,
    and rejects missing or mismatched X-NeuroCore-Secret headers with HTTP 401
    using constant-time hmac.compare_digest comparison.
    """
    expected_secret = settings.get_internal_secret_value()
    if not expected_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Internal authentication is not configured on the server.",
        )

    provided_secret = x_neurocore_secret.strip() if x_neurocore_secret else ""
    if not provided_secret:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing internal authentication secret.",
        )

    is_valid = hmac.compare_digest(
        provided_secret.encode("utf-8"),
        expected_secret.encode("utf-8"),
    )
    if not is_valid:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid internal authentication secret.",
        )
