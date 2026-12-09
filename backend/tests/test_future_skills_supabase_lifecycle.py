"""Offline transactional model tests; these do not execute PostgreSQL SQL."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import RLock
from types import SimpleNamespace

import pytest

from app.future_skills.engine.compass import ASSESSMENT, QUESTION_IDS
from app.future_skills.service import MemoryAssessmentStore
from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable

STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"
OTHER = "ccf5240f-d712-4363-bb9c-5485946ae5e6"


class Conflict(Exception):
    code = "P0001"
    message = "FSC_CONFLICT simulated"


class Duplicate(Exception):
    code = "23505"


class TransactionalClient:
    """Models database transactions using the existing fixture, not SQL."""

    def __init__(self):
        self.state = MemoryAssessmentStore(simulated_publication=True)
        self.lock = RLock()
        self.fail_before_commit = False

    def table(self, name):
        if name == "future_skills_challenge_versions":
            return CatalogQuery(self)
        assert name == "future_skills_assessments"
        return Query(self)

    def rpc(self, name, params):
        return RPC(self, name, params)


class CatalogQuery:
    def __init__(self, client):
        self.client = client
        self.grade = None

    def select(self, _columns):
        return self

    def eq(self, _key, _value):
        return self

    def lte(self, _key, value):
        self.grade = value
        return self

    def gte(self, _key, value):
        assert value == self.grade
        return self

    def execute(self):
        challenges = self.client.state.published_challenges(self.grade)
        return SimpleNamespace(data=[{
            "challenge_key": item["id"],
            "version": item["version"],
            "status": "published",
            "grade_min": item["grade_min"],
            "grade_max": item["grade_max"],
            "rubric_id": item["rubric_id"],
            "rubric_version": 1,
            "future_skills_challenge_editorial": {"active": True},
            "content": item,
        } for item in challenges])


class Query:
    def __init__(self, client):
        self.client = client
        self.filters = {}
        self.operation = None
        self.values = None

    def select(self, _columns):
        self.operation = "select"
        return self

    def insert(self, values):
        self.operation, self.values = "insert", values
        return self

    def update(self, values):
        self.operation, self.values = "update", values
        return self

    def eq(self, key, value):
        self.filters[key] = value
        return self

    def execute(self):
        with self.client.lock:
            student = self.values["student_id"] if self.operation == "insert" else self.filters["student_id"]
            current = self.client.state.read(student)["draft"]
            if self.operation == "select":
                return SimpleNamespace(data=[current] if current else [])
            if self.operation == "insert":
                if current:
                    raise Duplicate()
                saved = self.client.state.save_draft(student, self.values["answers"], 0)
                return SimpleNamespace(data=[saved])
            if not current or current["revision"] != self.filters["revision"]:
                return SimpleNamespace(data=[])
            saved = self.client.state.save_draft(
                student, self.values["answers"], self.filters["revision"]
            )
            return SimpleNamespace(data=[saved])


class RPC:
    def __init__(self, client, name, params):
        self.client, self.name, self.params = client, name, params

    def execute(self):
        with self.client.lock:
            state = self.client.state
            p = self.params
            if self.name == "fsc_assessment_read":
                result = state.read(p["p_student_id"])
                result["storage"] = "supabase"
                return SimpleNamespace(data=result)
            if self.name == "fsc_assessment_activate":
                try:
                    return SimpleNamespace(data=state.activate_path(p["p_student_id"], p["p_assessment_id"]))
                except RuntimeError:
                    raise Conflict() from None
            assert self.name == "fsc_assessment_complete"
            before = deepcopy(state._students)
            existing = p["p_request_id"] in state._student(p["p_student_id"])["requests"]
            try:
                result = state.complete(
                    p["p_student_id"], p["p_answers"], p["p_grade"],
                    p["p_request_id"], p["p_revision"],
                )
                if not existing:
                    assert result["suggested_path"] == p["p_path"]
                if self.client.fail_before_commit:
                    raise TimeoutError("injected before commit")
                return SimpleNamespace(data=result)
            except RuntimeError:
                state._students = before
                raise Conflict() from None
            except Exception:
                state._students = before
                raise


def test_lifecycle_retries_reassessment_and_isolation():
    client = TransactionalClient()
    store = SupabaseAssessmentStore(client)
    answers = dict.fromkeys(QUESTION_IDS, 3)
    assert store.read(STUDENT)["draft"] is None
    saved = store.save_draft(STUDENT, answers, 0)
    assert saved["questionnaire_version"] == ASSESSMENT["version"]
    assert store.read(STUDENT)["draft"] == saved
    with pytest.raises(RuntimeError):
        store.save_draft(STUDENT, dict.fromkeys(QUESTION_IDS, 4), 0)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: store.complete(STUDENT, answers, 8, "first", 1), range(2)))
    assert results[0] == results[1]
    assert len(results[0]["suggested_path"]["challenge_ids"]) == 6
    assert store.read(STUDENT)["path"] == results[0]["path"]
    assert len(store.read(STUDENT)["history"]) == 1
    with pytest.raises(RuntimeError):
        store.complete(STUDENT, dict.fromkeys(QUESTION_IDS, 4), 8, "first", 1)
    assert store.read(OTHER)["history"] == []
    assert store.read(OTHER)["draft"] is None
    retake = dict.fromkeys(QUESTION_IDS, 5)
    store.save_draft(STUDENT, retake, 0)
    result = store.complete(STUDENT, retake, 8, "second", 1)
    assert result["requires_path_confirmation"]
    assert len(store.read(STUDENT)["history"]) == 2
    with pytest.raises(RuntimeError):
        store.activate_path(OTHER, result["assessment"]["id"])
    assert store.read(OTHER)["history"] == []
    assessment_id = result["assessment"]["id"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        activated = list(pool.map(lambda _: store.activate_path(STUDENT, assessment_id), range(2)))
    assert activated == [result["suggested_path"], result["suggested_path"]]
    assert store.read(STUDENT)["path"] == result["suggested_path"]


def test_completion_retry_returns_saved_path_after_catalog_grows():
    client = TransactionalClient()
    client.state._challenges = client.state._challenges[:7]
    store = SupabaseAssessmentStore(client)
    answers = dict.fromkeys(QUESTION_IDS, 3)
    store.save_draft(STUDENT, answers, 0)
    first = store.complete(STUDENT, answers, 8, "retry", 1)
    from app.future_skills.engine.compass import CHALLENGE_CATALOG

    client.state._challenges = deepcopy(CHALLENGE_CATALOG["challenges"])
    for challenge in client.state._challenges:
        challenge["status"] = "published"
    assert store.complete(STUDENT, answers, 8, "retry", 1) == first
    assert store.read(STUDENT)["path"] == first["path"]


def test_concurrent_different_draft_updates_do_not_overwrite():
    store = SupabaseAssessmentStore(TransactionalClient())
    store.save_draft(STUDENT, {}, 0)

    def update(value):
        try:
            return store.save_draft(STUDENT, {QUESTION_IDS[0]: value}, 1)
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(update, (1, 5)))
    assert sum(result is not None for result in results) == 1
    assert store.read(STUDENT)["draft"]["revision"] == 2


def test_simulated_failure_leaves_draft_and_history_unchanged():
    client = TransactionalClient()
    store = SupabaseAssessmentStore(client)
    answers = dict.fromkeys(QUESTION_IDS, 1)
    draft = store.save_draft(STUDENT, answers, 0)
    client.fail_before_commit = True
    with pytest.raises(StorageUnavailable):
        store.complete(STUDENT, answers, 8, "first", 1)
    assert store.read(STUDENT)["draft"] == draft
    assert store.read(STUDENT)["history"] == []
    client.fail_before_commit = False
    assert store.complete(STUDENT, answers, 8, "first", 1)["assessment"]["scores"]["tech_ai"] == 0
