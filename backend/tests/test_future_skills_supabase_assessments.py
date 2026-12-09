"""Offline assessment-store tests; no database integration is implied."""
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.future_skills.engine.compass import QUESTION_IDS
from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable

STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"
TEST_REF = "abcdefghijklmnopqrst"
TEST_URL = f"https://{TEST_REF}.supabase.co"


def configure_mock_target(monkeypatch, client):
    from app.services import auth_service

    monkeypatch.setenv("SUPABASE_URL", TEST_URL)
    monkeypatch.setenv("FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF", TEST_REF)
    monkeypatch.setenv("FUTURE_SKILLS_TEST_WRITE_OPT_IN", "true")
    monkeypatch.setattr(auth_service, "SUPABASE_URL", TEST_URL)
    client.supabase_url = TEST_URL + "/"
    client.rest_url = TEST_URL + "/rest/v1"
    client.postgrest.base_url = TEST_URL + "/rest/v1"
    client.postgrest.session.base_url = TEST_URL + "/rest/v1/"
    client.table.return_value.select.return_value.eq.return_value.eq.return_value.lte.return_value.gte.return_value.execute.return_value = SimpleNamespace(data=[])
    monkeypatch.setattr(auth_service, "admin_client", client)


def test_completion_scores_server_side_and_calls_one_rpc():
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data={"assessment": {}})
    client.table.return_value.select.return_value.eq.return_value.eq.return_value.lte.return_value.gte.return_value.execute.return_value = SimpleNamespace(data=[])
    answers = {q: 3 for q in QUESTION_IDS}
    store = SupabaseAssessmentStore(client)
    assert store.complete(STUDENT, answers, 8, "request", 1) == {"assessment": {}}
    name, payload = client.rpc.call_args.args
    assert name == "fsc_assessment_complete"
    assert payload["p_student_id"] == STUDENT
    assert payload["p_result"]["scores"] == {
        "tech_ai": 50, "creativity": 50, "communication": 50,
        "enterprise": 50, "analysis": 50,
    }
    assert payload["p_answers"] == answers
    assert payload["p_path"]["challenge_ids"] == []
    client.rpc.assert_called_once()


def test_invalid_completion_never_reaches_database():
    client = MagicMock()
    store = SupabaseAssessmentStore(client)
    answers = {q: 3 for q in QUESTION_IDS}
    for grade in (4, 13, True):
        with pytest.raises(ValueError):
            store.complete(STUDENT, answers, grade, "r", 1)
    with pytest.raises(ValueError):
        store.complete(STUDENT, {}, 8, "r", 1)
    with pytest.raises(ValueError):
        store.complete("not-a-uuid", answers, 8, "r", 1)
    client.rpc.assert_not_called()


@pytest.mark.parametrize("failure", [TimeoutError(), Exception("missing table")])
def test_rpc_failure_is_fail_closed(failure):
    client = MagicMock()
    client.rpc.return_value.execute.side_effect = failure
    with pytest.raises(StorageUnavailable) as error:
        SupabaseAssessmentStore(client).read(STUDENT)
    assert error.value.status_code == 503


def test_rpc_conflict_and_denial_are_mapped():
    client = MagicMock()
    error = Exception()
    error.code = "P0001"
    error.message = "FSC_CONFLICT draft changed"
    client.rpc.return_value.execute.side_effect = error
    with pytest.raises(RuntimeError):
        SupabaseAssessmentStore(client).read(STUDENT)
    error.code = "42501"
    with pytest.raises(PermissionError):
        SupabaseAssessmentStore(client).read(STUDENT)


def test_unimplemented_features_fail_closed():
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentStore(MagicMock()).workspace(STUDENT, "T01", 8)


def test_configuration_is_disabled_by_default_and_in_production(monkeypatch):
    from fastapi import HTTPException

    from app.routes.future_skills import get_store

    monkeypatch.delenv("FUTURE_SKILLS_STORAGE", raising=False)
    with pytest.raises(HTTPException) as error:
        get_store()
    assert error.value.status_code == 503
    monkeypatch.setenv("FUTURE_SKILLS_STORAGE", "supabase_assessment")
    monkeypatch.setenv("ENVIRONMENT", "production")
    with pytest.raises(HTTPException):
        get_store()
    monkeypatch.setenv("ENVIRONMENT", "development")
    monkeypatch.delenv("RENDER", raising=False)
    configure_mock_target(monkeypatch, MagicMock())
    assert isinstance(get_store(), SupabaseAssessmentStore)


def test_work_opt_in_cannot_bypass_target_or_production_guards(monkeypatch):
    from fastapi import HTTPException

    from app.routes.future_skills import get_store

    client = MagicMock()
    configure_mock_target(monkeypatch, client)
    monkeypatch.setenv("FUTURE_SKILLS_STORAGE", "supabase_assessment")
    monkeypatch.setenv("ENVIRONMENT", "development")
    monkeypatch.delenv("RENDER", raising=False)
    monkeypatch.delenv("FUTURE_SKILLS_TEST_WORK_ENABLED", raising=False)
    assert get_store().work_enabled is False
    monkeypatch.setenv("FUTURE_SKILLS_TEST_WORK_ENABLED", "true")
    assert get_store().work_enabled is True
    monkeypatch.setenv("FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF", "bbbbbbbbbbbbbbbbbbbb")
    with pytest.raises(HTTPException) as denied:
        get_store()
    assert denied.value.status_code == 503
    client.rpc.assert_not_called()
    monkeypatch.setenv("FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF", TEST_REF)
    monkeypatch.setenv("ENVIRONMENT", "production")
    with pytest.raises(HTTPException):
        get_store()
    client.rpc.assert_not_called()


def test_wired_http_uses_trusted_profile_and_rejects_forgery(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.routes.future_skills import router
    from app.services import auth_service

    monkeypatch.setenv("FUTURE_SKILLS_STORAGE", "supabase_assessment")
    monkeypatch.setenv("ENVIRONMENT", "development")
    monkeypatch.delenv("RENDER", raising=False)
    database = MagicMock()
    database.rpc.return_value.execute.return_value = SimpleNamespace(
        data={"assessment": {"scores": {"tech_ai": 50}}, "path": {}}
    )
    configure_mock_target(monkeypatch, database)
    state = {"profile_id": STUDENT, "grade": "Grade 8", "role": "student"}
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": state["profile_id"], "grade": state["grade"], "role": state["role"],
    })
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=STUDENT)
    answers = {q: 3 for q in QUESTION_IDS}
    with TestClient(app) as client:
        payload = {"answers": answers, "expected_revision": 1, "request_id": "r"}
        assert client.post("/api/future-skills/assessment/complete", json={
            **payload, "student_id": "other", "grade": 12,
        }).status_code == 422
        database.rpc.assert_not_called()
        state["profile_id"] = "56ff7c32-2bdd-4f54-a243-2e30eb7651c5"
        assert client.post("/api/future-skills/assessment/complete", json=payload).status_code == 403
        state["profile_id"] = STUDENT
        state["grade"] = "Grade 4"
        assert client.post("/api/future-skills/assessment/complete", json=payload).status_code == 422
        database.rpc.assert_not_called()
        state["grade"] = "Grade 8"
        assert client.post("/api/future-skills/assessment/complete", json=payload).status_code == 200
        assert database.rpc.call_args.args[1]["p_student_id"] == STUDENT
        assert database.rpc.call_args.args[1]["p_grade"] == 8
        denial = Exception()
        denial.code = "42501"
        denial.message = "sensitive provider detail"
        database.rpc.return_value.execute.side_effect = denial
        denied = client.get("/api/future-skills/assessment")
        assert denied.status_code == 403
        assert "sensitive provider detail" not in denied.text
        database.rpc.return_value.execute.side_effect = TimeoutError("sensitive timeout")
        unavailable = client.get("/api/future-skills/assessment")
        assert unavailable.status_code == 503
        assert "sensitive timeout" not in unavailable.text
        database.reset_mock()
        state["role"] = "admin"
        assert client.get("/api/future-skills/assessment").status_code == 403
        database.rpc.assert_not_called()

    app.dependency_overrides.clear()
    database.reset_mock()
    with TestClient(app) as client:
        assert client.get("/api/future-skills/assessment").status_code == 401
        database.rpc.assert_not_called()
