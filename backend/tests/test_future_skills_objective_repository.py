"""Offline checks for the currently unwired objective RPC boundary."""
import json
from unittest.mock import MagicMock

import pytest

from app.future_skills.objective import grade_answers, load_definitions

from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable
from app.future_skills.supabase_objective import SupabaseObjectiveMixin

STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"


class FakeRepository(SupabaseObjectiveMixin):
    work_enabled = True
    objective_enabled = False

    def __init__(self):
        self.calls = []
        self.response = {}
        definition = load_definitions()[("T01", 2)]
        answers = {q["id"]: q["answer_key"] for q in definition["questions"]}
        self.source = {
            "snapshot": definition, "snapshot_hash": "a" * 32,
            "bank_version": 1, "bank_revision": 1, "revision": 4,
            "artifact": json.dumps(answers),
        }

    def _require_work(self):
        if not self.work_enabled:
            raise StorageUnavailable("Work unavailable")

    def _require_admin_drafts(self):
        pass

    def _rpc(self, name, params):
        self.calls.append((name, params))
        if name == "fsc_objective_scoring_input":
            return self.source
        if name == "fsc_objective_submit":
            return {**self.response, "question_bank_revision": 1}
        if name == "fsc_objective_publish":
            return {"id": params["p_key"], "version": params["p_version"], "status": "published"}
        return self.response

    def feedback(self):
        return {"type": "objective", "formal": False, "criteria": [],
                **grade_answers(self.source["snapshot"], 8, json.loads(self.source["artifact"]))}


def test_production_store_requires_explicit_opt_in(monkeypatch):
    from fastapi import HTTPException

    from app.config import Settings
    from app.routes.future_skills import get_store

    monkeypatch.setattr(Settings, "is_production", lambda: True)
    monkeypatch.setenv("FUTURE_SKILLS_STORAGE", "supabase")
    monkeypatch.delenv("FUTURE_SKILLS_PRODUCTION_WRITE_OPT_IN", raising=False)
    with pytest.raises(HTTPException) as error:
        get_store()
    assert error.value.status_code == 503

    monkeypatch.setenv("FUTURE_SKILLS_PRODUCTION_WRITE_OPT_IN", "true")
    monkeypatch.setenv("FUTURE_SKILLS_OBJECTIVE_ENABLED", "true")
    with pytest.raises(HTTPException) as error:
        get_store()
    assert error.value.status_code == 503

    monkeypatch.setenv("FUTURE_SKILLS_STORAGE", "supabase_assessment")
    with pytest.raises(HTTPException) as error:
        get_store()
    assert error.value.status_code == 503


def test_disabled_objective_blocks_legacy_submit_for_objective_or_ambiguous_versions():
    client = MagicMock()
    query = client.table.return_value.select.return_value.eq.return_value.eq.return_value
    query.execute.return_value.data = [
        {"version": 1, "content": {}},
        {"version": 2, "content": {"assessment_method": "OBJECTIVE"}},
    ]
    store = SupabaseAssessmentStore(client, work_enabled=True)
    with pytest.raises(StorageUnavailable):
        store.submit_work(STUDENT, "T01", 8, 1, "request")
    client.rpc.assert_not_called()


def test_disabled_objective_allows_confirmed_project():
    client = MagicMock()
    query = client.table.return_value.select.return_value.eq.return_value.eq.return_value
    query.eq.return_value.execute.return_value.data = [{"version": 1, "content": {}}]
    client.rpc.return_value.execute.return_value.data = {"status": "submitted"}
    store = SupabaseAssessmentStore(client, work_enabled=True)
    assert store.submit_work(STUDENT, "T01", 8, 1, "request", 1) == {"status": "submitted"}
    assert client.rpc.call_args.args[0] == "fsc_work_submit"


def test_dispatch_objective_submission_never_calls_project_rpc():
    store = SupabaseAssessmentStore(MagicMock(), work_enabled=True, objective_enabled=True)
    store._rpc = MagicMock(return_value={"version": 2, "assessment_method": "OBJECTIVE"})
    store.objective_submit = MagicMock(return_value={"status": "completed"})
    assert store.submit_work(STUDENT, "T01", 8, 4, "req", 2) == {"status": "completed"}
    store.objective_submit.assert_called_once_with(STUDENT, "T01", 8, 4, "req", 2)
    assert [call.args[0] for call in store._rpc.call_args_list] == ["fsc_objective_resolve"]


def test_dispatch_project_and_reject_mismatched_version():
    store = SupabaseAssessmentStore(MagicMock(), work_enabled=True, objective_enabled=True)
    store._rpc = MagicMock(side_effect=[
        {"version": 2, "assessment_method": "HUMAN_REVIEWED_PROJECT"},
        {"status": "submitted"},
    ])
    assert store.submit_work(STUDENT, "T01", 8, 4, "req", 2) == {"status": "submitted"}
    assert [call.args[0] for call in store._rpc.call_args_list] == [
        "fsc_objective_resolve", "fsc_work_submit",
    ]
    store._rpc = MagicMock(return_value={"version": 3, "assessment_method": "OBJECTIVE"})
    with pytest.raises(StorageUnavailable):
        store.submit_work(STUDENT, "T01", 8, 4, "req", 2)
    store._rpc.assert_called_once()


def test_missing_rpc_fails_closed_without_fallback():
    client = MagicMock()
    client.rpc.return_value.execute.side_effect = RuntimeError("private database error")
    store = SupabaseAssessmentStore(client, work_enabled=True)
    store.objective_enabled = True
    with pytest.raises(StorageUnavailable) as caught:
        store.objective_submit(STUDENT, "T01", 8, 1, "request", 2)
    assert caught.value.status_code == 503
    assert "private database error" not in caught.value.detail
    client.rpc.assert_called_once()
    assert client.rpc.call_args.args[0] == "fsc_objective_scoring_input"


def test_unconfigured_repository_never_calls_rpc():
    repository = FakeRepository()
    with pytest.raises(StorageUnavailable):
        repository.objective_submit(STUDENT, "T01", 8, 1, "request", 2)
    assert repository.calls == []


def test_student_responses_reject_private_grading_material():
    repository = FakeRepository()
    repository.objective_enabled = True
    repository.response = {"questions": [{"answer_key": "a"}]}
    with pytest.raises(StorageUnavailable):
        repository.objective_workspace(STUDENT, "T01", 8, 2)


def test_explanations_are_not_released_in_unsubmitted_workspace():
    repository = FakeRepository()
    repository.objective_enabled = True
    repository.response = {"questions": [{"explanation": "private feedback"}]}
    with pytest.raises(StorageUnavailable):
        repository.objective_workspace(STUDENT, "T01", 8, 2)


def test_completed_results_release_explanations_but_not_keys():
    repository = FakeRepository()
    repository.objective_enabled = True
    repository.response = {
        "id": "attempt", "status": "completed", "assessment_method": "OBJECTIVE",
        "question_bank_version": 1, "feedback": repository.feedback(),
    }
    assert repository.objective_submit(STUDENT, "T01", 8, 4, "request", 2)["feedback"]["question_results"][0]["explanation"]
    repository.response["feedback"]["question_results"][0]["answer_key"] = "a"
    with pytest.raises(StorageUnavailable):
        repository.objective_submit(STUDENT, "T01", 8, 4, "request", 2)


def test_submit_sends_only_authenticated_identity_and_revision():
    repository = FakeRepository()
    repository.objective_enabled = True
    repository.response = {
        "id": "attempt", "status": "completed", "assessment_method": "OBJECTIVE",
        "question_bank_version": 1, "feedback": repository.feedback(),
    }
    result = repository.objective_submit(STUDENT, "T01", 8, 4, "request", 2)
    assert result["feedback"]["score"] == 4
    assert repository.calls[0] == ("fsc_objective_scoring_input", {
        "p_student_id": STUDENT, "p_challenge_key": "T01", "p_grade": 8,
        "p_request_id": "request", "p_version": 2,
    })
    name, params = repository.calls[1]
    assert name == "fsc_objective_submit"
    assert params["p_snapshot"] == repository.source["snapshot"]
    assert params["p_snapshot_hash"] == repository.source["snapshot_hash"]
    assert params["p_artifact"] == repository.source["artifact"]
    assert params["p_feedback"]["score"] == 4


def test_replay_returns_original_result_and_rejects_conflicting_revision():
    repository = FakeRepository()
    repository.objective_enabled = True
    replay = {
        "id": "attempt", "request_id": "request", "draft_revision": 4,
        "artifact": repository.source["artifact"],
        "status": "completed", "assessment_method": "OBJECTIVE",
        "question_bank_version": 1, "question_bank_revision": 1,
        "challenge": {"id": "T01", "version": 2},
        "feedback": repository.feedback(),
    }
    repository.source["replay"] = replay
    assert repository.objective_submit(STUDENT, "T01", 8, 4, "request", 2) == replay
    assert [name for name, _ in repository.calls] == ["fsc_objective_scoring_input"]
    with pytest.raises(RuntimeError):
        repository.objective_submit(STUDENT, "T01", 8, 5, "request", 2)
    replay["feedback"]["answer_key"] = "secret"
    with pytest.raises(StorageUnavailable):
        repository.objective_submit(STUDENT, "T01", 8, 4, "request", 2)


def test_stale_revision_fails_before_commit():
    repository = FakeRepository()
    repository.objective_enabled = True
    with pytest.raises(RuntimeError):
        repository.objective_submit(STUDENT, "T01", 8, 3, "request", 2)
    assert [name for name, _ in repository.calls] == ["fsc_objective_scoring_input"]


def test_snapshot_version_mismatch_fails_before_commit():
    repository = FakeRepository()
    repository.objective_enabled = True
    repository.source["snapshot"]["version"] = 3
    with pytest.raises(StorageUnavailable):
        repository.objective_submit(STUDENT, "T01", 8, 4, "request", 2)
    assert [name for name, _ in repository.calls] == ["fsc_objective_scoring_input"]


def test_forged_committed_feedback_fails_closed():
    repository = FakeRepository()
    repository.objective_enabled = True
    repository.response = {
        "id": "attempt", "status": "completed", "assessment_method": "OBJECTIVE",
        "question_bank_version": 1, "feedback": {"score": 999},
    }
    with pytest.raises(StorageUnavailable):
        repository.objective_submit(STUDENT, "T01", 8, 4, "request", 2)


def test_bank_save_validates_before_rpc():
    repository = FakeRepository()
    repository.objective_enabled = True
    definition = repository.source["snapshot"]
    repository.get_challenge_draft = MagicMock(return_value={
        "grade_min": definition["grade_min"], "grade_max": definition["grade_max"],
    })
    repository.response = {"revision": 1, "definition": definition}
    assert repository.save_question_bank(STUDENT, definition, 0) == repository.response
    assert repository.calls[-1] == ("fsc_objective_bank_save", {
        "p_actor": STUDENT, "p_definition": definition, "p_revision": 0,
    })
    repository.calls.clear()
    definition["questions"][0].pop("answer_key")
    with pytest.raises(ValueError):
        repository.save_question_bank(STUDENT, definition, 1)
    assert repository.calls == []


def test_publication_validates_stored_definition_before_commit():
    repository = FakeRepository()
    repository.objective_enabled = True
    definition = repository.source["snapshot"]
    challenge = {
        "revision": 0, "rubric_id": "tech_ai", "rubric_version": 1,
        "grade_min": definition["grade_min"], "grade_max": definition["grade_max"],
    }
    repository.get_challenge_draft = MagicMock(return_value=challenge)
    repository.get_rubric_version = MagicMock(return_value={"status": "published"})
    repository.response = {"revision": 1, "definition": definition}
    repository.objective_publish(STUDENT, "T01", 2, 0, None, 1, 1)
    assert repository.calls[-1][0] == "fsc_objective_publish"
    assert repository.calls[-1][1]["p_definition"] == definition
    assert repository.calls[-1][1]["p_content"] == challenge
    repository.calls.clear()
    definition["questions"][0].pop("answer_key")
    with pytest.raises(StorageUnavailable):
        repository.objective_publish(STUDENT, "T01", 2, 0, None, 1, 1)
    assert [name for name, _ in repository.calls] == ["fsc_objective_bank_draft"]
