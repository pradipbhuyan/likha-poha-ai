"""Offline Admin Studio authorization and versioning tests."""
from types import SimpleNamespace

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.engine.compass import QUESTION_IDS
from app.future_skills.studio import MemoryStudioStore
from app.routes.future_skills import get_store, router as student_router
from app.routes.future_skills_admin import router as admin_router
from app.services import auth_service


def test_admin_mutation_request_boundaries(monkeypatch):
    app = FastAPI()
    app.include_router(admin_router)
    store = MemoryStudioStore()
    state = {"role": "admin"}
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id="profile-a")
    app.dependency_overrides[get_store] = lambda: store
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": "profile-a", "role": state["role"], "grade": "Grade 8",
    })
    base = "/api/admin/future-skills"
    routes = [
        ("POST", "/submissions/example/review"),
        ("POST", "/rubrics/tech_ai/versions"),
        ("PUT", "/rubrics/tech_ai/versions"),
        ("POST", "/rubrics/tech_ai/publish"),
        ("POST", "/challenges"),
        ("PUT", "/challenges"),
        ("POST", "/challenges/T01/clone"),
        ("POST", "/challenges/T01/publish"),
        ("POST", "/challenges/T01/retire"),
    ]
    with TestClient(app) as client:
        before = store.studio_snapshot()
        for method, route in routes:
            assert client.request(method, base + route, content=b" " * 100001).status_code == 413
            assert client.request(method, base + route, content='{"x":1,"x":2}').status_code == 422
            assert client.request(method, base + route, content="{").status_code == 422
        assert client.post(base + "/challenges", content='{"definition":{"id":"A","id":"B"}}').status_code == 422
        state["role"] = "student"
        for method, route in routes:
            assert client.request(method, base + route, content=b"{}").status_code == 403
        assert store.studio_snapshot() == before


def test_rubric_versioning_preserves_published_challenge(monkeypatch):
    app = FastAPI()
    app.include_router(admin_router)
    store = MemoryStudioStore()
    state = {"role": "student"}
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id="profile-a")
    app.dependency_overrides[get_store] = lambda: store
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": "profile-a", "role": state["role"], "grade": "Grade 8",
    })
    with TestClient(app) as client:
        base = "/api/admin/future-skills"
        rubric = next(r for r in store.studio_snapshot()["rubrics"] if r["id"] == "tech_ai")
        criteria = rubric["criteria"]
        url = base + "/rubrics/tech_ai/versions"
        assert client.post(url, json={"criteria": criteria}).status_code == 403
        state["role"] = "admin"
        invalid = [{**criteria[0], "weight": 1}, *criteria[1:]]
        assert client.post(url, json={"criteria": invalid}).status_code == 422
        assert client.post(base + "/challenges/T01/publish", json={"version": 1}).status_code == 200
        original = store._challenge_rubrics[("T01", 1)]
        revised = [{**criteria[0], "label": "Revised understanding"}, *criteria[1:]]
        created = client.post(url, json={"criteria": revised})
        assert created.status_code == 200
        assert created.json()["version"] == 2
        assert created.json()["status"] == "draft"
        assert client.post(url, json={"criteria": revised}).status_code == 409
        assert client.put(url, json={"version": 2, "revision": 0, "criteria": revised}).json()["revision"] == 1
        assert client.put(url, json={"version": 2, "revision": 0, "criteria": revised}).status_code == 409
        assert client.post(base + "/rubrics/tech_ai/publish", json={"version": 2, "revision": 0}).status_code == 409
        assert client.post(base + "/rubrics/tech_ai/publish", json={"version": 2, "revision": 1}).status_code == 409
        assert client.post(base + "/rubrics/tech_ai/publish", json={"version": 2, "revision": 1, "expected_active": 1}).status_code == 200
        assert client.put(url, json={"version": 2, "revision": 1, "criteria": revised}).status_code == 409
        assert store._rubrics["tech_ai"]["version"] == 2
        assert store._challenge_rubrics[("T01", 1)] == original
        assert store._challenge_rubrics[("T01", 1)]["version"] == 1


def test_admin_publication_is_simulated_and_versioned(monkeypatch):
    app = FastAPI()
    app.include_router(student_router)
    app.include_router(admin_router)
    store = MemoryStudioStore()
    state = {"role": "student"}
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id="profile-a")
    app.dependency_overrides[get_store] = lambda: store
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": "profile-a", "role": state["role"], "grade": "Grade 8",
    })
    with TestClient(app) as client:
        base = "/api/admin/future-skills"
        assert client.get(base).status_code == 403
        assert client.post(base + "/challenges/T01/publish", json={"version": 1}).status_code == 403
        state["role"] = "admin"
        snapshot = client.get(base).json()
        assert snapshot["publication"] == "simulated"
        assert len(snapshot["challenges"]) == 24
        assert all(item["status"] == "draft" for item in snapshot["challenges"])
        challenge = next(c for c in snapshot["challenges"] if c["id"] == "T01")
        new_challenge = {**challenge, "id": "TEST01"}
        assert client.post(base + "/challenges", json={"definition": {**new_challenge, "private_flag": True}}).status_code == 422
        assert client.post(base + "/challenges", json={"definition": new_challenge}).status_code == 200
        assert client.post(base + "/challenges", json={"definition": new_challenge}).status_code == 409
        invalid = {**challenge, "grade_min": 13}
        assert client.put(base + "/challenges", json={"definition": invalid}).status_code == 422
        assert client.put(base + "/challenges", json={"definition": {**challenge, "rubric_id": []}}).status_code == 422
        assert next(c for c in store.studio_snapshot()["challenges"] if c["id"] == "T01") == challenge
        assert client.post(base + "/challenges/T01/publish", json={"version": 1}).status_code == 200
        answers = {key: 3 for key in QUESTION_IDS}
        store.save_draft("student-a", answers, 0)
        store.complete("student-a", answers, 8, "assessment-a", 1)
        store.save_work("student-a", "T01", 8, "original work", 0)
        store.save_draft("student-b", answers, 0)
        store.complete("student-b", answers, 8, "assessment-b", 1)
        assert client.put(base + "/challenges", json={"definition": challenge}).status_code == 409
        cloned = client.post(base + "/challenges/T01/clone", json={"version": 1})
        assert cloned.status_code == 200
        assert cloned.json()["version"] == 2
        assert cloned.json()["status"] == "draft"
        assert client.post(base + "/challenges/T01/publish", json={"version": 2}).status_code == 409
        assert client.post(base + "/challenges/T01/retire", json={"version": 1}).status_code == 200
        assert store.workspace("student-a", "T01", 8)["challenge"]["version"] == 1
        store.save_work("student-a", "T01", 8, "updated work", 1)
        saved = store.submit_work("student-a", "T01", 8, 2, "submission-a")
        assert saved["challenge"]["version"] == 1
        assert saved["rubric"]["id"] == "tech_ai"
        queue = client.get(base + "/review-queue").json()["items"]
        assert len(queue) == 1
        criteria = [{"label": c["label"], "score": None, "evidence": ""} for c in saved["rubric"]["criteria"]]
        bad = [{**criteria[0], "score": 5}, *criteria[1:]]
        url = base + "/submissions/" + saved["id"] + "/review"
        assert client.post(url, json={"criteria": bad, "feedback": ""}).status_code == 422
        assert client.post(url, json={"criteria": criteria, "feedback": ""}).status_code == 422
        state["role"] = "student"
        assert client.post(url, json={"criteria": criteria, "feedback": ""}).status_code == 403
        state["role"] = "admin"
        criteria[0] = {**criteria[0], "score": 5, "evidence": "Evidence in work"}
        reviewed = client.post(url, json={"criteria": criteria, "feedback": "Keep improving"})
        assert reviewed.status_code == 200
        assert reviewed.json()["feedback"]["formal"] is True
        assert reviewed.json()["feedback"]["criteria"][1]["status"] == "Not Assessed"
        passport = store.passport("student-a")
        assert passport["work"]["T01"]["attempts"][0]["status"] == "reviewed"
        assert passport["track_progress"]["tech_ai"] == {"started": 1, "submitted": 1, "reviewed": 1}
        assert passport["reviewed_evidence"] == [{
            "challenge_id": "T01", "submission_id": saved["id"], "track": "tech_ai",
            "criterion": criteria[0]["label"], "evidence": "Evidence in work",
        }]
        assert store.passport("student-b")["reviewed_evidence"] == []
        assert client.get(base + "/analytics").json()["tracks"]["tech_ai"] == {"submitted": 1, "reviewed": 1}
        import pytest
        with pytest.raises(LookupError):
            store.save_work("student-b", "T01", 8, "new work", 0)
        assert store.passport("student-b")["work"] == {}
        assert client.post(base + "/challenges/T01/publish", json={"version": 2}).status_code == 200
        new_workspace = store.workspace("student-b", "T01", 8)
        assert new_workspace["challenge"]["version"] == 2
        assert new_workspace["rubric"] == saved["rubric"]
        assert store.passport("student-a")["work"]["T01"]["attempts"][0]["challenge"]["version"] == 1
        revision = store.save_work("student-a", "T01", 8, "revised original work", saved["workspace_revision"])
        assert revision["challenge"]["version"] == 1
        assert revision["rubric"] == saved["rubric"]
        revised = store.submit_work("student-a", "T01", 8, revision["revision"], "revision-a")
        assert revised["attempt"] == 2
        assert revised["challenge"]["version"] == 1
        audit = client.get(base).json()["audit"]
        assert [entry["action"] for entry in audit] == [
            "create_draft", "simulate_publish", "clone", "simulate_retire", "human_review", "simulate_publish",
        ]
        assert all(entry["actor_id"] == "profile-a" for entry in audit)
        del app.dependency_overrides[get_store]
        assert client.get(base).status_code == 503
