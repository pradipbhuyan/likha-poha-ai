"""Offline logging read safety checks; no live database is used."""
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routes import admin_platform_settings
from app.services.auth_service import require_admin


@pytest.mark.parametrize(
    ("rows", "expected"),
    [
        ([], {"success": True, "logging_enabled": True, "log_level": "INFO"}),
        ([{"value": {"logging_enabled": False, "log_level": "ERROR"}}],
         {"success": True, "logging_enabled": False, "log_level": "ERROR"}),
    ],
)
def test_logging_read_returns_defaults_only_for_absent_row(monkeypatch, rows, expected):
    client = MagicMock()
    query = client.table.return_value.select.return_value.eq.return_value.limit.return_value
    query.execute.return_value = SimpleNamespace(data=rows)
    monkeypatch.setattr(admin_platform_settings, "admin_client", client)
    app.dependency_overrides[require_admin] = lambda: {"profile": {"role": "admin"}}
    try:
        with TestClient(app) as http:
            response = http.get("/api/admin-control/logging-settings")
        assert response.status_code == 200
        assert response.json() == expected
        client.table.return_value.upsert.assert_not_called()
    finally:
        app.dependency_overrides.pop(require_admin, None)


@pytest.mark.parametrize("failure", ["database", "malformed", "missing_value", "invalid_response"])
def test_logging_read_failure_does_not_return_successful_defaults(monkeypatch, failure):
    client = MagicMock()
    query = client.table.return_value.select.return_value.eq.return_value.limit.return_value
    if failure == "database":
        query.execute.side_effect = RuntimeError("sensitive synthetic database failure")
    elif failure == "malformed":
        query.execute.return_value = SimpleNamespace(data=[{"value": ["invalid"]}])
    elif failure == "missing_value":
        query.execute.return_value = SimpleNamespace(data=[{}])
    else:
        query.execute.return_value = SimpleNamespace(data=None)
    monkeypatch.setattr(admin_platform_settings, "admin_client", client)
    app.dependency_overrides[require_admin] = lambda: {"profile": {"role": "admin"}}
    try:
        with TestClient(app) as http:
            response = http.get("/api/admin-control/logging-settings")
        assert response.status_code == 503
        assert response.json() == {"detail": "Unable to load logging settings."}
        assert "sensitive synthetic database failure" not in response.text
        client.table.return_value.upsert.assert_not_called()
    finally:
        app.dependency_overrides.pop(require_admin, None)
