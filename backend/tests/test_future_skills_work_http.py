"""Offline HTTP boundary checks; mocks do not execute SQL or verify RLS."""
from types import SimpleNamespace
from unittest.mock import MagicMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.routes.future_skills import get_store, router
from app.routes.future_skills_admin import router as admin_router
from app.services import auth_service

USER = "4a4ac71c-4a6f-484c-af5f-157194868a81"
OTHER = "ccf5240f-d712-4363-bb9c-5485946ae5e6"


def test_work_routes_bind_authenticated_identity_and_admin(monkeypatch):
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data={"items": []})
    query = client.table.return_value.select.return_value.eq.return_value.eq.return_value
    query.execute.return_value.data = [{"version": 1, "content": {}}, {"version": 2, "content": {}}]
    query.eq.return_value.execute.return_value.data = [{"version": 2, "content": {}}]
    store = SupabaseAssessmentStore(client, work_enabled=True)
    state = {"role": "student", "profile": USER, "grade": 8}
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": state["profile"], "grade": state["grade"], "role": state["role"],
    })
    app = FastAPI()
    app.include_router(router)
    app.include_router(admin_router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=USER)
    with TestClient(app) as http:
        url = "/api/future-skills/submissions/T01"
        assert http.put(url, json={
            "artifact": "work", "expected_revision": 0, "student_id": OTHER,
        }).status_code == 422
        client.rpc.assert_not_called()
        assert http.get(url).status_code == 200
        assert client.rpc.call_args.args == ("fsc_work_read", {
            "p_student_id": USER, "p_challenge_key": "T01", "p_grade": 8,
            "p_version": None,
        })
        client.reset_mock()
        assert http.get(url + "?version=2").status_code == 200
        assert client.rpc.call_args.args == ("fsc_work_read", {
            "p_student_id": USER, "p_challenge_key": "T01", "p_grade": 8, "p_version": 2,
        })
        assert http.put(url, json={"artifact": "v2", "expected_revision": 0, "version": 2}).status_code == 200
        assert client.rpc.call_args.args == ("fsc_work_save", {
            "p_student_id": USER, "p_challenge_key": "T01", "p_grade": 8,
            "p_artifact": "v2", "p_revision": 0, "p_version": 2,
        })
        assert http.post(url + "/submit", json={
            "expected_revision": 1, "request_id": "v2-request", "version": 2,
        }).status_code == 200
        assert client.rpc.call_args.args == ("fsc_work_submit", {
            "p_student_id": USER, "p_challenge_key": "T01", "p_grade": 8,
            "p_revision": 1, "p_request_id": "v2-request", "p_version": 2,
        })
        client.reset_mock()
        assert http.put(url, json={"artifact": "x", "expected_revision": 0, "version": 0}).status_code == 422
        client.rpc.assert_not_called()
        state["profile"] = OTHER
        assert http.get(url).status_code == 403
        client.rpc.assert_not_called()
        state["profile"] = USER
        state["grade"] = 4
        assert http.get(url).status_code == 422
        client.rpc.assert_not_called()
        state["grade"] = 8
        assert http.get("/api/admin/future-skills/review-queue").status_code == 403
        client.rpc.assert_not_called()
        state["role"] = "admin"
        assert http.get("/api/admin/future-skills/review-queue").status_code == 200
        assert client.rpc.call_args.args == ("fsc_work_review_queue", {"p_reviewer_id": USER})
        client.reset_mock()
        review_url = f"/api/admin/future-skills/submissions/{OTHER}/review"
        review = {"criteria": [{"label": "Clarity", "score": 1, "evidence": "Example"}],
                  "feedback": "Improve"}
        assert http.post(review_url, json={**review, "reviewer_id": OTHER}).status_code == 422
        client.rpc.assert_not_called()
        assert http.post(review_url, json=review).status_code == 200
        assert client.rpc.call_args.args == ("fsc_work_review", {
            "p_reviewer_id": USER, "p_submission_id": OTHER,
            "p_criteria": review["criteria"], "p_feedback": review["feedback"],
        })
        client.reset_mock()
        state["profile"] = OTHER
        assert http.post(f"/api/admin/future-skills/submissions/{OTHER}/review", json={
            "criteria": [], "feedback": "",
        }).status_code == 403
        client.rpc.assert_not_called()


def test_disabled_store_never_calls_work_rpc():
    client = MagicMock()
    store = SupabaseAssessmentStore(client)
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.require_student] = lambda: {
        "auth_user": SimpleNamespace(id=USER), "profile": {"id": USER, "grade": 8},
    }
    with TestClient(app) as http:
        assert http.get("/api/future-skills/submissions/T01").status_code == 503
    client.rpc.assert_not_called()
