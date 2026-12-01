"""Synthetic characterization of existing student access and limit contracts."""

from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.routes import admin_control


@pytest.fixture
def profile_update(monkeypatch):
    client = MagicMock()
    query = client.table.return_value.update.return_value
    query.eq.return_value = query
    query.execute.return_value.data = [{"id": "synthetic-student"}]
    monkeypatch.setattr(admin_control, "admin_client", client)
    return client, query


@pytest.mark.parametrize(
    ("board_input", "expected_board"),
    [(None, "CBSE"), ("", "CBSE"), (" icse ", "ICSE"), ("State", "State Board")],
)
def test_access_update_preserves_existing_full_payload_and_student_scope(
    profile_update, board_input, expected_board
):
    client, query = profile_update
    values = {
        "access_cbse": True,
        "cbse_subjects": [" Science ", "Science", "Maths"],
        "subscription_plan": "premium",
        "account_status": "suspended",
        "grade": "Grade 10",
        "ai_model_preference": "unsupported-synthetic-model",
    }
    if board_input is not None:
        values["board"] = board_input
    result = admin_control.update_child_access(
        "synthetic-student", admin_control.UpdateAccessRequest(**values), admin={}
    )

    client.table.assert_called_once_with("profiles")
    client.table.return_value.update.assert_called_once_with({
        "access_cbse": True,
        "cbse_subjects": ["Science", "Maths"],
        "subscription_plan": "premium",
        "account_status": "suspended",
        "grade": "Grade 10",
        "board": expected_board,
        "ai_model_preference": "default",
    })
    assert query.eq.call_args_list[0].args == ("id", "synthetic-student")
    assert query.eq.call_args_list[1].args == ("role", "student")
    assert result == {"success": True, "profile": {"id": "synthetic-student"}}


@pytest.mark.parametrize(
    ("expiry", "expected"),
    [(None, None), ("2030-06-30T12:00:00Z", "2030-06-30T12:00:00+00:00")],
)
def test_access_update_explicit_expiry(profile_update, expiry, expected):
    client, _ = profile_update
    admin_control.update_child_access(
        "synthetic-student",
        admin_control.UpdateAccessRequest(access_cbse=True, subscription_expires_at=expiry),
        admin={},
    )
    assert client.table.return_value.update.call_args.args[0]["subscription_expires_at"] == expected


@pytest.mark.parametrize("status", ["active", "suspended"])
def test_status_update_writes_only_status_and_scopes_student(profile_update, status):
    client, query = profile_update
    result = admin_control.update_child_status(
        "synthetic-student", admin_control.UpdateStatusRequest(account_status=status), admin={}
    )
    client.table.return_value.update.assert_called_once_with({"account_status": status})
    assert query.eq.call_args_list[0].args == ("id", "synthetic-student")
    assert query.eq.call_args_list[1].args == ("role", "student")
    assert result["success"] is True


def test_status_update_rejects_invalid_status():
    with pytest.raises(ValidationError):
        admin_control.UpdateStatusRequest(account_status="invalid")


def test_access_update_missing_student_is_404(profile_update):
    _, query = profile_update
    query.execute.return_value.data = []
    with pytest.raises(HTTPException) as exc:
        admin_control.update_child_access(
            "missing", admin_control.UpdateAccessRequest(access_cbse=False), admin={}
        )
    assert exc.value.status_code == 404
    assert exc.value.detail == "Student not found."


def test_limits_update_sends_exact_payload_and_student_scope(profile_update):
    client, query = profile_update
    result = admin_control.update_child_limits(
        "synthetic-student",
        admin_control.UpdateLimitsRequest(daily_token_limit=0, monthly_token_limit=1234),
        admin={},
    )
    client.table.assert_called_once_with("profiles")
    client.table.return_value.update.assert_called_once_with({
        "daily_token_limit": 0,
        "monthly_token_limit": 1234,
    })
    assert query.eq.call_args_list[0].args == ("id", "synthetic-student")
    assert query.eq.call_args_list[1].args == ("role", "student")
    assert result == {"success": True, "profile": {"id": "synthetic-student"}}


@pytest.mark.parametrize("field", ["daily_token_limit", "monthly_token_limit"])
def test_negative_token_limits_fail_request_validation(field):
    with pytest.raises(ValidationError):
        admin_control.UpdateLimitsRequest(**{field: -1})
