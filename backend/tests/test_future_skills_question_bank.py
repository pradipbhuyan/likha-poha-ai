"""Offline fixture tests; no publication or external storage."""
from copy import deepcopy
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.objective import load_definitions
from app.future_skills.studio import MemoryStudioStore
from app.routes.future_skills import get_store, router as student_router
from app.routes.future_skills_admin import router as admin_router
from app.services import auth_service


def test_publication_audit_failure_leaves_active_version_and_bank_unchanged(monkeypatch):
    store = MemoryStudioStore()
    store.simulated_publication = True
    for challenge in store._challenges:
        challenge["status"] = "published"
    replacement = store.clone_version("admin", "T02", 1)
    definition = deepcopy(load_definitions()[("T01", 2)])
    definition["id"] = "T02"
    definition["version"] = replacement["version"]
    for question in definition["questions"]:
        question["challenge_id"] = "T02"
        question["challenge_version"] = replacement["version"]
    bank = store.save_question_bank("admin", definition, 0)
    before = store.studio_snapshot("admin")
    event = store._event

    def fail_retirement(actor, action, challenge):
        if action == "simulate_retire_replaced":
            raise RuntimeError("Injected audit failure")
        return event(actor, action, challenge)

    monkeypatch.setattr(store, "_event", fail_retirement)
    with pytest.raises(RuntimeError, match="Injected audit failure"):
        store.publish("admin", "T02", replacement["version"], replacement["revision"],
                      1, definition["question_bank_version"], bank["revision"])
    assert store.studio_snapshot("admin") == before
    assert not hasattr(store, "_objective_definitions")
    assert store.get_question_bank("admin", "T02", replacement["version"], 1) == bank
    assert next(c for c in store.published_challenges(8) if c["id"] == "T02")["version"] == 1


def test_historical_project_survives_objective_replacement():
    import json

    from app.future_skills.engine.compass import QUESTION_IDS

    store = MemoryStudioStore()
    store.simulated_publication = True
    for challenge in store._challenges:
        challenge["status"] = "published"
    interests = {key: 3 for key in QUESTION_IDS}
    for student in ("alice", "bob"):
        store.save_draft(student, interests, 0)
        store.complete(student, interests, 8, "interest", 1)
    draft = store.save_work("alice", "T02", 8, "Original work", 0, 1)
    original = store.submit_work("alice", "T02", 8, draft["revision"], "project", 1)
    criteria = [{"label": item["label"], "score": 1, "evidence": "Original evidence"}
                for item in original["rubric"]["criteria"]]
    reviewed = store.review_submission("admin", original["id"], criteria, "Original feedback")
    replacement = store.clone_version("admin", "T02", 1)
    definition = deepcopy(load_definitions()[("T01", 2)])
    definition["id"] = "T02"
    definition["version"] = replacement["version"]
    for question in definition["questions"]:
        question["challenge_id"] = "T02"
        question["challenge_version"] = replacement["version"]
    saved = store.save_question_bank("admin", definition, 0)
    store.publish("admin", "T02", replacement["version"], replacement["revision"], 1,
                  definition["question_bank_version"], saved["revision"])
    assert store.workspace("alice", "T02", 8, 1)["attempts"][0] == reviewed
    try:
        store.workspace("bob", "T02", 8, 1)
    except LookupError:
        pass
    else:
        raise AssertionError("A new student started a retired version")
    answers = {question["id"]: question["answer_key"] for question in definition["questions"]}
    current = store.save_work("alice", "T02", 8, json.dumps(answers), 0, replacement["version"])
    attempt = store.submit_work("alice", "T02", 8, current["revision"], "objective", replacement["version"])
    assert attempt["feedback"]["score"] == 4
    assert store.workspace("alice", "T02", 8, 1)["attempts"][0] == reviewed
    assert store.submit_work("alice", "T02", 8, draft["revision"], "project", 1) == original
    assert store.review_records("admin", "all")["total"] == 1
    assert store.passport("alice")["track_progress"]["tech_ai"]["submitted"] == 1


def test_admin_draft_preview_revision_and_student_denial(monkeypatch):
    store = MemoryStudioStore()
    definition = deepcopy(load_definitions()[("T01", 2)])
    definition["version"] = 1
    for question in definition["questions"]:
        question["challenge_version"] = 1
    state = {"role": "admin"}
    identity = "test-user"
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": identity, "grade": 8, "role": state["role"],
    })
    app = FastAPI()
    app.include_router(student_router)
    app.include_router(admin_router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=identity)
    with TestClient(app) as client:
        base = "/api/admin/future-skills/question-banks"
        assert client.post(base + "/validate", json={"definition": definition}).status_code == 200
        preview = client.post(base + "/preview", json={"definition": definition, "grade": 8})
        assert preview.status_code == 200
        assert all(not {"answer_key", "explanation", "scoring_rule"} & q.keys()
                   for q in preview.json()["questions"])
        saved = client.put(base, json={"definition": definition, "expected_revision": 0})
        assert saved.status_code == 200
        assert saved.json()["revision"] == 1
        assert client.get(base + "/T01/1/1").json()["definition"] == definition
        assert client.put(base, json={"definition": definition, "expected_revision": 0}).status_code == 409
        assert len(client.get(base + "/T01/1/1/history").json()["items"]) == 1
        assert client.post("/api/admin/future-skills/challenges/T01/publish", json={"version": 1}).status_code == 409
        assert store.get_challenge_draft(identity, "T01", 1)["status"] == "draft"
        invalid = deepcopy(definition)
        invalid["questions"][0]["answer_key"] = "invalid"
        assert client.put(base, json={"definition": invalid, "expected_revision": 1}).status_code == 400
        invalid = deepcopy(definition)
        invalid["questions"][0]["type"] = []
        assert client.post(base + "/validate", json={"definition": invalid}).status_code == 400
        invalid = deepcopy(definition)
        invalid["questions"][0]["challenge_version"] = True
        assert client.post(base + "/validate", json={"definition": invalid}).status_code == 400
        assert client.get(base + "/T01/1/1").json()["definition"] == definition
        publish = "/api/admin/future-skills/challenges/T01/publish"
        payload = {"version": 1, "revision": 0, "expected_active": None,
                   "bank_version": 1, "bank_revision": 2}
        assert client.post(publish, json=payload).status_code == 409
        payload["bank_revision"] = 1
        published = client.post(publish, json=payload)
        assert published.status_code == 200
        assert published.json()["assessment_method"] == "OBJECTIVE"
        assert client.put(base, json={"definition": definition, "expected_revision": 1}).status_code == 409
        state["role"] = "student"
        assert client.get(base + "/T01/1/1").status_code == 403
        from app.future_skills.engine.compass import QUESTION_IDS
        import json

        interests = {key: 3 for key in QUESTION_IDS}
        store.save_draft(identity, interests, 0)
        store.complete(identity, interests, 8, "interest", 1)
        workspace = client.get("/api/future-skills/submissions/T01?version=1")
        assert workspace.status_code == 200
        assert workspace.json()["question_bank_version"] == 1
        assert all("answer_key" not in q and "explanation" not in q for q in workspace.json()["questions"])
        answers = {q["id"]: q["answer_key"] for q in definition["questions"]}
        draft = client.put("/api/future-skills/submissions/T01", json={
            "artifact": json.dumps(answers), "expected_revision": 0, "version": 1,
        })
        assert draft.status_code == 200
        attempt = client.post("/api/future-skills/submissions/T01/submit", json={
            "expected_revision": draft.json()["revision"], "request_id": "objective", "version": 1,
        })
        assert attempt.status_code == 200
        assert attempt.json()["feedback"]["score"] == 4
        assert attempt.json()["question_bank_version"] == 1
        assert store.review_queue("admin") == []
        assert client.get("/api/future-skills/passport").json()["work"]["T01"]["attempts"][0] == attempt.json()
