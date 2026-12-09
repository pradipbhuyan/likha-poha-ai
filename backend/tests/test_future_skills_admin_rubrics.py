"""Offline rubric draft tests; no SQL or hosted service is used."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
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


def test_fixture_rubric_routes_and_references(monkeypatch):
    store = MemoryStudioStore()
    app = FastAPI()
    app.include_router(router)
    state = {"role": "admin", "id": ACTOR}
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=ACTOR)
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {"id": state["id"], "role": state["role"]})
    with TestClient(app) as client:
        listed = client.get(BASE + "/rubrics").json()["items"]
        assert len(listed) == 6
        original = client.get(BASE + "/rubrics/tech_ai/versions/1").json()
        criteria = original["criteria"]
        assert original["status"] == "published"
        assert client.post(BASE + "/rubrics/tech_ai/validate", json={"criteria": criteria}).status_code == 200
        assert client.post(BASE + "/rubrics/tech_ai/validate", json={"criteria": criteria[:3]}).status_code == 400
        duplicate = deepcopy(criteria)
        duplicate[1]["label"] = duplicate[0]["label"].upper()
        assert client.post(BASE + "/rubrics/tech_ai/validate", json={"criteria": duplicate}).status_code == 400
        invalid = deepcopy(criteria)
        invalid[0]["weight"] = -1
        assert client.post(BASE + "/rubrics/tech_ai/validate", json={"criteria": invalid}).status_code == 400
        invalid[0]["weight"] = 0
        assert client.post(BASE + "/rubrics/tech_ai/validate", json={"criteria": invalid}).status_code == 400
        zero_weight = deepcopy(criteria)
        zero_weight[1]["weight"] += zero_weight[0]["weight"]
        zero_weight[0]["weight"] = 0
        assert client.post(BASE + "/rubrics/tech_ai/validate", json={"criteria": zero_weight}).status_code == 200
        created = client.post(BASE + "/rubrics/tech_ai/versions", json={"criteria": criteria})
        assert created.status_code == 200
        draft = created.json()
        assert (draft["version"], draft["revision"]) == (2, 0)
        assert client.get(BASE + "/rubrics/tech_ai/versions/2").json() == draft
        changed = deepcopy(criteria)
        changed[0]["label"] = "New criterion"
        payload = {"version": 2, "revision": 0, "criteria": changed}
        assert client.put(BASE + "/rubrics/tech_ai/versions", json=payload).json()["revision"] == 1
        assert client.put(BASE + "/rubrics/tech_ai/versions", json=payload).status_code == 409
        assert client.put(BASE + "/rubrics/tech_ai/versions", json={**payload, "version": 1}).status_code == 409
        assert client.get(BASE + "/rubrics/tech_ai/versions/1").json() == original
        history = client.get(BASE + "/rubrics/tech_ai/versions/2/history").json()["items"]
        assert [h["content"]["revision"] for h in history] == [0, 1]
        assert all(h["actor_id"] == ACTOR for h in history)
        challenge = next(c for c in store.list_challenge_drafts(ACTOR)["items"] if c["rubric_id"] == "tech_ai")
        assert challenge["rubric_version"] == 1
        bad = {**challenge, "id": "DRAFTREF", "rubric_version": 2}
        assert client.post(BASE + "/challenges", json={"definition": bad}).status_code == 400
        assert store.get_challenge_draft(ACTOR, challenge["id"])["rubric_version"] == 1
        for role in ("student", "teacher", "parent"):
            state["role"] = role
            for method, path, body in [
                ("GET", "/rubrics", None), ("GET", "/rubrics/tech_ai/versions/2", None),
                ("GET", "/rubrics/tech_ai/versions/2/history", None),
                ("GET", "/rubrics/tech_ai/versions/2/revision", None),
                ("POST", "/rubrics/tech_ai/validate", {"criteria": criteria}),
                ("POST", "/rubrics/tech_ai/versions", {"criteria": criteria}),
                ("PUT", "/rubrics/tech_ai/versions", payload),
            ]:
                assert client.request(method, BASE + path, json=body).status_code == 403
        state.update(role="admin", id="00000000-0000-4000-8000-000000000002")
        assert client.get(BASE + "/rubrics").status_code == 403


def test_fixture_concurrent_updates():
    store = MemoryStudioStore()
    criteria = store.get_rubric_version(ACTOR, "tech_ai", 1)["criteria"]
    store.create_rubric_version(ACTOR, "tech_ai", criteria)

    def save(label):
        changed = deepcopy(criteria)
        changed[0]["label"] = label
        try:
            return store.save_rubric_draft(ACTOR, "tech_ai", 2, 0, changed)
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        result = list(pool.map(save, ("One", "Two")))
    assert sum(item is not None for item in result) == 1
    assert len(store.rubric_history(ACTOR, "tech_ai", 2)["items"]) == 2


def test_adapter_rpc_and_fail_closed():
    criteria = MemoryStudioStore().get_rubric_version(ACTOR, "tech_ai", 1)["criteria"]
    draft = {"id": "tech_ai", "version": 2, "revision": 0, "status": "draft", "criteria": criteria}

    class Client:
        def __init__(self):
            self.calls = []
            self.data = draft
            self.failure = False

        def rpc(self, name, params):
            self.calls.append((name, params))
            return self

        def execute(self):
            if self.failure:
                raise OSError("storage error")
            return SimpleNamespace(data=self.data)

    client = Client()
    store = SupabaseAssessmentStore(client, admin_drafts_enabled=True)
    assert store.create_rubric_version(ACTOR, "tech_ai", criteria) == draft
    assert client.calls[-1] == ("fsc_admin_rubric", {
        "p_actor": ACTOR, "p_action": "create", "p_key": "tech_ai",
        "p_version": None, "p_revision": 0, "p_criteria": criteria,
    })
    assert store.clone_rubric_version(ACTOR, "tech_ai", 1) == draft
    assert client.calls[-1] == ("fsc_admin_rubric", {
        "p_actor": ACTOR, "p_action": "clone", "p_key": "tech_ai",
        "p_version": 1, "p_revision": None, "p_criteria": None,
    })
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentStore(client).clone_rubric_version(ACTOR, "tech_ai", 1)
    client.data = {**draft, "revision": 1}
    assert store.save_rubric_draft(ACTOR, "tech_ai", 2, 0, criteria)["revision"] == 1
    assert client.calls[-1][1]["p_revision"] == 0
    reference = {**draft, "version": 1, "status": "reference"}
    client.data = {"items": [reference, draft]}
    assert store.list_rubric_versions(ACTOR)["items"] == [reference, draft]
    client.data = reference
    assert store.get_rubric_version(ACTOR, "tech_ai", 1) == reference
    assert store.rubric_revision(ACTOR, "tech_ai", 1)["status"] == "reference"
    client.data = {"items": [{"content": draft, "actor_id": ACTOR, "created_at": "now"}]}
    assert store.rubric_history(ACTOR, "tech_ai", 2)["items"][0]["content"] == draft
    with pytest.raises(ValueError):
        store.validate_rubric_draft(ACTOR, "unknown", criteria)
    client.failure = True
    with pytest.raises(StorageUnavailable):
        store.get_rubric_version(ACTOR, "tech_ai", 2)
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentStore(client).list_rubric_versions(ACTOR)


def test_persistent_rubric_http_errors(monkeypatch):
    class Conflict(Exception):
        code = "P0001"
        message = "FSC_CONFLICT draft changed"

    class Client:
        failure = Conflict()

        def rpc(self, name, params):
            assert name == "fsc_admin_rubric"
            assert params["p_actor"] == ACTOR
            return self

        def execute(self):
            raise self.failure

    client = Client()
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: SupabaseAssessmentStore(client, admin_drafts_enabled=True)
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=ACTOR)
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {"id": ACTOR, "role": "admin"})
    criteria = MemoryStudioStore().get_rubric_version(ACTOR, "tech_ai", 1)["criteria"]
    with TestClient(app) as http:
        response = http.put(BASE + "/rubrics/tech_ai/versions",
                            json={"version": 2, "revision": 0, "criteria": criteria})
        assert response.status_code == 409
        client.failure = OSError("secret storage details")
        response = http.get(BASE + "/rubrics")
        assert response.status_code == 503
        assert "secret" not in response.text


def test_review_sql_rpc_signature_and_isolation():
    sql = (Path(__file__).resolve().parents[2] / "docs/sql/20261203_future_skills_admin_rubrics_REVIEW_ONLY.sql").read_text()
    assert "p_actor uuid, p_action text, p_key text, p_version integer," in sql
    assert "p_revision integer, p_criteria jsonb" in sql
    assert "create function public.fsc_admin_rubric(" in sql
    assert "for update" in sql
    assert "future_skills_rubric_draft_history" in sql
    assert "to service_role" in sql
    assert sql.rstrip().endswith("rollback;")
