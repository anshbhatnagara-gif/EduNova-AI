"""Reusable FastAPI dependencies for EduNova NeuroCore."""

from app.dependencies.auth import verify_internal_secret

__all__ = ["verify_internal_secret"]
