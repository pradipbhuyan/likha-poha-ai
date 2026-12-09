"""Offline Admin draft tests; no Supabase or PostgreSQL is contacted."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.studio import MemoryStudioStore
from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable
from app.routes.future_skills import get_store
from app.routes.future_skills_admin import router
from app.services import auth_service

ACTOR = "00000000-0000-4000-8000-000000000001"
BASE = "/api/admin/future-skills"


def definition():
    item = deepcopy(MemoryStudioStore().studio_snapshot()["challenges"][0])
    return {**item, "id": "NEW01", "revision": 0, "rubric_version": 1}


def test_fixture_api_and_roles(monkeypatch):
    store = MemoryStudioStore()
    app = FastAPI()
    app.include_router(router)
    state = {"role": "admin", "profile": ACTOR}
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=ACTOR)
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": state["profile"], "role": state["role"], "grade": "Grade 8",
    })
    with TestClient(app) as client:
        item = definition()
        assert client.post(BASE + "/challenges/validate", json={"definition": item}).json() == {"valid": True}
        assert client.post(BASE + "/challenges", json={"definition": {**item, "grade_min": 13}}).status_code == 400
        assert client.post(BASE + "/challenges", json={"definition": item}).json() == item
        assert any(c["id"] == item["id"] for c in client.get(BASE + "/challenges").json()["items"])
        assert client.get(BASE + "/challenges/NEW01").json() == item
        assert client.get(BASE + "/challenges/NOPE").status_code == 404
        changed = {**item, "title": "Updated"}
        missing_revision = {k: v for k, v in changed.items() if k != "revision"}
        assert client.put(BASE + "/challenges/NEW01", json={"definition": missing_revision}).status_code == 400
        assert client.put(BASE + "/challenges/OTHER", json={"definition": changed}).status_code == 400
        saved = client.put(BASE + "/challenges/NEW01", json={"definition": changed}).json()
        assert saved["revision"] == 1
        assert client.put(BASE + "/challenges", json={"definition": item}).status_code == 409
        assert client.get(BASE + "/challenges/NEW01/revision").json()["revision"] == 1
        assert client.get(BASE + "/challenges/NEW01").json()["title"] == "Updated"
        assert store.studio_snapshot()["audit"][-1]["actor_id"] == ACTOR
        for role in ("student", "teacher", "parent"):
            state["role"] = role
            assert client.get(BASE + "/challenges").status_code == 403
            assert client.post(BASE + "/challenges", json={"definition": item}).status_code == 403
            assert client.put(BASE + "/challenges", json={"definition": item}).status_code == 403
            assert client.put(BASE + "/challenges/NEW01", json={"definition": item}).status_code == 403
            assert client.get(BASE + "/challenges/NEW01").status_code == 403
            assert client.get(BASE + "/challenges/NEW01/revision").status_code == 403
            assert client.post(BASE + "/challenges/validate", json={"definition": item}).status_code == 403
        state.update(role="admin", profile="00000000-0000-4000-8000-000000000002")
        assert client.get(BASE + "/challenges").status_code == 403


def test_fixture_competing_saves():
    store = MemoryStudioStore()
    item = definition()
    store.create_challenge(ACTOR, item)

    def save(title):
        try:
            return store.save_challenge(ACTOR, {**item, "title": title})
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(save, ["One", "Two"]))
    assert sum(result is not None for result in results) == 1
    assert store.get_challenge_draft(ACTOR, "NEW01")["revision"] == 1


def test_rpc_contract_and_failure():
    class Client:
        def __init__(self):
            self.calls = []
            self.response = definition()
            self.fail = False

        def rpc(self, name, params):
            self.calls.append((name, params))
            return self

        def execute(self):
            if self.fail:
                raise OSError("unavailable")
            return SimpleNamespace(data=self.response)

    client = Client()
    store = SupabaseAssessmentStore(client, admin_drafts_enabled=True)
    item = definition()
    assert store.create_challenge(ACTOR, item) == item
    assert client.calls[-1] == ("fsc_admin_draft", {
        "p_actor": ACTOR, "p_action": "create", "p_kind": "challenge",
        "p_key": "NEW01", "p_version": 1, "p_revision": 0, "p_content": item,
    })
    client.response = {**item, "revision": 1}
    assert store.save_challenge(ACTOR, item)["revision"] == 1
    assert client.calls[-1][1]["p_revision"] == 0
    client.response = {"items": [item]}
    assert store.list_challenge_drafts(ACTOR)["items"] == [item]
    client.response = item
    assert store.get_challenge_draft(ACTOR, "NEW01") == item
    assert store.challenge_draft_revision(ACTOR, "NEW01")["revision"] == 0
    assert store.validate_challenge_draft(ACTOR, item)["valid"]
    client.response = {**item, "version": 2}
    assert store.clone_version(ACTOR, "NEW01", 1)["version"] == 2
    assert client.calls[-1] == ("fsc_admin_draft", {
        "p_actor": ACTOR, "p_action": "clone", "p_kind": "challenge",
        "p_key": "NEW01", "p_version": 1, "p_revision": None, "p_content": None,
    })
    client.response = {**item, "status": "archived"}
    assert store.retire(ACTOR, "NEW01", 1)["status"] == "archived"
    assert client.calls[-1] == ("fsc_retire_challenge", {
        "p_actor": ACTOR, "p_key": "NEW01", "p_version": 1,
    })
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentStore(client).clone_version(ACTOR, "NEW01", 1)
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentStore(client).retire(ACTOR, "NEW01", 1)
    with pytest.raises(ValueError):
        store.create_challenge(ACTOR, {**item, "title": ""})
    client.fail = True
    with pytest.raises(StorageUnavailable):
        store.get_challenge_draft(ACTOR, "NEW01")
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentStore(client).list_challenge_drafts(ACTOR)


def test_rpc_http_error_mapping(monkeypatch):
    class Conflict(Exception):
        code = "P0001"
        message = "FSC_CONFLICT draft changed"

    class Client:
        def __init__(self):
            self.failure = Conflict()

        def rpc(self, name, params):
            assert name == "fsc_admin_draft"
            assert params["p_actor"] == ACTOR
            return self

        def execute(self):
            raise self.failure

    client = Client()
    store = SupabaseAssessmentStore(client, admin_drafts_enabled=True)
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=ACTOR)
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {"id": ACTOR, "role": "admin"})
    with TestClient(app) as http:
        response = http.put(BASE + "/challenges/NEW01", json={"definition": definition()})
        assert response.status_code == 409
        assert "reopen" in response.json()["detail"]
        client.failure = OSError("secret storage details")
        response = http.get(BASE + "/challenges/NEW01")
        assert response.status_code == 503
        assert "secret" not in response.text
