import hmac
from fastapi.testclient import TestClient

from app.config import DEFAULT_CAPABILITIES, NeuroCoreSettings
from app.main import create_app


TEST_SECRET = "super-secure-internal-test-secret-key"


def test_internal_status_succeeds_with_valid_secret() -> None:
    app = create_app(NeuroCoreSettings(internal_secret=TEST_SECRET))
    client = TestClient(app)

    response = client.get(
        "/internal/v1/status",
        headers={
            "X-NeuroCore-Secret": TEST_SECRET,
            "X-Request-Id": "express-req-42",
        },
    )

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "engine": "neurocore",
        "version": "0.1.0",
        "environment": "development",
        "authenticated": True,
        "capabilities": list(DEFAULT_CAPABILITIES),
        "request_id": "express-req-42",
    }
    assert TEST_SECRET not in response.text


def test_internal_status_rejects_missing_secret_with_401() -> None:
    app = create_app(NeuroCoreSettings(internal_secret=TEST_SECRET))
    client = TestClient(app)

    response = client.get("/internal/v1/status")
    assert response.status_code == 401
    assert response.json()["detail"] == "Missing internal authentication secret."
    assert TEST_SECRET not in response.text

    blank_response = client.get(
        "/internal/v1/status",
        headers={"X-NeuroCore-Secret": "   "},
    )
    assert blank_response.status_code == 401


def test_internal_status_rejects_invalid_secret_with_401_and_uses_compare_digest(
    monkeypatch,
) -> None:
    called = False
    real_compare = hmac.compare_digest

    def spy_compare(a: bytes, b: bytes) -> bool:
        nonlocal called
        called = True
        return real_compare(a, b)

    monkeypatch.setattr(hmac, "compare_digest", spy_compare)

    app = create_app(NeuroCoreSettings(internal_secret=TEST_SECRET))
    client = TestClient(app)

    response = client.get(
        "/internal/v1/status",
        headers={"X-NeuroCore-Secret": "wrong-secret"},
    )

    assert called is True
    assert response.status_code == 401
    assert response.json()["detail"] == "Invalid internal authentication secret."
    assert TEST_SECRET not in response.text


def test_health_remains_public_with_or_without_secret() -> None:
    app_with_secret = create_app(NeuroCoreSettings(internal_secret=TEST_SECRET))
    res1 = TestClient(app_with_secret).get("/health")
    assert res1.status_code == 200
    assert res1.json()["engine"] == "neurocore"

    app_without_secret = create_app(NeuroCoreSettings(internal_secret=None))
    res2 = TestClient(app_without_secret).get("/health")
    assert res2.status_code == 200
    assert res2.json()["engine"] == "neurocore"


def test_missing_server_secret_configuration_fails_securely(monkeypatch) -> None:
    monkeypatch.delenv("NEUROCORE_INTERNAL_SECRET", raising=False)

    settings = NeuroCoreSettings(internal_secret="   ")
    assert settings.get_internal_secret_value() is None

    app = create_app(settings)
    client = TestClient(app)

    # Reject even if caller passes empty or arbitrary header
    res_no_header = client.get("/internal/v1/status")
    assert res_no_header.status_code == 503

    res_empty_header = client.get(
        "/internal/v1/status",
        headers={"X-NeuroCore-Secret": ""},
    )
    assert res_empty_header.status_code == 503


def test_pydantic_validation_and_secret_masking(monkeypatch) -> None:
    monkeypatch.setenv("NEUROCORE_INTERNAL_SECRET", TEST_SECRET)
    app = create_app()
    client = TestClient(app)

    # Valid query param toggles capabilities cleanly
    ok_res = client.get(
        "/internal/v1/status?include_capabilities=false",
        headers={"X-NeuroCore-Secret": TEST_SECRET},
    )
    assert ok_res.status_code == 200
    assert ok_res.json()["capabilities"] == []

    # Invalid extra query parameter is rejected by Pydantic extra="forbid"
    bad_query_res = client.get(
        "/internal/v1/status?unexpected=1",
        headers={"X-NeuroCore-Secret": TEST_SECRET},
    )
    assert bad_query_res.status_code == 422

    # Invalid correlation ID header is rejected by Pydantic pattern validation
    bad_header_res = client.get(
        "/internal/v1/status",
        headers={
            "X-NeuroCore-Secret": TEST_SECRET,
            "X-Request-Id": "bad header value!",
        },
    )
    assert bad_header_res.status_code == 422

    # Settings repr/str never expose raw secret value
    cfg = NeuroCoreSettings()
    assert TEST_SECRET not in repr(cfg)
    assert TEST_SECRET not in str(cfg)
