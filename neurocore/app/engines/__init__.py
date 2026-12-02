"""Deterministic Python intelligence engines for EduNova NeuroCore.

Available Phase 4A engines (all API-key-free and pure algorithmic/symbolic):
- Math Engine (`math_engine`): Safe AST-validated arithmetic, simplification, and SymPy solving.
- Quiz Engine (`quiz_engine`): Random/seeded question & option shuffling, MCQ scoring, topic stats.
- Study Analyzer (`study_analyzer`): Performance trends, weak/strong topic detection, study rules.
- Spaced Repetition (`spaced_repetition`): SM-2 scheduling with difficulty scaling and due queue ranking.
- BM25 Retrieval (`bm25_engine`): Pure-Python Okapi BM25 passage ranking for PDF/RAG chunks.
"""

from app.config import DEFAULT_CAPABILITIES
from app.engines.bm25_engine import rank_passages_bm25, tokenize_text
from app.engines.coding_engine import (
    analyze_code_statically,
    detect_language,
    estimate_code_complexity,
    generate_deterministic_test_cases,
)
from app.engines.math_engine import MathValidationError, process_math_request
from app.engines.quiz_engine import score_mcq_quiz, shuffle_quiz_questions
from app.engines.spaced_repetition import calculate_next_review, rank_due_cards
from app.engines.study_analyzer import analyze_study_performance

__all__ = [
    "DEFAULT_CAPABILITIES",
    "MathValidationError",
    "analyze_code_statically",
    "analyze_study_performance",
    "calculate_next_review",
    "detect_language",
    "estimate_code_complexity",
    "generate_deterministic_test_cases",
    "process_math_request",
    "rank_due_cards",
    "rank_passages_bm25",
    "score_mcq_quiz",
    "shuffle_quiz_questions",
    "tokenize_text",
]
