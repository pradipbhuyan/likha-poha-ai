"""Offline HTTP boundary tests for the synthetic objective fixture."""
import json
from types import SimpleNamespace
from unittest.mock import MagicMock

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.engine.compass import QUESTION_IDS
from app.future_skills.objective import load_definitions
from app.future_skills.service import MemoryAssessmentStore
from app.routes.future_skills import get_store, router
from app.services.auth_service import require_student


def test_objective_http_identity_scoring_and_retry(monkeypatch):
    from app.services import openai_service

    def unexpected_ai_call(*args, **kwargs):
        raise AssertionError("Objective grading invoked an AI provider")

    for name in ("ask_llm", "ask_openai_direct", "ask_gemini_direct"):
        monkeypatch.setattr(openai_service, name, unexpected_ai_call)

    store = MemoryAssessmentStore(simulated_publication=True)
    store.enable_objective_fixture()
    for student in ("alice", "bob"):
        interests = {key: 3 for key in QUESTION_IDS}
        store.save_draft(student, interests, 0)
        store.complete(student, interests, 8, f"interest-{student}", 1)

    identity = {"id": "alice", "grade": 8}

    def authenticate():
        return {
            "auth_user": SimpleNamespace(id=identity["id"]),
            "profile": {"id": identity["id"], "grade": identity["grade"]},
        }

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[require_student] = authenticate
    definition = load_definitions()[("T01", 2)]
    answers = {q["id"]: q["answer_key"] for q in definition["questions"]}
    url = "/api/future-skills/submissions/T01"
    with TestClient(app) as client:
        workspace = client.get(url, params={"version": 2})
        assert workspace.status_code == 200
        for question in workspace.json()["questions"]:
            assert not {"answer_key", "scoring_rule", "explanation"} & question.keys()
        assert client.get(url, params={"version": 2}, headers={"X-Future-Skills-Student": "bob"}).status_code == 403
        assert client.get(url, params={"version": 1}).status_code == 404
        assert client.put(url, json={"artifact": json.dumps(answers), "expected_revision": 0, "version": 2, "score": 999}).status_code == 422
        saved = client.put(url, json={"artifact": json.dumps(answers), "expected_revision": 0, "version": 2})
        assert saved.status_code == 200
        assert client.put(url, json={"artifact": "{}", "expected_revision": 0, "version": 2}).status_code == 409
        request = {"expected_revision": saved.json()["revision"], "request_id": "attempt-1", "version": 2}
        assert client.post(url + "/submit", json={**request, "score": 999}).status_code == 422
        first = client.post(url + "/submit", json=request)
        assert first.status_code == 200
        assert first.json()["feedback"]["score"] == 4
        assert client.post(url + "/submit", json=request).json() == first.json()
        assert client.post(url + "/submit", json={**request, "version": 1}).status_code == 409

        identity["id"] = "bob"
        other = client.get("/api/future-skills/passport")
        assert other.status_code == 200
        assert other.json()["work"] == {}
        assert client.post(url + "/submit", json=request).status_code == 409
        identity["grade"] = 4
        assert client.get(url, params={"version": 2}).status_code == 422


def test_persistent_objective_route_binds_authenticated_student_and_rejects_score():
    store = MagicMock()
    store.objective_submit.return_value = {"status": "completed"}
    student = "4a4ac71c-4a6f-484c-af5f-157194868a81"
    auth = {"auth_user": SimpleNamespace(id=student), "profile": {"id": student, "grade": 8}}
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[require_student] = lambda: auth
    url = "/api/future-skills/objective/T01/submit"
    payload = {"expected_revision": 1, "request_id": "request", "version": 2}
    with TestClient(app) as client:
        assert client.post(url, json={**payload, "score": 100}).status_code == 422
        assert client.post(url, json=payload, headers={"X-Future-Skills-Student": "other"}).status_code == 403
        store.objective_submit.assert_not_called()
        assert client.post(url, json=payload).status_code == 200
        store.objective_submit.assert_called_once_with(student, "T01", 8, 1, "request", 2)
        auth["profile"]["id"] = "other"
        assert client.post(url, json=payload).status_code == 403
        assert store.objective_submit.call_count == 1
