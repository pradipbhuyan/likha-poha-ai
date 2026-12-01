"""Offline HTTP baseline for admin View as User guards and audit attribution."""

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

import app.routes.admin_control as admin_control
import app.routes.admin_support as support
import app.services.auth_service as auth
from app.main import app


@pytest.fixture
def view_as_client(monkeypatch):
    """Use the real admin guard with synthetic identities and in-memory mocks."""
    identity = SimpleNamespace(id="actor-1")
    actor_profile = {"id": "actor-1", "role": "admin"}
    target = {
        "id": "student-1", "username": "Synthetic Student", "role": "student",
        "grade": "Grade 9", "subscription_plan": "free",
        "access_cbse": False, "account_status": "active",
    }
    profile_lookup = MagicMock(side_effect=lambda user_id: actor_profile)
    target_lookup = MagicMock(return_value=(target, None))
    audit = MagicMock()
    monkeypatch.setitem(app.dependency_overrides, auth.get_current_user, lambda: identity)
    monkeypatch.setattr(auth, "get_user_profile", profile_lookup)
    monkeypatch.setattr(support, "_safe_one", target_lookup)
    monkeypatch.setattr(support, "write_audit_event", audit)
    monkeypatch.setattr(support, "resolve_user_subscription", lambda user_id: {"source": "free"})
    monkeypatch.setattr(admin_control, "build_student_activity", lambda username: None)
    return TestClient(app), actor_profile, target, target_lookup, audit


@pytest.mark.parametrize("role", ["student", "parent", "teacher", "principal", "sales"])
@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("GET", "/api/admin/support/view-as/student-1", None),
        ("POST", "/api/admin/support/log-impersonation-event",
         {"event_type": "impersonation.ended", "target_user_id": "student-1"}),
    ],
)
def test_non_admin_roles_are_denied_before_handler(view_as_client, role, method, path, payload):
    client, actor, _, target_lookup, audit = view_as_client
    actor["role"] = role
    response = client.request(method, path, json=payload)
    assert response.status_code == 403
    target_lookup.assert_not_called()
    audit.assert_not_called()


@pytest.mark.parametrize("method,path,payload", [
    ("GET", "/api/admin/support/view-as/student-1", None),
    ("POST", "/api/admin/support/log-impersonation-event",
     {"event_type": "impersonation.ended", "target_user_id": "student-1"}),
])
def test_anonymous_request_is_denied_before_handler(view_as_client, monkeypatch, method, path, payload):
    client, _, _, target_lookup, audit = view_as_client
    monkeypatch.delitem(app.dependency_overrides, auth.get_current_user)
    response = client.request(method, path, json=payload)
    assert response.status_code in (401, 403)
    target_lookup.assert_not_called()
    audit.assert_not_called()


def test_admin_view_as_returns_restrictions_and_started_event(view_as_client):
    client, _, _, _, audit = view_as_client
    response = client.get("/api/admin/support/view-as/student-1")
    assert response.status_code == 200
    body = response.json()
    assert body["success"] is True
    assert body["view_as"]["user_id"] == "student-1"
    assert set(body["restrictions"]) == {
        "no_payment_actions", "no_password_changes", "no_destructive_actions",
        "no_admin_actions", "read_only",
    }
    audit.assert_called_once()
    assert audit.call_args.kwargs["event_type"] == "impersonation.started"
    assert audit.call_args.kwargs["target_user_id"] == "student-1"
    assert audit.call_args.kwargs["metadata"] == {"read_only": True}


def test_authenticated_user_identity_is_used_not_profile_or_target(view_as_client):
    client, actor, _, _, audit = view_as_client
    actor["id"] = "different-profile-id"
    response = client.get("/api/admin/support/view-as/student-1")
    assert response.status_code == 200
    assert response.json()["success"] is True
    assert audit.call_args.kwargs["actor_user_id"] == "actor-1"
    assert audit.call_args.kwargs["target_user_id"] == "student-1"


def test_admin_target_is_denied_and_audited(view_as_client):
    client, _, target, _, audit = view_as_client
    target["role"] = "admin"
    response = client.get("/api/admin/support/view-as/student-1")
    assert response.status_code == 200
    assert response.json() == {"success": False, "error": "Cannot view-as another admin."}
    assert audit.call_args.kwargs["actor_user_id"] == "actor-1"
    assert audit.call_args.kwargs["target_user_id"] == "student-1"
    assert audit.call_args.kwargs["event_type"] == "impersonation.denied"
    assert audit.call_args.kwargs["metadata"]["reason"] == "cannot_impersonate_admin"


@pytest.mark.parametrize("target_role", ["student", "admin"])
def test_view_as_audit_identifies_authenticated_admin(view_as_client, target_role):
    client, _, target, _, audit = view_as_client
    target["role"] = target_role
    response = client.get("/api/admin/support/view-as/student-1")
    assert response.status_code == 200
    audit.assert_called_once()
    assert audit.call_args.kwargs["actor_user_id"] == "actor-1"
    assert audit.call_args.kwargs["target_user_id"] == "student-1"
    assert audit.call_args.kwargs["event_type"] == (
        "impersonation.denied" if target_role == "admin" else "impersonation.started"
    )


def test_view_as_lifecycle_audit_identifies_authenticated_admin(view_as_client):
    client, _, _, _, audit = view_as_client
    response = client.post(
        "/api/admin/support/log-impersonation-event",
        json={"event_type": "impersonation.ended", "target_user_id": "student-1"},
    )
    assert response.status_code == 200
    assert response.json()["success"] is True
    audit.assert_called_once()
    assert response.json() == {"success": True, "event_type": "impersonation.ended", "logged": True}
    assert audit.call_args.kwargs["actor_user_id"] == "actor-1"
    assert audit.call_args.kwargs["target_user_id"] == "student-1"
    assert audit.call_args.kwargs["event_type"] == "impersonation.ended"
    assert audit.call_args.kwargs["metadata"] == {"source": "frontend"}


@pytest.mark.parametrize("lookup", [(None, None), (None, "synthetic lookup error")])
def test_missing_or_failed_target_keeps_response_and_emits_no_audit(view_as_client, lookup):
    client, _, _, target_lookup, audit = view_as_client
    target_lookup.return_value = lookup
    response = client.get("/api/admin/support/view-as/missing")
    assert response.status_code == 200
    assert response.json() == {"success": False, "error": "User not found"}
    audit.assert_not_called()
