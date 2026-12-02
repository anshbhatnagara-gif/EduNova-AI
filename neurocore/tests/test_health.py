from fastapi.testclient import TestClient

from app.config import DEFAULT_CAPABILITIES, NeuroCoreSettings
from app.main import create_app


def test_health_endpoint_returns_expected_metadata() -> None:
    app = create_app(NeuroCoreSettings())
    client = TestClient(app)

    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "engine": "neurocore",
        "version": "0.1.0",
        "capabilities": list(DEFAULT_CAPABILITIES),
    }


def test_settings_bind_to_localhost_8001_by_default() -> None:
    settings = NeuroCoreSettings()
    assert settings.engine_name == "neurocore"
    assert settings.host == "127.0.0.1"
    assert settings.port == 8001


def test_neurocore_operates_without_external_llm_api_keys(monkeypatch) -> None:
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    custom_settings = NeuroCoreSettings(version="0.2.0-test")
    app = create_app(custom_settings)
    client = TestClient(app)

    response = client.get("/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["engine"] == "neurocore"
    assert payload["version"] == "0.2.0-test"
    assert "health" in payload["capabilities"]
