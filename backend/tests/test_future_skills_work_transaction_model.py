"""Offline transaction model; does not execute PostgreSQL or verify RLS."""
from concurrent.futures import ThreadPoolExecutor
from copy import deepcopy
from threading import RLock
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.future_skills.engine.compass import QUESTION_IDS
from app.future_skills.studio import MemoryStudioStore
from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable

STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"
OTHER = "ccf5240f-d712-4363-bb9c-5485946ae5e6"
ADMIN = "d5394f8e-0f64-4f06-9fa6-9c8970471f48"


class DbError(Exception):
    def __init__(self, code, message):
        self.code, self.message = code, message


class CatalogQuery:
    """Minimal read-only catalog boundary for the work adapter model."""
    def __init__(self, rows):
        self.rows = rows
        self.filters = {}

    def select(self, _columns):
        return self

    def eq(self, key, value):
        self.filters[key] = value
        return self

    def execute(self):
        return SimpleNamespace(data=[
            {"version": row["version"], "content": row}
            for row in self.rows()
            if all((row.get("id") if key == "challenge_key" else row.get(key)) == value
                   for key, value in self.filters.items())
        ])


class Model:
    """A locked behavioral model, not an implementation of the SQL."""
    def __init__(self):
        self.lock = RLock()
        self.work = {}
        self.fail_submit = False

    def rpc(self, name, params):
        return Operation(self, name, params)

    def table(self, name):
        assert name == "future_skills_challenge_versions"
        return CatalogQuery(lambda: [{"id": "T01", "version": 1, "status": "published"}])


class Operation:
    def __init__(self, model, name, params):
        self.model, self.name, self.p = model, name, params

    def execute(self):
        with self.model.lock:
            snapshot = deepcopy(self.model.work)
            try:
                result = self._apply()
                return SimpleNamespace(data=deepcopy(result))
            except Exception:
                self.model.work = snapshot
                raise

    def _apply(self):
        p, name, model = self.p, self.name, self.model
        if name == "fsc_work_review":
            if p["p_reviewer_id"] != ADMIN:
                raise DbError("42501", "FSC_DENIED")
            for item in model.work.values():
                for submission in item["attempts"]:
                    if submission["id"] == p["p_submission_id"]:
                        if submission["status"] == "reviewed":
                            raise DbError("P0001", "FSC_CONFLICT already reviewed")
                        submission["status"] = "reviewed"
                        submission["feedback"] = {"type": "human_review", "formal": True,
                                                  "criteria": p["p_criteria"]}
                        return submission
            raise DbError("P0002", "FSC_NOT_FOUND")
        owner = p["p_student_id"]
        if name == "fsc_work_passport":
            return {"work": {key: deepcopy(item) for (user, key), item in model.work.items()
                             if user == owner}}
        key = (owner, p["p_challenge_key"])
        if p["p_grade"] not in range(5, 13) or p["p_challenge_key"] != "T01":
            raise DbError("42501", "FSC_DENIED")
        if name == "fsc_work_read":
            if p["p_version"] not in (None, 1):
                raise DbError("P0002", "FSC_NOT_FOUND")
            return model.work.setdefault(key, {
                "challenge": {"id": "T01", "version": 1, "track": "tech_ai"},
                "rubric": {"id": "tech_ai", "version": 1, "criteria": []},
                "draft": None, "attempts": [], "revision": 0, "requests": {},
            })
        if key not in model.work:
            raise DbError("P0002", "FSC_NOT_FOUND")
        item = model.work[key]
        revision = p["p_revision"]
        if name == "fsc_work_save":
            if revision != item["revision"]:
                raise DbError("P0001", "FSC_CONFLICT revision")
            item["revision"] += 1
            item["draft"] = {"artifact": p["p_artifact"], "revision": item["revision"]}
            return item["draft"]
        if name == "fsc_work_submit":
            request = p["p_request_id"]
            if request in item["requests"]:
                original = item["requests"][request]
                if original["draft_revision"] != revision:
                    raise DbError("P0001", "FSC_CONFLICT request")
                return original["response"]
            if item["draft"] is None or revision != item["revision"]:
                raise DbError("P0001", "FSC_CONFLICT revision")
            if not item["draft"]["artifact"].strip():
                raise DbError("22023", "FSC_INVALID")
            item["revision"] += 1
            result = {"id": str(uuid4()), "artifact": item["draft"]["artifact"],
                      "challenge": deepcopy(item["challenge"]), "rubric": deepcopy(item["rubric"]),
                      "status": "submitted", "workspace_revision": item["revision"],
                      "feedback": {"type": "pending_review", "formal": False, "criteria": []}}
            item["attempts"].append(result)
            item["requests"][request] = {"draft_revision": revision, "response": deepcopy(result)}
            item["draft"] = None
            if model.fail_submit:
                raise TimeoutError("injected failure")
            return result
        raise AssertionError("unexpected RPC")


def test_version_specific_retry_through_adapter_offline():
    fixture = MemoryStudioStore()
    fixture.publish("admin", "T01", 1, 0, None)
    answers = dict.fromkeys(QUESTION_IDS, 3)
    fixture.save_draft(STUDENT, answers, 0)
    fixture.complete(STUDENT, answers, 8, "assessment", 1)

    class Client:
        def table(self, name):
            assert name == "future_skills_challenge_versions"
            return CatalogQuery(lambda: fixture._challenges)

        def rpc(self, name, params):
            class Request:
                def execute(self):
                    try:
                        if name == "fsc_work_read":
                            result = fixture.workspace(params["p_student_id"], params["p_challenge_key"],
                                                       params["p_grade"], params.get("p_version"))
                        elif name == "fsc_work_save":
                            result = fixture.save_work(params["p_student_id"], params["p_challenge_key"],
                                                       params["p_grade"], params["p_artifact"],
                                                       params["p_revision"], params.get("p_version"))
                        else:
                            assert name == "fsc_work_submit"
                            result = fixture.submit_work(params["p_student_id"], params["p_challenge_key"],
                                                         params["p_grade"], params["p_revision"],
                                                         params["p_request_id"], params.get("p_version"))
                        return SimpleNamespace(data=result)
                    except RuntimeError as exc:
                        raise DbError("P0001", "FSC_CONFLICT simulated") from exc
            return Request()

    store = SupabaseAssessmentStore(Client(), work_enabled=True)
    store.workspace(STUDENT, "T01", 8, 1)
    store.save_work(STUDENT, "T01", 8, "v1", 0, 1)
    first = store.submit_work(STUDENT, "T01", 8, 1, "same-request", 1)
    replacement = fixture.clone_version("admin", "T01", 1)
    fixture.publish("admin", "T01", 2, replacement["revision"], 1)
    store.workspace(STUDENT, "T01", 8, 2)
    store.save_work(STUDENT, "T01", 8, "v2", 0, 2)
    assert store.submit_work(STUDENT, "T01", 8, 1, "same-request", 1) == first
    with pytest.raises(RuntimeError):
        store.submit_work(STUDENT, "T01", 8, 1, "same-request", 2)
    second = store.submit_work(STUDENT, "T01", 8, 1, "new-request", 2)
    assert first["challenge"]["version"] == 1
    assert second["challenge"]["version"] == 2
    assert store.workspace(STUDENT, "T01", 8, 1)["attempts"][0]["artifact"] == "v1"


def test_simulated_lifecycle_isolation_and_concurrent_retry():
    model = Model()
    store = SupabaseAssessmentStore(model, work_enabled=True)
    store.workspace(STUDENT, "T01", 8, 1)
    draft = store.save_work(STUDENT, "T01", 8, "evidence", 0)
    with pytest.raises(RuntimeError):
        store.save_work(STUDENT, "T01", 8, "different", 0)
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: store.submit_work(STUDENT, "T01", 8, draft["revision"], "r"), range(2)))
    assert results[0] == results[1]
    assert len(store.passport(STUDENT)["work"]["T01"]["attempts"]) == 1
    assert store.passport(OTHER)["work"] == {}
    with pytest.raises(PermissionError):
        store.review_submission(OTHER, results[0]["id"], [], "")
    criteria = [{"label": "Clarity", "status": "Assessed", "evidence": "evidence"}]
    store.review_submission(ADMIN, results[0]["id"], criteria, "Improve")
    assert store.passport(STUDENT)["reviewed_evidence"][0]["evidence"] == "evidence"
    assert store.submit_work(STUDENT, "T01", 8, draft["revision"], "r") == results[0]
    with pytest.raises(RuntimeError):
        store.review_submission(ADMIN, results[0]["id"], criteria, "Changed")
    assert store.passport(STUDENT)["reviewed_evidence"][0]["evidence"] == "evidence"


def test_simulated_resubmission_preserves_review_and_pinned_versions():
    model = Model()
    store = SupabaseAssessmentStore(model, work_enabled=True)
    store.workspace(STUDENT, "T01", 8, 1)
    store.save_work(STUDENT, "T01", 8, "first", 0)
    first = store.submit_work(STUDENT, "T01", 8, 1, "first")
    criteria = [{"label": "Clarity", "status": "Assessed", "evidence": "proof"}]
    store.review_submission(ADMIN, first["id"], criteria, "Improve")
    store.save_work(STUDENT, "T01", 8, "second", first["workspace_revision"])
    second = store.submit_work(STUDENT, "T01", 8, 3, "second")
    history = store.passport(STUDENT)["work"]["T01"]["attempts"]
    assert len(history) == 2
    assert history[0]["artifact"] == "first"
    assert history[0]["status"] == "reviewed"
    assert history[1]["artifact"] == "second"
    assert first["challenge"]["version"] == second["challenge"]["version"] == 1
    assert first["rubric"]["version"] == second["rubric"]["version"] == 1


def test_simulated_competing_submission_requests_accept_one():
    store = SupabaseAssessmentStore(Model(), work_enabled=True)
    store.workspace(STUDENT, "T01", 8)
    store.save_work(STUDENT, "T01", 8, "saved", 0)

    def submit(request_id):
        try:
            return store.submit_work(STUDENT, "T01", 8, 1, request_id)
        except RuntimeError:
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(submit, ("first", "second")))
    assert sum(result is not None for result in results) == 1
    assert len(store.passport(STUDENT)["work"]["T01"]["attempts"]) == 1


def test_simulated_invalid_version_and_cross_student_save():
    store = SupabaseAssessmentStore(Model(), work_enabled=True)
    with pytest.raises(LookupError):
        store.workspace(STUDENT, "T01", 8, 999)
    store.workspace(STUDENT, "T01", 8, 1)
    store.save_work(STUDENT, "T01", 8, "private", 0)
    with pytest.raises(LookupError):
        store.save_work(OTHER, "T01", 8, "overwrite", 1)
    assert store.passport(STUDENT)["work"]["T01"]["draft"]["artifact"] == "private"


def test_simulated_failed_submission_rolls_back():
    model = Model()
    store = SupabaseAssessmentStore(model, work_enabled=True)
    store.workspace(STUDENT, "T01", 8)
    store.save_work(STUDENT, "T01", 8, "saved", 0)
    model.fail_submit = True
    with pytest.raises(StorageUnavailable):
        store.submit_work(STUDENT, "T01", 8, 1, "r")
    work = store.passport(STUDENT)["work"]["T01"]
    assert work["draft"]["artifact"] == "saved"
    assert work["revision"] == 1
    assert work["attempts"] == []
