"""Network-free characterization of outreach and payment report contracts."""

from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routes import admin_payment_logs, admin_school_outreach
from app.services import auth_service


@pytest.fixture
def outreach_client(monkeypatch):
    actor = SimpleNamespace(id="synthetic-admin")
    monkeypatch.setitem(app.dependency_overrides, auth_service.get_current_user, lambda: actor)
    monkeypatch.setattr(
        auth_service,
        "get_user_profile",
        lambda _: {"id": "synthetic-admin", "role": "admin"},
    )
    service = admin_school_outreach.svc
    monkeypatch.setattr(service, "list_principals", MagicMock(return_value={
        "rows": [{"email": "principal@example.test"}],
        "total": 23,
    }))
    monkeypatch.setattr(service, "queue_send", MagicMock(return_value=0))
    monkeypatch.setattr(service, "mark_responded", MagicMock(return_value=2))
    with TestClient(app) as client:
        yield client, service


def test_outreach_filters_and_pagination_pass_through(outreach_client):
    client, service = outreach_client
    response = client.get("/api/admin/outreach/principals", params={
        "status": "Sent", "needs_reminder": "true", "q": "synthetic",
        "state": "Test State", "limit": 10, "offset": 20,
    })
    assert response.status_code == 200
    assert response.json() == {
        "success": True,
        "principals": [{"email": "principal@example.test"}],
        "total": 23,
    }
    service.list_principals.assert_called_once_with(
        status="Sent", needs_reminder=True, q="synthetic",
        state="Test State", limit=10, offset=20,
    )


def test_outreach_default_pagination(outreach_client):
    client, service = outreach_client
    assert client.get("/api/admin/outreach/principals").status_code == 200
    service.list_principals.assert_called_once_with(
        status="", needs_reminder=False, q="", state="", limit=50, offset=0,
    )


@pytest.mark.parametrize("params", [{"limit": 201}, {"offset": -1}])
def test_outreach_invalid_pagination_does_not_call_service(outreach_client, params):
    client, service = outreach_client
    assert client.get("/api/admin/outreach/principals", params=params).status_code == 422
    service.list_principals.assert_not_called()


@pytest.mark.parametrize(
    ("payload", "detail"),
    [
        ({"emails": [], "type": "initial"}, "No emails selected."),
        ({"emails": ["principal@example.test"], "type": "other"},
         "type must be 'initial' or 'reminder'"),
    ],
)
def test_invalid_send_never_queues(outreach_client, payload, detail):
    client, service = outreach_client
    response = client.post("/api/admin/outreach/send", json=payload)
    assert response.status_code == 400
    assert response.json()["detail"] == detail
    service.queue_send.assert_not_called()


@pytest.mark.parametrize("email_type", ["initial", "reminder"])
def test_no_eligible_emails_is_success_with_explanation(outreach_client, email_type):
    client, service = outreach_client
    response = client.post("/api/admin/outreach/send", json={
        "emails": ["principal@example.test"], "type": email_type,
    })
    assert response.status_code == 200
    assert response.json()["success"] is True
    assert response.json()["queued"] == 0
    assert "Nothing was queued" in response.json()["message"]
    service.queue_send.assert_called_once_with(
        ["principal@example.test"], email_type=email_type,
    )


def test_mark_responded_empty_input_is_rejected(outreach_client):
    client, service = outreach_client
    response = client.post("/api/admin/outreach/mark-responded", json={"emails": []})
    assert response.status_code == 400
    assert response.json()["detail"] == "No emails given."
    service.mark_responded.assert_not_called()


def test_payment_read_error_is_successful_empty_report(monkeypatch):
    client = MagicMock()
    client.table.side_effect = RuntimeError("synthetic database failure")
    monkeypatch.setattr(admin_payment_logs, "admin_client", client)
    assert admin_payment_logs.get_payment_logs(admin={}) == {
        "success": True, "payments": [], "summary": {}, "trends": [],
    }
    client.table.assert_called_once_with("subscription_payments")


def test_payment_profile_lookup_failure_keeps_payment_and_metadata(monkeypatch):
    client = MagicMock()
    payments = [{
        "id": "payment-synthetic",
        "parent_id": "parent-synthetic",
        "status": "paid",
        "amount": 123,
        "plan_key": "synthetic-plan",
        "metadata": {"signup_email": "payer@example.test", "signup_role": "parent"},
    }]
    query = client.table.return_value
    query.select.return_value.order.return_value.execute.return_value.data = payments
    query.select.return_value.in_.return_value.execute.side_effect = RuntimeError("synthetic")
    monkeypatch.setattr(admin_payment_logs, "admin_client", client)
    result = admin_payment_logs.get_payment_logs(admin={})
    assert result["success"] is True
    assert result["payments"][0]["id"] == "payment-synthetic"
    assert result["payments"][0]["email"] == "payer@example.test"
    assert result["payments"][0]["username"] == "parent"
    assert result["payments"][0]["grade"] == "—"
    assert result["summary"]["total_revenue"] == 123
    assert result["summary"]["total_transactions"] == 1
    assert len(result["trends"]) == 12
