"""Volatile fixture lifecycle checks; not PostgreSQL verification."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.engine.compass import QUESTION_IDS
from app.future_skills.studio import MemoryStudioStore


def assessment(store, student):
    answers = dict.fromkeys(QUESTION_IDS, 3)
    store.save_draft(student, answers, 0)
    store.complete(student, answers, 8, f"assessment-{student}", 1)


def test_existing_retired_workspace_and_separate_new_version():
    store = MemoryStudioStore()
    store.publish("admin", "T01", 1, 0)
    assessment(store, "student")
    path_before = deepcopy(store.read("student")["path"])
    store.workspace("student", "T01", 8, 1)
    store.save_work("student", "T01", 8, "version one", 0, 1)
    replacement = store.clone_version("admin", "T01", 1)
    assert replacement["version"] == 2
    store.publish("admin", "T01", 2, replacement["revision"])
    assert store.read("student")["path"] == path_before
    assert [(c["id"], c["version"]) for c in store.published_challenges(8) if c["id"] == "T01"] == [("T01", 2)]
    first = store.submit_work("student", "T01", 8, 1, "request-one", 1)
    assert first["challenge"]["version"] == 1
    assert store.submit_work("student", "T01", 8, 1, "request-one", 1) == first
    store.workspace("student", "T01", 8, 2)
    with pytest.raises(RuntimeError, match="specify a version"):
        store.workspace("student", "T01", 8)
    with pytest.raises(RuntimeError, match="specify a version"):
        store.save_work("student", "T01", 8, "ambiguous", 0)
    with pytest.raises(RuntimeError, match="specify a version"):
        store.submit_work("student", "T01", 8, 1, "new-ambiguous-request")
    assert store.submit_work("student", "T01", 8, 1, "request-one") == first
    store.save_work("student", "T01", 8, "version two", 0, 2)
    with pytest.raises(RuntimeError):
        store.submit_work("student", "T01", 8, 1, "request-one", 2)
    second = store.submit_work("student", "T01", 8, 1, "request-two", 2)
    assert second["challenge"]["version"] == 2
    passport = store.passport("student")
    versions = [w["challenge"]["version"] for w in passport["work"].values() if w["challenge"]["id"] == "T01"]
    assert sorted(versions) == [1, 2]
    assert passport["track_progress"]["tech_ai"]["submitted"] == 1
    assessment(store, "another-student")
    with pytest.raises(LookupError):
        store.workspace("another-student", "T01", 8, 1)


def test_lifecycle_routes_enforce_admin_and_expected_active(monkeypatch):
    from app.routes.future_skills import get_store
    from app.routes.future_skills_admin import router
    from app.services import auth_service

    store = MemoryStudioStore()
    state = {"role": "admin", "profile": "admin"}
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id="admin")
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": state["profile"], "role": state["role"],
    })
    with TestClient(app) as client:
        base = "/api/admin/future-skills"
        for role in ("student", "teacher", "parent"):
            state["role"] = role
            assert client.post(f"{base}/challenges/T01/clone", json={"version": 1}).status_code == 403
            assert client.post(f"{base}/challenges/T01/retire", json={"version": 1}).status_code == 403
            assert client.post(f"{base}/rubrics/tech_ai/clone", json={"version": 1}).status_code == 403
        state.update(role="admin", profile="other")
        assert client.post(f"{base}/challenges/T01/clone", json={"version": 1}).status_code == 403
        state["profile"] = "admin"
        assert client.post(f"{base}/challenges/T01/publish",
                           json={"version": 1, "revision": 0, "expected_active": None}).status_code == 200
        replacement = client.post(f"{base}/challenges/T01/clone", json={"version": 1}).json()
        payload = {"version": 2, "revision": replacement["revision"], "expected_active": None}
        assert client.post(f"{base}/challenges/T01/publish", json=payload).status_code == 409
        payload["expected_active"] = 1
        assert client.post(f"{base}/challenges/T01/publish", json=payload).status_code == 200
        assert client.post(f"{base}/challenges/T01/retire", json={"version": 1}).status_code == 409


def test_passport_counts_a_challenge_once_if_replacement_changes_track():
    store = MemoryStudioStore()
    store.publish("admin", "T01", 1, 0, None)
    assessment(store, "student")
    store.workspace("student", "T01", 8, 1)
    store.save_work("student", "T01", 8, "first", 0, 1)
    store.submit_work("student", "T01", 8, 1, "first", 1)
    draft = store.clone_version("admin", "T01", 1)
    draft["track"] = "creativity"
    draft["rubric_id"] = "creativity"
    saved = store.save_challenge("admin", draft)
    store.publish("admin", "T01", 2, saved["revision"], 1)
    store.workspace("student", "T01", 8, 2)
    store.save_work("student", "T01", 8, "second", 0, 2)
    store.submit_work("student", "T01", 8, 1, "second", 2)
    passport = store.passport("student")
    assert len(passport["work"]) == 2
    assert passport["track_progress"]["tech_ai"]["submitted"] == 0
    assert passport["track_progress"]["creativity"]["submitted"] == 1


def test_competing_replacement_publication_conflicts():
    store = MemoryStudioStore()
    store.publish("admin", "T01", 1, 0, None)
    replacement = store.clone_version("admin", "T01", 1)

    def publish(_):
        try:
            return store.publish("admin", "T01", 2, replacement["revision"], 1)
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(publish, range(2)))
    assert sum(result is not None for result in results) == 1
    assert [(c["id"], c["version"]) for c in store.published_challenges(8) if c["id"] == "T01"] == [("T01", 2)]


def test_rubric_replacement_preserves_submitted_snapshot():
    store = MemoryStudioStore()
    store.publish("admin", "T01", 1, 0, None)
    assessment(store, "student")
    store.workspace("student", "T01", 8, 1)
    store.save_work("student", "T01", 8, "original work", 0, 1)
    submission = store.submit_work("student", "T01", 8, 1, "original-request", 1)
    original = deepcopy(submission["rubric"])
    draft = store.clone_rubric_version("admin", "tech_ai", 1)
    changed = deepcopy(draft["criteria"])
    changed[0]["label"] += " revised"
    saved = store.save_rubric_draft("admin", "tech_ai", draft["version"], 0, changed)
    with pytest.raises(RuntimeError, match="Active rubric changed"):
        store.publish_rubric("admin", "tech_ai", draft["version"], saved["revision"], None)
    store.publish_rubric("admin", "tech_ai", draft["version"], saved["revision"], 1)
    assert store.get_rubric_version("admin", "tech_ai", 1)["status"] == "archived"
    assert store.workspace("student", "T01", 8, 1)["attempts"][0]["rubric"] == original
    challenge = store.clone_version("admin", "T01", 1)
    with pytest.raises(ValueError, match="rubric"):
        store.save_challenge("admin", challenge)
    challenge["rubric_version"] = draft["version"]
    assert store.save_challenge("admin", challenge)["revision"] == 1
