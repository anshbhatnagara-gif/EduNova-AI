import json
from typing import Awaitable, Callable

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
import uvicorn

from app.config import NeuroCoreSettings, get_settings
from app.routers import (
    coding_router,
    flashcards_router,
    health_router,
    internal_router,
    math_router,
    quiz_router,
    retrieval_router,
    study_router,
)

ASGIReceive = Callable[[], Awaitable[dict]]
ASGISend = Callable[[dict], Awaitable[None]]
ASGIApp = Callable[[dict, ASGIReceive, ASGISend], Awaitable[None]]


class PayloadTooLargeError(Exception):
    """Internal signal raised when streamed HTTP request body exceeds limit."""


class PayloadSizeLimitMiddleware:
    """Enforce a strict maximum JSON request body size without relying solely on Content-Length."""

    def __init__(self, app: ASGIApp, max_bytes: int) -> None:
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: dict, receive: ASGIReceive, send: ASGISend) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return

        for header_name, header_val in scope.get("headers", []):
            if header_name.lower() == b"content-length":
                try:
                    declared = int(header_val.decode("ascii"))
                except ValueError:
                    await self._send_json(
                        send,
                        status.HTTP_400_BAD_REQUEST,
                        "Invalid Content-Length header.",
                    )
                    return
                if declared > self.max_bytes:
                    await self._send_json(
                        send,
                        status.HTTP_413_CONTENT_TOO_LARGE,
                        "Request payload exceeds maximum allowed size.",
                    )
                    return

        received_bytes = 0

        async def limited_receive() -> dict:
            nonlocal received_bytes
            message = await receive()
            if message.get("type") == "http.request":
                body_chunk = message.get("body", b"")
                received_bytes += len(body_chunk)
                if received_bytes > self.max_bytes:
                    raise PayloadTooLargeError()
            return message

        try:
            await self.app(scope, limited_receive, send)
        except PayloadTooLargeError:
            await self._send_json(
                send,
                status.HTTP_413_CONTENT_TOO_LARGE,
                "Request payload exceeds maximum allowed size.",
            )

    @staticmethod
    async def _send_json(send: ASGISend, status_code: int, detail: str) -> None:
        body = json.dumps({"detail": detail}).encode("utf-8")
        await send(
            {
                "type": "http.response.start",
                "status": status_code,
                "headers": [
                    (b"content-type", b"application/json"),
                    (b"content-length", str(len(body)).encode("ascii")),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})


def create_app(settings: NeuroCoreSettings | None = None) -> FastAPI:
    """Construct and configure the EduNova NeuroCore FastAPI application."""
    runtime_settings = settings if settings is not None else NeuroCoreSettings()

    application = FastAPI(
        title="EduNova NeuroCore",
        description=(
            "Offline, API-key-independent Python intelligence engine providing "
            "deterministic algorithmic, AST, retrieval, and scheduling services "
            "for EduNova AI."
        ),
        version=runtime_settings.version,
        docs_url="/docs" if runtime_settings.environment == "development" else None,
        redoc_url=None,
    )

    @application.exception_handler(Exception)
    async def safe_unhandled_exception_handler(
        _request: Request, _exc: Exception
    ) -> JSONResponse:
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={"detail": "Internal engine processing error."},
        )

    application.add_middleware(
        PayloadSizeLimitMiddleware,
        max_bytes=runtime_settings.max_payload_bytes,
    )

    application.dependency_overrides[get_settings] = lambda: runtime_settings
    application.include_router(health_router)
    application.include_router(internal_router)
    application.include_router(math_router)
    application.include_router(quiz_router)
    application.include_router(study_router)
    application.include_router(flashcards_router)
    application.include_router(retrieval_router)
    application.include_router(coding_router)
    return application


app = create_app()


if __name__ == "__main__":
    cfg = get_settings()
    uvicorn.run(
        "app.main:app",
        host=cfg.host,
        port=cfg.port,
        log_level=cfg.log_level,
        reload=cfg.environment == "development",
    )
