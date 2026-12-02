# EduNova NeuroCore — Python Intelligence Engine

Independent FastAPI microservice powering deterministic, offline, API-key-free intelligence capabilities (**Math Solver**, **MCQ Quiz Scorer**, **Study Performance Analyzer**, **SM-2 Spaced Repetition Scheduler**, and **BM25 Retrieval Ranker**) alongside EduNova AI's Express backend.

## Python Compatibility

- **Verified runtime**: Python **3.15.1** (`pydantic_core` native `cp315-win_amd64` wheel + `sympy-1.14.0` / `mpmath-1.3.0` `py3-none-any` wheels verified).
- **Recommended runtime for future compiled ML extensions**: **Python 3.12 or 3.13** is recommended if adding compiled scientific packages (`numpy`, `scipy`, `scikit-learn`) later.

## Setup & Installation

### Windows (PowerShell)

```powershell
cd neurocore
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

### Environment Configuration

Copy [.env.example](.env.example) to `.env` or set environment variables directly in PowerShell before starting Uvicorn.
Protected routes (`/internal/v1/*`) verify incoming requests against `NEUROCORE_INTERNAL_SECRET` using constant-time `hmac.compare_digest`. If `NEUROCORE_INTERNAL_SECRET` is unset, protected endpoints fail closed (`HTTP 503`), while `GET /health` remains accessible locally.

> Never expose `NEUROCORE_INTERNAL_SECRET` in frontend `VITE_` environment variables or commit `.env` secrets.

```powershell
$env:NEUROCORE_HOST = "127.0.0.1"
$env:NEUROCORE_PORT = "8001"
$env:NEUROCORE_INTERNAL_SECRET = "dev-local-neurocore-secret-change-me"
```

## Running the Service

Starts on `http://127.0.0.1:8001` by default (independent of Groq and Gemini API keys):

```powershell
cd neurocore
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8001 --reload
```

Or run directly with Python:

```powershell
cd neurocore
.\.venv\Scripts\python.exe -m app.main
```

---

## API Reference

All `/internal/v1/*` routes require `X-NeuroCore-Secret: <NEUROCORE_INTERNAL_SECRET>`, enforce strict Pydantic validation (`extra="forbid"`), enforce payload size limits (`2 MB` default, `HTTP 413`), and never expose secrets or stack traces.

### Public Health Check

- **`GET /health`** — Returns `{ "status": "ok", "engine": "neurocore", "version": "0.1.0", "capabilities": [...] }`.

### Protected Status

- **`GET /internal/v1/status`** — Verifies authentication and returns engine metadata + active capabilities.

### 1. Math Engine — `POST /internal/v1/math/solve`

AST-whitelisted arithmetic evaluation, SymPy simplification, and algebraic equation solving (no `eval()`/`exec()`).

**Request:**
```json
{
  "expression": "2x + 3 = 11",
  "operation": "solve",
  "variable": "x"
}
```

**Response:**
```json
{
  "operation": "solve",
  "input_expression": "2x + 3 = 11",
  "normalized_expression": "2*x + 3 = 11",
  "result": "4",
  "numeric_value": null,
  "solutions": ["4"],
  "variables": ["x"]
}
```

### 2. Quiz Engine — `POST /internal/v1/quiz/score`

Deterministic MCQ scoring and topic-level accuracy breakdown.

**Request:**
```json
{
  "questions": [
    {
      "id": "q1",
      "question": "SI unit of resistance?",
      "options": ["Ohm", "Volt", "Watt", "Ampere"],
      "correct_answer": "Ohm",
      "topic": "Physics"
    }
  ],
  "answers": { "q1": "ohm" }
}
```

**Response:**
```json
{
  "total_questions": 1,
  "correct_count": 1,
  "incorrect_count": 0,
  "unanswered_count": 0,
  "score_percentage": 100.0,
  "accuracy_ratio": 1.0,
  "question_grades": [
    {
      "question_id": "q1",
      "topic": "Physics",
      "user_answer": "ohm",
      "correct_answer": "Ohm",
      "is_correct": true,
      "is_unanswered": false
    }
  ],
  "topic_breakdown": [
    {
      "topic": "Physics",
      "total": 1,
      "correct": 1,
      "incorrect": 0,
      "unanswered": 0,
      "accuracy_percentage": 100.0
    }
  ]
}
```

### 3. Study Analyzer — `POST /internal/v1/study/analyze`

Analyzes chronological quiz history to detect weak/strong topics, performance trends, and deterministic study recommendations.

**Request:**
```json
{
  "attempts": [
    {
      "topic": "Thermodynamics",
      "total_questions": 10,
      "correct_count": 4,
      "unanswered_count": 1,
      "score_percentage": 40.0,
      "duration_seconds": 150,
      "created_at": "2026-12-01T10:00:00Z"
    }
  ]
}
```

### 4. Spaced Repetition — `POST /internal/v1/flashcards/schedule`

Computes SM-2-inspired review intervals, ease factor updates, mastery status, and next review timestamps.

**Request:**
```json
{
  "card_id": "bio-12",
  "quality": 5,
  "repetitions": 2,
  "interval_days": 6,
  "ease_factor": 2.5,
  "difficulty": "medium"
}
```

### 5. BM25 Retrieval — `POST /internal/v1/retrieval/rank`

Ranks English and Hindi Devanagari document passages against a search query via Okapi BM25.

**Request:**
```json
{
  "query": "photosynthesis chloroplasts",
  "passages": [
    { "id": "p1-c0", "page_number": 1, "text": "Photosynthesis occurs in chloroplasts." }
  ],
  "top_k": 5
}
```

---

## Running Tests

```powershell
cd neurocore
.\.venv\Scripts\python.exe -m pytest -v
```
