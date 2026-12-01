"""Offline authorization baseline for School Outreach routes."""

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

import app.routes.admin_school_outreach as outreach
import app.services.auth_service as auth
from app.main import app


@pytest.fixture
def outreach_client(monkeypatch):
    actor = {"id": "actor-1", "role": "admin"}
    identity = SimpleNamespace(id="actor-1")
    monkeypatch.setitem(app.dependency_overrides, auth.get_current_user, lambda: identity)
    monkeypatch.setattr(auth, "get_user_profile", lambda user_id: actor)
    services = {
        "get_summary": MagicMock(return_value={"total": 0}),
        "list_principals": MagicMock(return_value={"rows": [], "total": 0}),
        "queue_send": MagicMock(return_value=1),
        "mark_responded": MagicMock(return_value=1),
    }
    for name, mock in services.items():
        monkeypatch.setattr(outreach.svc, name, mock)
    return TestClient(app), actor, services


ROUTES = [
    ("GET", "/api/admin/outreach/summary", None),
    ("GET", "/api/admin/outreach/states", None),
    ("GET", "/api/admin/outreach/principals", None),
    ("POST", "/api/admin/outreach/send", {"emails": ["user@example.test"], "type": "initial"}),
    ("POST", "/api/admin/outreach/mark-responded", {"emails": ["user@example.test"]}),
]


@pytest.mark.parametrize("role", ["student", "parent", "teacher", "principal", "sales"])
@pytest.mark.parametrize("method,path,payload", ROUTES)
def test_non_admin_is_denied_before_service(outreach_client, role, method, path, payload):
    client, actor, services = outreach_client
    actor["role"] = role
    response = client.request(method, path, json=payload)
    assert response.status_code == 403
    for mock in services.values():
        mock.assert_not_called()


@pytest.mark.parametrize("method,path,payload", ROUTES)
def test_anonymous_is_denied_before_service(outreach_client, monkeypatch, method, path, payload):
    client, _, services = outreach_client
    monkeypatch.delitem(app.dependency_overrides, auth.get_current_user)
    response = client.request(method, path, json=payload)
    assert response.status_code in (401, 403)
    for mock in services.values():
        mock.assert_not_called()


def test_admin_summary_reaches_mocked_service(outreach_client):
    client, _, services = outreach_client
    response = client.get("/api/admin/outreach/summary")
    assert response.status_code == 200
    assert response.json() == {"success": True, "summary": {"total": 0}}
    services["get_summary"].assert_called_once_with()
