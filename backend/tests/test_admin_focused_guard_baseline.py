"""In-process guard characterization; all persistence and identities are synthetic."""

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routes import admin_ai_settings, admin_control, admin_payment_logs, ai_studio
from app.services import auth_service, openai_service


ROUTES = [
    ("PUT", "/api/admin-control/ai-settings", {"api_enabled": True}),
    ("PATCH", "/api/admin/ai-studio/providers/openai", {"set_as_fallback": True}),
    ("PATCH", "/api/admin-control/access/synthetic-student", {"access_cbse": True}),
    ("PATCH", "/api/admin-control/status/synthetic-student", {"account_status": "suspended"}),
    ("PATCH", "/api/admin-control/limits/synthetic-student", {"daily_token_limit": 10}),
    ("GET", "/api/admin-control/payment-logs", None),
]


@pytest.fixture
def focused_guard(monkeypatch):
    actor = {"id": "synthetic-actor", "role": "admin"}
    monkeypatch.setitem(
        app.dependency_overrides, auth_service.get_current_user,
        lambda: SimpleNamespace(id="synthetic-actor"),
    )
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: actor)
    db = MagicMock()
    db.table.return_value.select.return_value.order.return_value.execute.return_value.data = []
    db.table.return_value.update.return_value.eq.return_value.eq.return_value.execute.return_value.data = [
        {"id": "synthetic-student"},
    ]
    monkeypatch.setattr(admin_ai_settings, "admin_client", db)
    monkeypatch.setattr(admin_control, "admin_client", db)
    monkeypatch.setattr(admin_payment_logs, "admin_client", db)
    monkeypatch.setattr(admin_ai_settings, "_load_ai_settings_row", lambda: {})
    monkeypatch.setattr(openai_service, "force_refresh_settings", MagicMock())
    save_provider = MagicMock(return_value={"success": True, "message": "synthetic"})
    monkeypatch.setattr(ai_studio, "save_provider", save_provider)
    return TestClient(app), actor, db, save_provider


@pytest.mark.parametrize("role", ["student", "parent", "teacher", "principal", "sales"])
@pytest.mark.parametrize(("method", "path", "payload"), ROUTES)
def test_non_admin_is_denied_before_downstream_calls(focused_guard, role, method, path, payload):
    client, actor, db, save_provider = focused_guard
    actor["role"] = role
    response = client.request(method, path, json=payload)
    assert response.status_code == 403
    assert response.json()["detail"] == "Admin access required"
    db.table.assert_not_called()
    save_provider.assert_not_called()


@pytest.mark.parametrize(("method", "path", "payload"), ROUTES)
def test_anonymous_is_denied_before_downstream_calls(focused_guard, monkeypatch, method, path, payload):
    client, _, db, save_provider = focused_guard
    monkeypatch.delitem(app.dependency_overrides, auth_service.get_current_user)
    response = client.request(method, path, json=payload)
    assert response.status_code in (401, 403)
    db.table.assert_not_called()
    save_provider.assert_not_called()


@pytest.mark.parametrize(("method", "path", "payload"), ROUTES)
def test_admin_reaches_mocked_handler(focused_guard, method, path, payload):
    client, _, db, save_provider = focused_guard
    response = client.request(method, path, json=payload)
    assert response.status_code == 200
    assert response.json()["success"] is True
    if "ai-studio" in path:
        save_provider.assert_called_once_with(
            "openai", {"set_as_fallback": True}, "synthetic-actor",
        )
        db.table.assert_not_called()
    else:
        db.table.assert_called()
        save_provider.assert_not_called()
