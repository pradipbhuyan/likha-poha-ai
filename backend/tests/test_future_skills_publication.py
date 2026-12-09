"""Offline publication checks; fixture and mock RPC only."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.engine.compass import CATEGORY_KEYS
from app.future_skills.service import recommend_published
from app.future_skills.studio import MemoryStudioStore
from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable
from app.routes.future_skills import get_store
from app.routes.future_skills_admin import router
from app.services import auth_service

ACTOR = "00000000-0000-4000-8000-000000000001"
BASE = "/api/admin/future-skills"


def test_publication_fixture_workflow(monkeypatch):
    store = MemoryStudioStore()
    app = FastAPI()
    app.include_router(router)
    state = {"role": "admin"}
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=ACTOR)
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {"id": ACTOR, "role": state["role"]})
    with TestClient(app) as client:
        rubric = store.get_rubric_version(ACTOR, "tech_ai", 1)
        draft = client.post(BASE + "/rubrics/tech_ai/versions", json={"criteria": rubric["criteria"]}).json()
        assert draft["status"] == "draft"
        assert client.post(BASE + "/rubrics/tech_ai/publish", json={
            "version": draft["version"], "revision": 0, "actor_id": ACTOR,
        }).status_code == 422
        for role in ("student", "teacher", "parent"):
            state["role"] = role
            assert client.post(BASE + "/rubrics/tech_ai/publish", json={"version": draft["version"], "revision": 0}).status_code == 403
            assert client.post(BASE + "/challenges/T01/publish", json={"version": 1, "revision": 0}).status_code == 403
        state["role"] = "admin"
        assert client.post(BASE + "/rubrics/tech_ai/publish", json={"version": draft["version"], "revision": 9}).status_code == 409
        assert client.post(BASE + "/rubrics/tech_ai/publish", json={"version": draft["version"], "revision": 0}).status_code == 409
        published = client.post(BASE + "/rubrics/tech_ai/publish", json={
            "version": draft["version"], "revision": 0, "expected_active": 1,
        })
        assert published.status_code == 200
        assert published.json()["status"] == "published"
        assert client.post(BASE + "/rubrics/tech_ai/publish", json={"version": draft["version"], "revision": 0}).status_code == 409

        challenge = next(c for c in store.list_challenge_drafts(ACTOR)["items"] if c["track"] == "tech_ai")
        challenge = {**challenge, "id": "PUBTEST", "rubric_version": draft["version"], "grade_min": 8, "grade_max": 8}
        assert client.post(BASE + "/challenges", json={"definition": challenge}).status_code == 200
        assert not any(c["id"] == "PUBTEST" for c in store.published_challenges(8))
        url = BASE + "/challenges/PUBTEST/publish"
        assert client.post(url, json={"version": 1, "revision": 2}).status_code == 409
        state["role"] = "student"
        assert client.post(url, json={"version": 1, "revision": 0}).status_code == 403
        state["role"] = "admin"
        response = client.post(url, json={"version": 1, "revision": 0})
        assert response.status_code == 200
        assert response.json()["rubric_version"] == draft["version"]
        assert client.post(url, json={"version": 1, "revision": 0}).status_code == 409
        assert any(c["id"] == "PUBTEST" for c in store.published_challenges(8))
        assert not any(c["id"] == "PUBTEST" for c in store.published_challenges(7))
        assert store._challenge_rubrics[("PUBTEST", 1)]["version"] == draft["version"]
        assert client.put(BASE + "/challenges/PUBTEST", json={"definition": challenge}).status_code == 409


def test_invalid_publication_content_is_rejected():
    store = MemoryStudioStore()
    criteria = store.get_rubric_version(ACTOR, "tech_ai", 1)["criteria"]
    criteria[1]["weight"] += criteria[0]["weight"]
    criteria[0]["weight"] = 0
    draft = store.create_rubric_version(ACTOR, "tech_ai", criteria)
    with pytest.raises(ValueError, match="positive"):
        store.publish_rubric(ACTOR, "tech_ai", draft["version"], draft["revision"])
    assert store.get_rubric_version(ACTOR, "tech_ai", draft["version"])["status"] == "draft"

    challenge = store._challenges[0]
    challenge["grade_min"] = 13
    with pytest.raises(ValueError, match="grade"):
        store.publish(ACTOR, challenge["id"], challenge["version"], 0)
    assert challenge["status"] == "draft"


def test_competing_challenge_publications():
    store = MemoryStudioStore()
    item = store.list_challenge_drafts(ACTOR)["items"][0]
    with ThreadPoolExecutor(max_workers=2) as executor:
        def publish(_):
            try:
                return store.publish(ACTOR, item["id"], item["version"], item["revision"])
            except RuntimeError:
                return None

        results = list(executor.map(publish, range(2)))
    assert sum(item is not None for item in results) == 1


def test_competing_rubric_publications():
    store = MemoryStudioStore()
    criteria = store.get_rubric_version(ACTOR, "tech_ai", 1)["criteria"]
    draft = store.create_rubric_version(ACTOR, "tech_ai", criteria)

    def publish(_):
        try:
            return store.publish_rubric(ACTOR, "tech_ai", draft["version"], 0)
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(publish, range(2)))
    assert sum(item is not None for item in results) == 1


def test_publication_adapter_rpc_contract():
    store = MemoryStudioStore()
    rubric = store.create_rubric_version(ACTOR, "tech_ai", store.get_rubric_version(ACTOR, "tech_ai", 1)["criteria"])
    challenge = deepcopy(store.list_challenge_drafts(ACTOR)["items"][0])

    class Client:
        def rpc(self, name, params):
            self.name, self.params = name, params
            return self

        def execute(self):
            if self.name == "fsc_admin_rubric":
                return SimpleNamespace(data=rubric)
            if self.name == "fsc_publish_rubric":
                return SimpleNamespace(data={**rubric, "status": "published"})
            raise AssertionError(self.name)

    client = Client()
    adapter = SupabaseAssessmentStore(client, admin_drafts_enabled=True)
    assert adapter.publish_rubric(ACTOR, "tech_ai", rubric["version"], 0)["status"] == "published"
    assert client.name == "fsc_publish_rubric"
    assert client.params["p_criteria"] == rubric["criteria"]
    with pytest.raises(RuntimeError):
        adapter.publish_rubric(ACTOR, "tech_ai", rubric["version"], 1)
    assert challenge["status"] == "draft"


def test_challenge_publication_rpc_contract_and_missing_rubric():
    fixture = MemoryStudioStore()
    draft = deepcopy(fixture.list_challenge_drafts(ACTOR)["items"][0])
    rubric = fixture.get_rubric_version(ACTOR, draft["rubric_id"], draft["rubric_version"])

    class Client:
        def __init__(self):
            self.calls = []
            self.rubric = rubric
            self.bad_result = False

        def rpc(self, name, params):
            self.calls.append((name, params))
            self.name = name
            return self

        def execute(self):
            if self.name == "fsc_admin_draft":
                return SimpleNamespace(data=draft)
            if self.name == "fsc_admin_rubric":
                return SimpleNamespace(data=self.rubric)
            if self.name == "fsc_publish_challenge":
                return SimpleNamespace(data={**draft, "status": "published",
                                             "title": "wrong" if self.bad_result else draft["title"]})
            raise AssertionError(self.name)

    client = Client()
    adapter = SupabaseAssessmentStore(client, admin_drafts_enabled=True)
    assert adapter.publish(ACTOR, draft["id"], draft["version"], draft["revision"])["status"] == "published"
    assert client.calls[-1] == ("fsc_publish_challenge", {
        "p_actor": ACTOR, "p_key": draft["id"], "p_version": draft["version"],
        "p_revision": draft["revision"], "p_content": draft, "p_expected_active": None,
    })
    client.rubric = {**rubric, "status": "reference"}
    with pytest.raises(ValueError, match="published rubric"):
        adapter.publish(ACTOR, draft["id"], draft["version"], draft["revision"])
    assert client.calls[-1][0] == "fsc_admin_rubric"
    client.rubric = rubric
    client.bad_result = True
    with pytest.raises(StorageUnavailable):
        adapter.publish(ACTOR, draft["id"], draft["version"], draft["revision"])


def test_duplicate_and_missing_persistent_challenge():
    fixture = MemoryStudioStore()
    draft = fixture.list_challenge_drafts(ACTOR)["items"][0]

    class NotFound(Exception):
        code = "P0002"
        message = "FSC_NOT_FOUND"

    class Client:
        def __init__(self):
            self.items = [{**draft, "status": "published"}]

        def rpc(self, name, params):
            self.action = params["p_action"]
            return self

        def execute(self):
            if self.action == "get":
                raise NotFound()
            return SimpleNamespace(data={"items": self.items})

    client = Client()
    adapter = SupabaseAssessmentStore(client, admin_drafts_enabled=True)
    with pytest.raises(RuntimeError, match="already published"):
        adapter.publish(ACTOR, draft["id"], draft["version"], 0)
    client.items = []
    with pytest.raises(LookupError):
        adapter.publish(ACTOR, draft["id"], draft["version"], 0)


def test_catalog_insufficiency_excludes_drafts():
    store = MemoryStudioStore()
    item = deepcopy(store.list_challenge_drafts(ACTOR)["items"][0])
    published = {**item, "status": "published"}
    path = recommend_published({key: 50 for key in CATEGORY_KEYS}, 8, [item, published])
    assert path["catalog_status"] == "insufficient_published_content"
    assert path["challenge_ids"] == [published["id"]]


def test_publication_audit_failure_offline_model():
    fixture = MemoryStudioStore()
    criteria = fixture.get_rubric_version(ACTOR, "tech_ai", 1)["criteria"]
    draft = fixture.create_rubric_version(ACTOR, "tech_ai", criteria)

    class Model:
        def __init__(self):
            self.name = None
            self.published = []
            self.audit = []
            self.fail = True

        def rpc(self, name, params):
            self.name, self.params = name, params
            return self

        def execute(self):
            if self.name == "fsc_admin_rubric":
                return SimpleNamespace(data=deepcopy(self.published[0] if self.published else draft))
            # Stage both writes separately; never expose staged state on failure.
            staged_published = deepcopy(self.published)
            staged_audit = deepcopy(self.audit)
            result = {**deepcopy(draft), "status": "published"}
            staged_published.append(result)
            if self.fail:
                raise OSError("simulated audit failure after staging publication")
            staged_audit.append({"actor": self.params["p_actor"], "version": result["version"]})
            self.published, self.audit = staged_published, staged_audit
            return SimpleNamespace(data=result)

    model = Model()
    adapter = SupabaseAssessmentStore(model, admin_drafts_enabled=True)
    with pytest.raises(StorageUnavailable):
        adapter.publish_rubric(ACTOR, "tech_ai", draft["version"], draft["revision"])
    assert model.published == [] and model.audit == []
    model.fail = False
    assert adapter.publish_rubric(ACTOR, "tech_ai", draft["version"], draft["revision"])["status"] == "published"
    assert len(model.published) == len(model.audit) == 1
    with pytest.raises(RuntimeError):
        adapter.publish_rubric(ACTOR, "tech_ai", draft["version"], draft["revision"])
    assert len(model.published) == len(model.audit) == 1


def test_challenge_audit_failure_offline_model():
    fixture = MemoryStudioStore()
    draft = fixture.list_challenge_drafts(ACTOR)["items"][0]
    rubric = fixture.get_rubric_version(ACTOR, draft["rubric_id"], draft["rubric_version"])

    class Model:
        def __init__(self):
            self.committed = []
            self.audit = []
            self.fail = True

        def rpc(self, name, params):
            self.name, self.params = name, params
            return self

        def execute(self):
            if self.name == "fsc_admin_draft":
                return SimpleNamespace(data=deepcopy(draft))
            if self.name == "fsc_admin_rubric":
                return SimpleNamespace(data=deepcopy(rubric))
            staged = {**deepcopy(draft), "status": "published"}
            if self.fail:
                raise OSError("simulated audit failure after staging")
            self.committed.append(staged)
            self.audit.append({"actor": self.params["p_actor"]})
            return SimpleNamespace(data=staged)

    model = Model()
    adapter = SupabaseAssessmentStore(model, admin_drafts_enabled=True)
    with pytest.raises(StorageUnavailable):
        adapter.publish(ACTOR, draft["id"], draft["version"], draft["revision"])
    assert not model.committed and not model.audit
    model.fail = False
    assert adapter.publish(ACTOR, draft["id"], draft["version"], draft["revision"])["status"] == "published"
    assert len(model.committed) == len(model.audit) == 1


@pytest.mark.parametrize("kind", ["rubric", "challenge"])
@pytest.mark.parametrize("conflict", [True, False])
def test_persistent_publication_http_failures(monkeypatch, kind, conflict):
    fixture = MemoryStudioStore()
    challenge = fixture.list_challenge_drafts(ACTOR)["items"][0]
    published_rubric = fixture.get_rubric_version(ACTOR, challenge["rubric_id"], challenge["rubric_version"])
    rubric_draft = fixture.create_rubric_version(ACTOR, "tech_ai", published_rubric["criteria"])

    class Conflict(Exception):
        code = "P0001"
        message = "FSC_CONFLICT publication changed"

    class Client:
        def rpc(self, name, params):
            assert params["p_actor"] == ACTOR
            self.name = name
            return self

        def execute(self):
            if self.name == "fsc_admin_draft":
                return SimpleNamespace(data=deepcopy(challenge))
            if self.name == "fsc_admin_rubric":
                return SimpleNamespace(data=deepcopy(rubric_draft if kind == "rubric" else published_rubric))
            if conflict:
                raise Conflict()
            raise OSError("sensitive storage detail")

    app = FastAPI()
    app.include_router(router)
    client = Client()
    app.dependency_overrides[get_store] = lambda: SupabaseAssessmentStore(client, admin_drafts_enabled=True)
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=ACTOR)
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {"id": ACTOR, "role": "admin"})
    with TestClient(app) as http:
        if kind == "rubric":
            url = BASE + "/rubrics/tech_ai/publish"
            body = {"version": rubric_draft["version"], "revision": rubric_draft["revision"]}
        else:
            url = BASE + f"/challenges/{challenge['id']}/publish"
            body = {"version": challenge["version"], "revision": challenge["revision"]}
        response = http.post(url, json=body)
        assert response.status_code == (409 if conflict else 503)
        assert "sensitive" not in response.text


def test_review_sql_is_static_contract():
    sql = (Path(__file__).resolve().parents[2] / "docs/sql/20261203_future_skills_publication_REVIEW_ONLY.sql").read_text()
    for name in ("fsc_publish_rubric", "fsc_publish_challenge", "future_skills_publication_audit"):
        assert name in sql
    assert "p_actor uuid, p_key text, p_version integer, p_revision integer, p_criteria jsonb" in sql
    assert "p_actor uuid, p_key text, p_version integer, p_revision integer, p_content jsonb" in sql
    assert sql.count("for update") >= 2
    assert "d.criteria is distinct from p_criteria" in sql
    assert "d.content is distinct from p_content" in sql
    assert "active_version is distinct from p_expected_active" in sql
    assert "lock table public.future_skills_challenge_versions in row exclusive mode" in sql
    assert "future_skills_challenge_editorial" in sql
    assert "future_skills_rubric_editorial" in sql
    assert "future_skills_lifecycle_audit" in sql
    assert "revoke all on function public.fsc_retire_challenge(uuid,text,integer) from public, anon, authenticated" in sql
    assert "grant execute on function public.fsc_retire_challenge(uuid,text,integer) to service_role" in sql
    assert "editorial_status = 'published'" in sql
    assert "identical rubric already published" in sql
    assert "hashtextextended('fsc-rubric:' || p_key, 0)" in sql
    assert "hashtextextended('fsc-admin:' || p_key, 0)" in sql
    assert "grant execute on function public.fsc_publish_rubric" in sql
    assert "grant execute on function public.fsc_publish_challenge" in sql
    assert sql.rstrip().endswith("rollback;")
