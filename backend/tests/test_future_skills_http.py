"""Offline HTTP checks; no hosted Supabase calls."""
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.engine.compass import QUESTION_IDS
from app.future_skills.service import MemoryAssessmentStore
from app.routes.future_skills import get_store, router
from app.services import auth_service


@pytest.fixture
def context(monkeypatch):
    app = FastAPI()
    app.include_router(router)
    state = {"id": "student-a", "role": "student", "profile_id": None, "grade": "Grade 8"}
    store = MemoryAssessmentStore(simulated_publication=True)
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=state["id"])
    monkeypatch.setattr(auth_service, "get_user_profile", lambda user_id: {
        "id": state["profile_id"] or user_id, "role": state["role"], "grade": state["grade"],
    })
    app.dependency_overrides[get_store] = lambda: store
    with TestClient(app) as client:
        yield client, state, app


def test_grades_and_profile_boundaries(context):
    client, state, _ = context
    base = "/api/future-skills"
    answers = {key: 3 for key in QUESTION_IDS}
    for grade in range(5, 13):
        state["id"] = f"student-grade-{grade}"
        state["grade"] = f"Grade {grade}"
        assert client.get(base + "/assessment").status_code == 200
        assert client.put(base + "/assessment/draft", json={
            "answers": answers, "expected_revision": 0,
        }).status_code == 200
        result = client.post(base + "/assessment/complete", json={
            "answers": answers, "expected_revision": 1, "request_id": "complete",
        })
        assert result.status_code == 200
        ids = result.json()["path"]["challenge_ids"]
        catalog = client.get(base + "/challenges").json()["challenges"]
        assert len(ids) == 6
        assert all(any(c["id"] == key and c["grade_min"] <= grade <= c["grade_max"]
                       for c in catalog) for key in ids)

    for grade in (None, 4, 13, "Grade 4", "Grade 13", "8.0", True):
        state["grade"] = grade
        for method, path, payload in [
            ("GET", "/assessment", None),
            ("PUT", "/assessment/draft", {"answers": {}, "expected_revision": 0}),
            ("POST", "/assessment/complete", {"answers": answers, "expected_revision": 0, "request_id": "x"}),
            ("GET", "/path", None),
            ("POST", "/path/activate", {"assessment_id": "x"}),
            ("GET", "/challenges", None),
            ("GET", "/challenges/T01", None),
            ("GET", "/submissions/T01", None),
            ("PUT", "/submissions/T01", {"artifact": "x", "expected_revision": 0}),
            ("POST", "/submissions/T01/submit", {"expected_revision": 0, "request_id": "x"}),
            ("GET", "/passport", None),
        ]:
            assert client.request(method, base + path, json=payload).status_code == 422

    state["grade"] = "Grade 8"
    state["id"] = "student-a"
    assert client.get(base + "/assessment").json()["student_id"] == "student-a"
    state["id"] = "student-b"
    headers = {"X-Future-Skills-Student": "student-a"}
    assert client.get(base + "/submissions/T01", headers=headers).status_code == 403
    assert client.put(base + "/submissions/T01", headers=headers, json={
        "artifact": "text", "expected_revision": 0,
    }).status_code == 403
    assert client.post(base + "/submissions/T01/submit", headers=headers, json={
        "expected_revision": 1, "request_id": "original",
    }).status_code == 403
    state["id"] = "student-a"
    for field in ("grade", "student_id", "role"):
        assert client.put(base + "/assessment/draft", json={
            "answers": {}, "expected_revision": 0, field: "forged",
        }).status_code == 422


def test_roles_and_fail_closed(context):
    client, state, app = context
    for role in ("student", "child"):
        state["role"] = role
        assert client.get("/api/future-skills/assessment").status_code == 200
    for role in ("admin", "parent", "teacher"):
        state["role"] = role
        assert client.get("/api/future-skills/assessment").status_code == 403
    state["role"] = "student"
    state["profile_id"] = "someone-else"
    assert client.get("/api/future-skills/assessment").status_code == 403
    state["profile_id"] = None
    del app.dependency_overrides[get_store]
    assert client.get("/api/future-skills/assessment").status_code == 503


def test_reassessment_path_activation_is_owner_scoped(context):
    client, state, _ = context
    base = "/api/future-skills"
    first = {key: 1 for key in QUESTION_IDS}
    assert client.put(base + "/assessment/draft", json={"answers": first, "expected_revision": 0}).status_code == 200
    initial = client.post(base + "/assessment/complete", json={
        "answers": first, "expected_revision": 1, "request_id": "first",
    }).json()
    retake = {key: 5 if index % 5 == 2 else 1 for index, key in enumerate(QUESTION_IDS)}
    assert client.put(base + "/assessment/draft", json={"answers": retake, "expected_revision": 0}).status_code == 200
    response = client.post(base + "/assessment/complete", json={
        "answers": retake, "expected_revision": 1, "request_id": "retake",
    }).json()
    assessment_id = response["assessment"]["id"]
    assert response["requires_path_confirmation"] is True
    assert response["path"] == initial["path"]
    assert response["suggested_path"] != initial["path"]
    assert client.post(base + "/path/activate", json={"assessment_id": assessment_id, "student_id": "student-b"}).status_code == 422
    state["id"] = "student-b"
    assert client.post(base + "/path/activate", json={"assessment_id": assessment_id}).status_code == 409
    state["id"] = "student-a"
    activated = client.post(base + "/path/activate", json={"assessment_id": assessment_id})
    assert activated.status_code == 200
    assert activated.json()["path"] == response["suggested_path"]
    assert client.post(base + "/path/activate", json={"assessment_id": assessment_id}).json() == activated.json()
    assert client.get(base + "/assessment").json()["pending_path"] is None


def test_assessment_validation_gating_and_isolation(context):
    client, state, _ = context
    base = "/api/future-skills"
    assert client.get(base + "/challenges").status_code == 403
    assert client.get(base + "/passport").status_code == 403
    assert client.get(base + "/submissions/T01").status_code == 403
    assert client.put(base + "/assessment/draft", content=b" " * 100001).status_code == 413
    assert client.get(base + "/assessment").json()["draft"] is None
    assert client.put(base + "/assessment/draft", content='{"answers":{"FS-01":1,"FS-01":2},"expected_revision":0}').status_code == 422
    answers = {key: 3 for key in QUESTION_IDS}
    assert client.put(base + "/assessment/draft", json={"answers": answers, "expected_revision": 0, "student_id": "student-b"}).status_code == 422
    assert client.put(base + "/assessment/draft", json={"answers": answers, "expected_revision": 0}).status_code == 200
    payload = {"answers": answers, "expected_revision": 1, "request_id": "request-1"}
    assert client.post(base + "/assessment/complete", json={**payload, "scores": {"tech_ai": 100}}).status_code == 422
    result = client.post(base + "/assessment/complete", json=payload)
    assert result.status_code == 200
    assert set(result.json()["assessment"]["scores"].values()) == {50}
    assert client.post(base + "/assessment/complete", json=payload).json() == result.json()
    catalog = client.get(base + "/challenges").json()
    assert catalog["simulated_publication"] is True
    assert len(catalog["challenges"]) > 6
    workspace = client.get(base + "/submissions/T01").json()
    assert workspace["challenge"]["version"] == 1
    assert len(workspace["rubric"]["criteria"]) == 4
    assert client.put(base + "/submissions/T01", json={
        "artifact": "private work", "expected_revision": 0, "student_id": "student-b",
    }).status_code == 422
    draft = {"artifact": "private work", "expected_revision": 0}
    saved = client.put(base + "/submissions/T01", json=draft)
    assert saved.status_code == 200
    assert client.put(base + "/submissions/T01", json=draft).json() == saved.json()
    assert client.get(base + "/assessment").json()["progress"] == {"T01": "draft"}
    assert client.put(base + "/submissions/T01", json={
        "artifact": "different work", "expected_revision": 0,
    }).status_code == 409
    submission = {"expected_revision": 1, "request_id": "submit-1"}
    response = client.post(base + "/submissions/T01/submit", json=submission)
    assert response.status_code == 200
    assert client.get(base + "/assessment").json()["progress"] == {"T01": "submitted"}
    assert response.json()["feedback"]["formal"] is False
    assert all(c["status"] == "Not Assessed" for c in response.json()["feedback"]["criteria"])
    assert client.post(base + "/submissions/T01/submit", json=submission).json() == response.json()
    assert client.post(base + "/submissions/T01/submit", json={**submission, "request_id": "other"}).status_code == 409
    assert client.put(base + "/submissions/T01", json={
        "artifact": "improved work", "expected_revision": 0,
    }).status_code == 409
    improved = client.put(base + "/submissions/T01", json={
        "artifact": "improved work", "expected_revision": response.json()["workspace_revision"],
    })
    assert improved.status_code == 200
    assert client.post(base + "/submissions/T01/submit", json={
        "expected_revision": improved.json()["revision"], "request_id": "submit-2",
    }).json()["attempt"] == 2
    assert len(client.get(base + "/passport").json()["work"]["T01"]["attempts"]) == 2
    state["id"] = "student-b"
    other = client.get(base + "/assessment").json()
    assert other["latest_completed"] is None
    assert other["progress"] == {}
    assert client.get(base + "/challenges").status_code == 403
