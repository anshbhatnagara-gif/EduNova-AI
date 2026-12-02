from datetime import datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _strip_required_string(value: object) -> object:
    if isinstance(value, str):
        return value.strip()
    return value


# =====================================================================
# 1. Math Engine Schemas
# =====================================================================

MathOperation = Literal["evaluate", "simplify", "solve"]


class MathRequest(BaseModel):
    """Input payload for deterministic symbolic & arithmetic math evaluation."""

    model_config = ConfigDict(extra="forbid")

    expression: str = Field(..., min_length=1, max_length=250)
    operation: MathOperation = "simplify"
    variable: str = Field(
        default="x",
        min_length=1,
        max_length=16,
        pattern=r"^[A-Za-z][A-Za-z0-9_]*$",
    )


class MathResponse(BaseModel):
    """Structured output returned by the NeuroCore Math Engine."""

    operation: MathOperation
    input_expression: str
    normalized_expression: str
    result: str
    numeric_value: float | None = None
    solutions: list[str] = Field(default_factory=list)
    variables: list[str] = Field(default_factory=list)


# =====================================================================
# 2. Quiz Engine Schemas
# =====================================================================


class QuizQuestionInput(BaseModel):
    """MCQ question definition accepted by the deterministic Quiz Engine."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=64)
    question: str = Field(..., min_length=1, max_length=2000)
    options: list[str] = Field(..., min_length=2, max_length=8)
    correct_answer: str = Field(..., min_length=1, max_length=1000)
    topic: str = Field(default="General", min_length=1, max_length=120)
    difficulty: str = Field(default="Intermediate", min_length=1, max_length=64)

    @field_validator("id", "question", "correct_answer", "topic", "difficulty", mode="before")
    @classmethod
    def _strip_strings(cls, value: object) -> object:
        return _strip_required_string(value)

    @field_validator("options")
    @classmethod
    def _validate_non_blank_options(cls, value: list[str]) -> list[str]:
        cleaned = [opt.strip() for opt in value]
        if any(not opt for opt in cleaned):
            raise ValueError("Quiz options cannot contain blank strings.")
        return cleaned


class QuizShuffleRequest(BaseModel):
    """Configuration for deterministic/random question and option shuffling."""

    model_config = ConfigDict(extra="forbid")

    questions: list[QuizQuestionInput] = Field(..., min_length=1, max_length=200)
    shuffle_questions: bool = True
    shuffle_options: bool = True
    seed: int | None = Field(default=None, ge=0, le=2**31 - 1)


class ShuffledQuestion(BaseModel):
    """Public or shuffled question item emitted by the Quiz Engine."""

    id: str
    question: str
    options: list[str]
    correct_answer: str
    topic: str
    difficulty: str


class QuizShuffleResponse(BaseModel):
    """Result returned by shuffle_questions."""

    questions: list[ShuffledQuestion]
    question_count: int


class QuizScoreRequest(BaseModel):
    """Submission payload for deterministic MCQ grading & topic analytics."""

    model_config = ConfigDict(extra="forbid")

    questions: list[QuizQuestionInput] = Field(..., min_length=1, max_length=200)
    answers: dict[str, str] = Field(default_factory=dict, max_length=250)


class QuizQuestionGrade(BaseModel):
    """Per-question evaluation details."""

    question_id: str
    topic: str
    user_answer: str
    correct_answer: str
    is_correct: bool
    is_unanswered: bool


class TopicScoreStats(BaseModel):
    """Topic-level breakdown inside an evaluated quiz."""

    topic: str
    total: int
    correct: int
    incorrect: int
    unanswered: int
    accuracy_percentage: float


class QuizScoreResponse(BaseModel):
    """Complete deterministic MCQ evaluation metrics and topic breakdown."""

    total_questions: int
    correct_count: int
    incorrect_count: int
    unanswered_count: int
    score_percentage: float
    accuracy_ratio: float
    question_grades: list[QuizQuestionGrade]
    topic_breakdown: list[TopicScoreStats]


# =====================================================================
# 3. Study Analyzer Schemas
# =====================================================================

TrendDirection = Literal["improving", "declining", "steady", "insufficient_data"]
RecommendationPriority = Literal["high", "medium", "low"]


class QuizAttemptRecord(BaseModel):
    """Historical quiz attempt summarized for Study Analyzer."""

    model_config = ConfigDict(extra="forbid")

    topic: str = Field(..., min_length=1, max_length=150)
    total_questions: int = Field(..., ge=1, le=200)
    correct_count: int = Field(..., ge=0, le=200)
    unanswered_count: int = Field(default=0, ge=0, le=200)
    score_percentage: float = Field(..., ge=0.0, le=100.0)
    duration_seconds: int = Field(default=0, ge=0, le=86400)
    difficulty: str = Field(default="Intermediate", max_length=64)
    created_at: datetime

    @field_validator("topic", "difficulty", mode="before")
    @classmethod
    def _strip_strings(cls, value: object) -> object:
        return _strip_required_string(value)

    @model_validator(mode="after")
    def _validate_counts(self) -> "QuizAttemptRecord":
        if self.correct_count + self.unanswered_count > self.total_questions:
            raise ValueError(
                "correct_count + unanswered_count cannot exceed total_questions."
            )
        return self


class StudyAnalysisRequest(BaseModel):
    """Input payload for deterministic study performance analysis."""

    model_config = ConfigDict(extra="forbid")

    attempts: list[QuizAttemptRecord] = Field(default_factory=list, max_length=500)
    weak_threshold_pct: float = Field(default=60.0, ge=10.0, le=90.0)
    strong_threshold_pct: float = Field(default=80.0, ge=50.0, le=100.0)


class TopicPerformance(BaseModel):
    """Aggregated topic performance summary."""

    topic: str
    attempts_count: int
    total_questions: int
    total_correct: int
    accuracy_percentage: float
    average_score_percentage: float
    status: Literal["weak", "moderate", "strong"]


class StudyRecommendation(BaseModel):
    """Rule-based actionable study recommendation."""

    priority: RecommendationPriority
    category: str
    topic: str | None = None
    message: str


class StudyAnalysisResponse(BaseModel):
    """Complete study diagnostics, trends, weak/strong topics & recommendations."""

    total_attempts: int
    overall_accuracy_percentage: float
    average_score_percentage: float
    average_duration_seconds: float
    trend_direction: TrendDirection
    trend_delta_percentage: float
    strong_topics: list[TopicPerformance]
    moderate_topics: list[TopicPerformance]
    weak_topics: list[TopicPerformance]
    recommendations: list[StudyRecommendation]


# =====================================================================
# 4. Spaced Repetition Engine Schemas
# =====================================================================

CardDifficulty = Literal["easy", "medium", "hard"]
MasteryStatus = Literal["learning", "reviewing", "mastered"]


class ReviewHistoryEntry(BaseModel):
    """Previous spaced-repetition review event for a card."""

    model_config = ConfigDict(extra="forbid")

    quality: int = Field(..., ge=0, le=5)
    reviewed_at: datetime
    interval_days: int = Field(..., ge=1, le=3650)


class SpacedRepetitionReviewRequest(BaseModel):
    """Input payload for calculating the next SM-2-inspired review schedule."""

    model_config = ConfigDict(extra="forbid")

    card_id: str = Field(..., min_length=1, max_length=100)
    quality: int = Field(..., ge=0, le=5)
    repetitions: int = Field(default=0, ge=0, le=1000)
    interval_days: int = Field(default=0, ge=0, le=3650)
    ease_factor: float = Field(default=2.5, ge=1.3, le=4.0)
    difficulty: CardDifficulty = "medium"
    reviewed_at: datetime | None = None
    review_history: list[ReviewHistoryEntry] = Field(
        default_factory=list,
        max_length=500,
    )

    @field_validator("card_id", mode="before")
    @classmethod
    def _strip_card_id(cls, value: object) -> object:
        return _strip_required_string(value)


class SpacedRepetitionReviewResponse(BaseModel):
    """Updated scheduling state and next review date."""

    card_id: str
    quality: int
    repetitions: int
    interval_days: int
    ease_factor: float
    difficulty: CardDifficulty
    lapsed: bool
    mastery_status: MasteryStatus
    next_review_date: datetime
    total_reviews: int
    average_quality: float


class FlashcardDueItem(BaseModel):
    """Card entry evaluated for due-queue prioritization."""

    model_config = ConfigDict(extra="forbid")

    card_id: str = Field(..., min_length=1, max_length=100)
    next_review_date: datetime
    difficulty: CardDifficulty = "medium"
    ease_factor: float = Field(default=2.5, ge=1.3, le=4.0)


class DueCardPriority(BaseModel):
    """Prioritized due flashcard result."""

    card_id: str
    is_due: bool
    overdue_hours: float
    priority_score: float


# =====================================================================
# 5. BM25 Retrieval Engine Schemas
# =====================================================================


class DocumentPassage(BaseModel):
    """Single document passage / chunk indexed for BM25 ranking."""

    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=1, max_length=128)
    text: str = Field(..., min_length=1, max_length=8000)
    page_number: int | None = Field(default=None, ge=1, le=50_000)
    metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("id", "text", mode="before")
    @classmethod
    def _strip_passage_fields(cls, value: object) -> object:
        return _strip_required_string(value)


class Bm25SearchRequest(BaseModel):
    """Query & passage set submitted to the BM25 Retrieval Engine."""

    model_config = ConfigDict(extra="forbid")

    query: str = Field(..., min_length=1, max_length=500)
    passages: list[DocumentPassage] = Field(..., min_length=1, max_length=500)
    top_k: int = Field(default=5, ge=1, le=50)
    k1: float = Field(default=1.5, ge=0.1, le=3.0)
    b: float = Field(default=0.75, ge=0.0, le=1.0)
    min_score: float = Field(default=0.0, ge=0.0)

    @field_validator("query", mode="before")
    @classmethod
    def _strip_query(cls, value: object) -> object:
        return _strip_required_string(value)


class Bm25ScoredPassage(BaseModel):
    """Ranked passage with BM25 relevance score and matched query terms."""

    id: str
    text: str
    page_number: int | None = None
    score: float
    matched_terms: list[str]
    metadata: dict[str, Any] = Field(default_factory=dict)


class Bm25SearchResponse(BaseModel):
    """BM25 retrieval results returned for RAG / PDF grounding."""

    query: str
    query_tokens: list[str]
    total_passages_indexed: int
    results: list[Bm25ScoredPassage]
