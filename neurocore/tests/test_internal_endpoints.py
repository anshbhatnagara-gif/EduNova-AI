from fastapi.testclient import TestClient
import pytest

from app.config import NeuroCoreSettings
from app.main import create_app

TEST_SECRET = "phase4b-internal-endpoint-test-secret"


def make_client(max_payload_bytes: int = 2_097_152) -> TestClient:
    app = create_app(
        NeuroCoreSettings(
            internal_secret=TEST_SECRET,
            max_payload_bytes=max_payload_bytes,
        )
    )
    return TestClient(app)


def auth_headers() -> dict[str, str]:
    return {"X-NeuroCore-Secret": TEST_SECRET} 


@pytest.mark.parametrize(
    ("path", "sample_body"),
    [
        ("/internal/v1/math/solve", {"expression": "2+2", "operation": "evaluate"}),
        (
            "/internal/v1/quiz/score",
            {
                "questions": [
                    {
                        "id": "q1",
                        "question": "Q?",
                        "options": ["A", "B"],
                        "correct_answer": "A",
                    }
                ],
                "answers": {"q1": "A"},
            },
        ),
        ("/internal/v1/study/analyze", {"attempts": []}),
        ("/internal/v1/flashcards/schedule", {"card_id": "c1", "quality": 4}),
        (
            "/internal/v1/retrieval/rank",
            {
                "query": "photosynthesis",
                "passages": [{"id": "p1", "text": "Photosynthesis in plants"}],
            },
        ),
    ],
)
def test_all_five_endpoints_require_valid_internal_secret(
    path: str, sample_body: dict
) -> None:
    client = make_client()

    missing = client.post(path, json=sample_body)
    assert missing.status_code == 401
    assert TEST_SECRET not in missing.text

    invalid = client.post(
        path,
        json=sample_body,
        headers={"X-NeuroCore-Secret": "invalid-secret"},
    )
    assert invalid.status_code == 401
    assert TEST_SECRET not in invalid.text


def test_math_solve_endpoint_modes_and_validation() -> None:
    client = make_client()

    eval_res = client.post(
        "/internal/v1/math/solve",
        json={"expression": "2 + 3 * sqrt(16)", "operation": "evaluate"},
        headers=auth_headers(),
    )
    assert eval_res.status_code == 200
    assert eval_res.json()["numeric_value"] == 14.0

    simp_res = client.post(
        "/internal/v1/math/solve",
        json={"expression": "(x^2 - 1)/(x - 1)", "operation": "simplify"},
        headers=auth_headers(),
    )
    assert simp_res.status_code == 200
    assert simp_res.json()["result"] == "x + 1"

    solve_res = client.post(
        "/internal/v1/math/solve",
        json={"expression": "2x + 3 = 11", "operation": "solve", "variable": "x"},
        headers=auth_headers(),
    )
    assert solve_res.status_code == 200
    assert solve_res.json()["solutions"] == ["4"]

    # Empty whitespace expression -> 400 safe error
    blank_res = client.post(
        "/internal/v1/math/solve",
        json={"expression": "   ", "operation": "evaluate"},
        headers=auth_headers(),
    )
    assert blank_res.status_code == 400

    # Injection / division-by-zero / DoS exponent -> 400 without traceback
    for bad_expr in ["__import__('os')", "1/0", "2 ** 9999"]:
        err_res = client.post(
            "/internal/v1/math/solve",
            json={"expression": bad_expr, "operation": "simplify"},
            headers=auth_headers(),
        )
        assert err_res.status_code == 400
        assert "Traceback" not in err_res.text

    # Over-length expression -> 422 Pydantic validation
    long_res = client.post(
        "/internal/v1/math/solve",
        json={"expression": "1+" * 140, "operation": "evaluate"},
        headers=auth_headers(),
    )
    assert long_res.status_code == 422


def test_quiz_score_endpoint_valid_and_invalid_inputs() -> None:
    client = make_client()

    ok_res = client.post(
        "/internal/v1/quiz/score",
        json={
            "questions": [
                {
                    "id": "q1",
                    "question": "Unit of electric resistance?",
                    "options": ["Ohm", "Volt", "Watt", "Ampere"],
                    "correct_answer": "Ohm",
                    "topic": "Physics",
                },
                {
                    "id": "q2",
                    "question": "pH of pure neutral water at 25C?",
                    "options": ["5", "7", "9", "14"],
                    "correct_answer": "7",
                    "topic": "Chemistry",
                },
            ],
            "answers": {"q1": "ohm"},
        },
        headers=auth_headers(),
    )
    assert ok_res.status_code == 200
    body = ok_res.json()
    assert body["correct_count"] == 1
    assert body["unanswered_count"] == 1
    assert body["score_percentage"] == 50.0
    assert len(body["topic_breakdown"]) == 2

    # Empty questions list rejected with 422
    empty_res = client.post(
        "/internal/v1/quiz/score",
        json={"questions": [], "answers": {}},
        headers=auth_headers(),
    )
    assert empty_res.status_code == 422

    # Blank option rejected with 422
    blank_opt_res = client.post(
        "/internal/v1/quiz/score",
        json={
            "questions": [
                {
                    "id": "q1",
                    "question": "Q",
                    "options": ["   ", "B"],
                    "correct_answer": "B",
                }
            ],
            "answers": {},
        },
        headers=auth_headers(),
    )
    assert blank_opt_res.status_code == 422


def test_study_analyze_endpoint_valid_empty_and_invalid_counts() -> None:
    client = make_client()

    empty_res = client.post(
        "/internal/v1/study/analyze",
        json={"attempts": []},
        headers=auth_headers(),
    )
    assert empty_res.status_code == 200
    assert empty_res.json()["total_attempts"] == 0
    assert empty_res.json()["trend_direction"] == "insufficient_data"

    ok_res = client.post(
        "/internal/v1/study/analyze",
        json={
            "attempts": [
                {
                    "topic": "Algebra",
                    "total_questions": 10,
                    "correct_count": 4,
                    "unanswered_count": 1,
                    "score_percentage": 40,
                    "duration_seconds": 140,
                    "created_at": "2026-11-28T10:00:00Z",
                },
                {
                    "topic": "Biology",
                    "total_questions": 10,
                    "correct_count": 9,
                    "unanswered_count": 0,
                    "score_percentage": 90,
                    "duration_seconds": 110,
                    "created_at": "2026-12-01T10:00:00Z",
                },
            ]
        },
        headers=auth_headers(),
    )
    assert ok_res.status_code == 200
    data = ok_res.json()
    assert data["trend_direction"] == "improving"
    assert [t["topic"] for t in data["weak_topics"]] == ["Algebra"]
    assert [t["topic"] for t in data["strong_topics"]] == ["Biology"]

    # Inconsistent counts (correct + unanswered > total) rejected with 422
    bad_counts = client.post(
        "/internal/v1/study/analyze",
        json={
            "attempts": [
                {
                    "topic": "Algebra",
                    "total_questions": 5,
                    "correct_count": 4,
                    "unanswered_count": 3,
                    "score_percentage": 80,
                    "created_at": "2026-12-01T10:00:00Z",
                }
            ]
        },
        headers=auth_headers(),
    )
    assert bad_counts.status_code == 422


def test_flashcards_schedule_endpoint_valid_and_boundary_errors() -> None:
    client = make_client()

    ok_res = client.post(
        "/internal/v1/flashcards/schedule",
        json={
            "card_id": "deck1-card5",
            "quality": 5,
            "repetitions": 2,
            "interval_days": 6,
            "ease_factor": 2.5,
            "difficulty": "medium",
            "reviewed_at": "2026-12-02T12:00:00Z",
            "review_history": [
                {
                    "quality": 4,
                    "reviewed_at": "2026-11-25T12:00:00Z",
                    "interval_days": 1,
                }
            ],
        },
        headers=auth_headers(),
    )
    assert ok_res.status_code == 200
    data = ok_res.json()
    assert data["repetitions"] == 3
    assert data["interval_days"] > 6
    assert data["mastery_status"] == "reviewing"
    assert data["total_reviews"] == 2

    bad_quality = client.post(
        "/internal/v1/flashcards/schedule",
        json={"card_id": "c1", "quality": 6},
        headers=auth_headers(),
    )
    assert bad_quality.status_code == 422


def test_retrieval_rank_endpoint_english_hindi_and_empty_inputs() -> None:
    client = make_client()

    en_res = client.post(
        "/internal/v1/retrieval/rank",
        json={
            "query": "chloroplast photosynthesis glucose",
            "passages": [
                {"id": "p1", "page_number": 1, "text": "Linear equations use matrices."},
                {
                    "id": "p2",
                    "page_number": 2,
                    "text": "Inside the chloroplast, photosynthesis converts light into glucose.",
                },
            ],
            "top_k": 2,
        },
        headers=auth_headers(),
    )
    assert en_res.status_code == 200
    assert en_res.json()["results"][0]["id"] == "p2"

    hi_res = client.post(
        "/internal/v1/retrieval/rank",
        json={
            "query": "क्लोरोप्लास्ट प्रकाश संश्लेषण",
            "passages": [
                {"id": "hi-1", "page_number": 1, "text": "क्लोरोप्लास्ट में प्रकाश संश्लेषण होता है।"},
                {"id": "hi-2", "page_number": 2, "text": "न्यूटन के गति के तीन नियम हैं।"},
            ],
            "top_k": 2,
        },
        headers=auth_headers(),
    )
    assert hi_res.status_code == 200
    assert hi_res.json()["results"][0]["id"] == "hi-1"

    # Blank whitespace query or empty passage list rejected with 422
    blank_query = client.post(
        "/internal/v1/retrieval/rank",
        json={"query": "   ", "passages": [{"id": "p1", "text": "hello world"}]},
        headers=auth_headers(),
    )
    assert blank_query.status_code == 422

    empty_passages = client.post(
        "/internal/v1/retrieval/rank",
        json={"query": "hello", "passages": []},
        headers=auth_headers(),
    )
    assert empty_passages.status_code == 422


def test_malformed_json_payload_size_limit_and_safe_error_handling() -> None:
    small_client = make_client(max_payload_bytes=1024)

    malformed = small_client.post(
        "/internal/v1/math/solve",
        content="{broken json",
        headers={**auth_headers(), "Content-Type": "application/json"},
    )
    assert malformed.status_code == 422

    too_large = small_client.post(
        "/internal/v1/retrieval/rank",
        json={
            "query": "test",
            "passages": [{"id": "big", "text": "x" * 1500}],
        },
        headers=auth_headers(),
    )
    assert too_large.status_code == 413
    assert "maximum allowed size" in too_large.json()["detail"]

    # Unconfigured server secret -> 503
    unconfigured = TestClient(create_app(NeuroCoreSettings(internal_secret=None)))
    unauth = unconfigured.post(
        "/internal/v1/study/analyze",
        json={"attempts": []},
    )
    assert unauth.status_code == 503
