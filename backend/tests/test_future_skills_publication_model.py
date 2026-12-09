"""Offline RPC transaction simulation; not a PostgreSQL integration test."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import Barrier, Lock
from types import SimpleNamespace

import pytest

from app.future_skills.studio import MemoryStudioStore
from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable

ACTOR = "00000000-0000-4000-8000-000000000001"


class Conflict(Exception):
    code = "P0001"
    message = "FSC_CONFLICT already published"


class Model:
    def __init__(self):
        fixture = MemoryStudioStore()
        self.rubric = fixture.create_rubric_version(
            ACTOR, "tech_ai", fixture.get_rubric_version(ACTOR, "tech_ai", 1)["criteria"]
        )
        self.challenge = next(
            item for item in fixture.list_challenge_drafts(ACTOR)["items"] if item["track"] == "tech_ai"
        )
        self.challenge = {**self.challenge, "id": "MODEL01", "rubric_version": self.rubric["version"]}
        self.audit = []
        self.fail_audit = False
        self.lock = Lock()

    def rpc(self, name, params):
        model = self

        class Request:
            def execute(self):
                with model.lock:
                    if name == "fsc_admin_rubric":
                        return SimpleNamespace(data=deepcopy(model.rubric))
                    if name == "fsc_admin_draft":
                        if params["p_action"] == "get":
                            if model.challenge["status"] != "draft":
                                raise Missing()
                            return SimpleNamespace(data=deepcopy(model.challenge))
                        return SimpleNamespace(data={"items": [deepcopy(model.challenge)]})
                    if name == "fsc_publish_rubric":
                        assert params["p_actor"] == ACTOR
                        if model.rubric["status"] != "draft" or model.rubric["revision"] != params["p_revision"]:
                            raise Conflict()
                        staged = {**model.rubric, "status": "published"}
                        if model.fail_audit:
                            raise OSError("simulated audit failure")
                        model.rubric = staged
                        model.audit.append(("rubric", params["p_actor"]))
                        return SimpleNamespace(data=deepcopy(staged))
                    if name == "fsc_publish_challenge":
                        assert params["p_actor"] == ACTOR
                        if model.challenge["status"] != "draft" or model.challenge != params["p_content"]:
                            raise Conflict()
                        if model.rubric["status"] != "published":
                            raise ValueError("unpublished rubric")
                        staged = {**model.challenge, "status": "published"}
                        if model.fail_audit:
                            raise OSError("simulated audit failure")
                        model.challenge = staged
                        model.audit.append(("challenge", params["p_actor"]))
                        return SimpleNamespace(data=deepcopy(staged))
                    raise AssertionError(name)

        return Request()


class ReplacementModel:
    """Simulates competing distinct drafts and an atomic expected-active check."""

    def __init__(self):
        fixture = MemoryStudioStore()
        template = fixture.list_challenge_drafts(ACTOR)["items"][0]
        self.drafts = {version: {**deepcopy(template), "id": "MODEL01", "version": version}
                       for version in (2, 3)}
        self.rubric = fixture.get_rubric_version(ACTOR, template["rubric_id"], template["rubric_version"])
        self.active = 1
        self.published = {1: {"id": "MODEL01", "version": 1}}
        self.audit = []
        self.barrier = Barrier(2)
        self.lock = Lock()

    def rpc(self, name, params):
        model = self

        class Request:
            def execute(self):
                if name == "fsc_admin_draft":
                    return SimpleNamespace(data=deepcopy(model.drafts[params["p_version"]]))
                if name == "fsc_admin_rubric":
                    return SimpleNamespace(data=deepcopy(model.rubric))
                assert name == "fsc_publish_challenge"
                model.barrier.wait(timeout=5)
                with model.lock:
                    if params["p_expected_active"] != model.active:
                        raise Conflict()
                    old = model.active
                    model.active = params["p_version"]
                    result = {**deepcopy(params["p_content"]), "status": "published"}
                    model.published[model.active] = result
                    model.audit.append(("retire", old, "publish", model.active))
                    return SimpleNamespace(data=result)

        return Request()


def test_distinct_replacements_compare_expected_active_offline():
    model = ReplacementModel()
    store = SupabaseAssessmentStore(model, admin_drafts_enabled=True)

    def publish(version):
        try:
            return store.publish(ACTOR, "MODEL01", version, 0, expected_active=1)
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(publish, (2, 3)))
    assert sum(result is not None for result in results) == 1
    assert model.active in (2, 3)
    assert model.published[1] == {"id": "MODEL01", "version": 1}
    assert len(model.audit) == 1


class Missing(Exception):
    code = "P0002"
    message = "FSC_NOT_FOUND"


def test_rubric_then_challenge_transaction_model():
    model = Model()
    store = SupabaseAssessmentStore(model, admin_drafts_enabled=True)
    version = model.rubric["version"]
    model.fail_audit = True
    with pytest.raises(StorageUnavailable):
        store.publish_rubric(ACTOR, "tech_ai", version, 0)
    assert model.rubric["status"] == "draft" and model.audit == []
    model.fail_audit = False

    def publish_rubric(_):
        try:
            return store.publish_rubric(ACTOR, "tech_ai", version, 0)
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(publish_rubric, range(2)))
    assert sum(result is not None for result in results) == 1
    assert model.audit == [("rubric", ACTOR)]

    model.fail_audit = True
    with pytest.raises(StorageUnavailable):
        store.publish(ACTOR, "MODEL01", 1, 0)
    assert model.challenge["status"] == "draft"
    assert model.audit == [("rubric", ACTOR)]
    model.fail_audit = False

    def publish_challenge(_):
        try:
            return store.publish(ACTOR, "MODEL01", 1, 0)
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(publish_challenge, range(2)))
    assert sum(result is not None for result in results) == 1
    assert model.challenge["rubric_version"] == version
    assert model.audit == [("rubric", ACTOR), ("challenge", ACTOR)]
