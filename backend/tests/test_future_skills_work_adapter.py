"""Offline tests of the unwired work RPC adapter; no database execution."""
from unittest.mock import MagicMock

import pytest

from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable
from app.future_skills.supabase_work import SupabaseWorkMixin


STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"
REVIEWER = "ccf5240f-d712-4363-bb9c-5485946ae5e6"


class WorkAdapter(SupabaseWorkMixin):
    def __init__(self):
        self.work_enabled = True
        self._rpc = MagicMock(return_value={"items": [], "work": {}})


def test_assessment_projects_work_progress():
    store = SupabaseAssessmentStore(MagicMock(), work_enabled=True)
    store._rpc = MagicMock(side_effect=[
        {"latest_completed": {"id": "assessment"}, "progress": {}},
        {"work": {
            "T01": {"challenge": {"id": "T01", "version": 1, "track": "tech_ai"}, "draft": None, "attempts": []},
            "T02": {"challenge": {"id": "T02", "version": 1, "track": "creativity"}, "draft": {"artifact": "partial"}, "attempts": []},
            "T03": {"challenge": {"id": "T03", "version": 1, "track": "analysis"}, "draft": None, "attempts": [{"status": "submitted"}]},
            "T04": {"challenge": {"id": "T04", "version": 1, "track": "enterprise"}, "draft": None, "attempts": [{
                "id": "attempt", "status": "reviewed",
                "feedback": {"type": "human_review", "formal": True, "criteria": [
                    {"label": "Clarity", "status": "Assessed", "evidence": "Evidence"},
                ]},
            }]},
        }},
    ])
    assert store.read(STUDENT)["progress"] == {
        "T01": "started", "T02": "draft", "T03": "submitted", "T04": "reviewed",
    }


def test_assessment_progress_uses_path_version_not_passport_key():
    store = SupabaseAssessmentStore(MagicMock(), work_enabled=True)
    store._rpc = MagicMock(side_effect=[
        {"latest_completed": {"id": "assessment"},
         "path": {"challenge_versions": [{"id": "T01", "version": 1}]}},
        {"work": {
            "workspace-1": {"challenge": {"id": "T01", "version": 1, "track": "tech_ai"},
                            "draft": {"artifact": "v1"}, "attempts": []},
            "workspace-2": {"challenge": {"id": "T01", "version": 2, "track": "tech_ai"},
                            "draft": None, "attempts": [{"status": "submitted"}]},
        }},
    ])
    assert store.read(STUDENT)["progress"] == {"T01": "draft"}


def test_legacy_path_omits_ambiguous_version_progress():
    store = SupabaseAssessmentStore(MagicMock(), work_enabled=True)
    store._rpc = MagicMock(side_effect=[
        {"latest_completed": {"id": "assessment"}, "path": {"challenge_ids": ["T01"]}},
        {"work": {
            "workspace-1": {"challenge": {"id": "T01", "version": 1, "track": "tech_ai"},
                            "draft": {"artifact": "v1"}, "attempts": []},
            "workspace-2": {"challenge": {"id": "T01", "version": 2, "track": "tech_ai"},
                            "draft": None, "attempts": [{"status": "submitted"}]},
        }},
    ])
    assert store.read(STUDENT)["progress"] == {}


def test_passport_counts_tracks_and_only_reports_human_evidence():
    store = WorkAdapter()
    store._rpc.return_value = {"work": {
        "T01": {"challenge": {"id": "T01", "version": 1, "track": "tech_ai"}, "attempts": []},
        "T02": {"challenge": {"id": "T02", "version": 1, "track": "creativity"}, "attempts": [{
            "id": "submission", "status": "reviewed",
            "feedback": {"type": "human_review", "formal": True, "criteria": [
                {"status": "Assessed", "label": "Clarity", "evidence": "Specific evidence"},
                {"status": "Not Assessed", "label": "Safety", "evidence": ""},
            ]},
        }, {
            "id": "resubmission", "status": "submitted",
            "feedback": {"type": "pending_review", "formal": False, "criteria": []},
        }]},
        "T02:v2": {"challenge": {"id": "T02", "track": "analysis", "version": 2}, "attempts": [
            {"id": "new-version", "status": "submitted"},
        ]},
    }}
    result = store.passport(STUDENT)
    assert len(result["work"]) == 3
    assert len(result["track_progress"]) == 6
    assert result["track_progress"]["tech_ai"] == {"started": 1, "submitted": 0, "reviewed": 0}
    assert result["track_progress"]["creativity"] == {"started": 0, "submitted": 0, "reviewed": 0}
    assert result["track_progress"]["analysis"] == {"started": 1, "submitted": 1, "reviewed": 1}
    assert result["reviewed_evidence"] == [{
        "challenge_id": "T02", "submission_id": "submission", "track": "creativity",
        "criterion": "Clarity", "evidence": "Specific evidence",
    }]


def test_assessment_rejects_invalid_passport_response():
    store = SupabaseAssessmentStore(MagicMock(), work_enabled=True)
    store._rpc = MagicMock(side_effect=[
        {"latest_completed": {"id": "assessment"}}, {"work": {"T01": {"attempts": None}}},
    ])
    with pytest.raises(StorageUnavailable):
        store.read(STUDENT)


def test_work_is_fail_closed_when_disabled():
    store = WorkAdapter()
    store.work_enabled = False
    with pytest.raises(StorageUnavailable):
        store.workspace(STUDENT, "T01", 8)
    store._rpc.assert_not_called()


@pytest.mark.parametrize("grade", range(5, 13))
def test_workspace_binds_identity_and_grade(grade):
    store = WorkAdapter()
    store.workspace(STUDENT, "T01", grade)
    store._rpc.assert_called_once_with("fsc_work_read", {
        "p_student_id": STUDENT, "p_challenge_key": "T01", "p_grade": grade,
        "p_version": None,
    })


def test_save_and_submit_map_revision_and_request():
    store = WorkAdapter()
    store.save_work(STUDENT, "T01", 8, "draft", 2)
    store._rpc.assert_called_with("fsc_work_save", {
        "p_student_id": STUDENT, "p_challenge_key": "T01", "p_grade": 8,
        "p_artifact": "draft", "p_revision": 2,
    })
    store.submit_work(STUDENT, "T01", 8, 3, "request")
    store._rpc.assert_called_with("fsc_work_submit", {
        "p_student_id": STUDENT, "p_challenge_key": "T01", "p_grade": 8,
        "p_revision": 3, "p_request_id": "request",
    })


def test_versioned_save_and_submit_forward_the_pinned_version():
    store = WorkAdapter()
    store.save_work(STUDENT, "T01", 8, "v2 draft", 2, 2)
    store._rpc.assert_called_with("fsc_work_save", {
        "p_student_id": STUDENT, "p_challenge_key": "T01", "p_grade": 8,
        "p_artifact": "v2 draft", "p_revision": 2, "p_version": 2,
    })
    store.submit_work(STUDENT, "T01", 8, 3, "version-two-request", 2)
    store._rpc.assert_called_with("fsc_work_submit", {
        "p_student_id": STUDENT, "p_challenge_key": "T01", "p_grade": 8,
        "p_revision": 3, "p_request_id": "version-two-request", "p_version": 2,
    })


def test_review_and_passport_use_supplied_trusted_identities():
    store = WorkAdapter()
    store.passport(STUDENT)
    store._rpc.assert_called_with("fsc_work_passport", {"p_student_id": STUDENT})
    criteria = [{"label": "Clarity", "score": 1, "evidence": "example"}]
    store.review_submission(REVIEWER, STUDENT, criteria, "feedback")
    store._rpc.assert_called_with("fsc_work_review", {
        "p_reviewer_id": REVIEWER, "p_submission_id": STUDENT,
        "p_criteria": criteria, "p_feedback": "feedback",
    })


@pytest.mark.parametrize("call", [
    lambda store: store.workspace("not-a-uuid", "T01", 8),
    lambda store: store.workspace(STUDENT, "T01", 4),
    lambda store: store.workspace(STUDENT, "T01", True),
    lambda store: store.workspace(STUDENT, "T01", 8, 0),
    lambda store: store.save_work(STUDENT, "T01", 8, "x" * 20001, 0),
    lambda store: store.save_work(STUDENT, "T01", 8, "x", -1),
    lambda store: store.save_work(STUDENT, "T01", 8, "x", 0, 0),
    lambda store: store.submit_work(STUDENT, "T01", 8, 1, ""),
    lambda store: store.submit_work(STUDENT, "T01", 8, 1, "request", True),
    lambda store: store.review_submission(REVIEWER, STUDENT, [], "x" * 5001),
])
def test_invalid_input_never_calls_rpc(call):
    store = WorkAdapter()
    with pytest.raises(ValueError):
        call(store)
    store._rpc.assert_not_called()
