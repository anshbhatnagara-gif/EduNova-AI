"""FastAPI routers for EduNova NeuroCore."""

from app.routers.coding import router as coding_router
from app.routers.flashcards import router as flashcards_router
from app.routers.health import router as health_router
from app.routers.internal import router as internal_router
from app.routers.math import router as math_router
from app.routers.quiz import router as quiz_router
from app.routers.retrieval import router as retrieval_router
from app.routers.study import router as study_router

__all__ = [
    "coding_router",
    "flashcards_router",
    "health_router",
    "internal_router",
    "math_router",
    "quiz_router",
    "retrieval_router",
    "study_router",
]
