"""Pydantic v2 request and response schemas for NeuroCore Coding Intelligence."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

SupportedCodingLanguage = Literal["python", "javascript", "typescript", "unsupported"]
SeverityLevel = Literal["critical", "high", "medium", "low", "info"]
TestCaseCategory = Literal["happy-path", "edge-case", "boundary", "invalid-input"]


def _strip_source_code(value: object) -> object:
    if isinstance(value, str):
        # Preserve indentation while rejecting empty whitespace-only submissions
        if not value.strip():
            raise ValueError("Source code cannot be empty or whitespace-only.")
        return value
    return value


class CodingBaseRequest(BaseModel):
    """Common validated request for deterministic static code inspection."""

    model_config = ConfigDict(extra="forbid")

    code: str = Field(..., min_length=1, max_length=50_000)
    language: str = Field(default="auto", min_length=1, max_length=40)

    @field_validator("code", mode="before")
    @classmethod
    def _validate_code(cls, value: object) -> object:
        return _strip_source_code(value)

    @field_validator("language", mode="before")
    @classmethod
    def _normalize_language(cls, value: object) -> object:
        if isinstance(value, str):
            trimmed = value.strip().lower()
            return trimmed if trimmed else "auto"
        return value


class CodingTestCasesRequest(CodingBaseRequest):
    """Input request for deterministic test-case suggestion generation."""

    max_cases: int = Field(default=8, ge=1, le=20)


class CodingFinding(BaseModel):
    """Single deterministic static-analysis finding or syntax error."""

    id: str
    category: Literal[
        "syntax",
        "security",
        "bug-risk",
        "quality",
        "prompt-injection-comment",
        "unsupported-language",
    ]
    severity: SeverityLevel
    line: int | None = None
    column: int | None = None
    message: str
    suggestion: str


class FunctionStructureSummary(BaseModel):
    """Structural metrics captured per function in the submitted code."""

    name: str
    params: list[str]
    lineno: int
    cyclomatic_complexity: int
    max_loop_depth: int
    has_recursion: bool
    has_docstring: bool | None = None


class CodingStructureMetrics(BaseModel):
    """Overall static code structure & quality summary."""

    total_lines: int
    non_empty_lines: int
    comment_lines: int
    function_count: int
    class_count: int
    import_count: int
    functions: list[FunctionStructureSummary] = Field(default_factory=list)


class CodingComplexityResponse(BaseModel):
    """Transparent heuristic complexity analysis without executing user code."""

    detected_language: str
    supported: bool
    cyclomatic_complexity: int
    max_loop_nesting_depth: int
    recursion_detected: bool
    estimated_time_complexity: str
    estimated_space_complexity: str
    is_heuristic: bool = True
    confidence: Literal["medium", "low", "unavailable"]
    rationale: list[str]
    functions: list[FunctionStructureSummary] = Field(default_factory=list)
    disclaimer: str


class CodingAnalyzeResponse(BaseModel):
    """Complete static code analysis report from Python NeuroCore."""

    requested_language: str
    detected_language: str
    supported: bool
    analysis_mode: Literal["ast-python", "lexer-js-ts", "unsupported-partial"]
    syntax_valid: bool | None
    syntax_error: CodingFinding | None = None
    structure: CodingStructureMetrics
    complexity: CodingComplexityResponse
    findings: list[CodingFinding] = Field(default_factory=list)
    unsupported_features: list[str] = Field(default_factory=list)
    quality_score: int | None = Field(default=None, ge=0, le=100)
    verification_disclaimer: str


class TestCaseSuggestion(BaseModel):
    """Deterministic suggested test scenario derived from static signatures & control flow."""

    id: str
    target_function: str | None = None
    category: TestCaseCategory
    title: str
    input_description: str
    expected_behavior: str
    sample_assertion: str


class CodingTestCasesResponse(BaseModel):
    """Deterministic test-case suggestions generated safely without code execution."""

    detected_language: str
    supported: bool
    target_functions: list[str] = Field(default_factory=list)
    suggestions: list[TestCaseSuggestion] = Field(default_factory=list)
    unsupported_features: list[str] = Field(default_factory=list)
    disclaimer: str
