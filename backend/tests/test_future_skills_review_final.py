"""Offline contract tests for persistent review search and detail; no SQL runs."""
from unittest.mock import MagicMock

import pytest

from app.future_skills.supabase_drafts import StorageUnavailable
from app.future_skills.supabase_work import SupabaseWorkMixin


ADMIN = "ccf5240f-d712-4363-bb9c-5485946ae5e6"
STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"
SUBMISSION = "a9e115e4-f6a9-424a-af24-69f07ecf91c8"


def submission():
    return {
        "id": SUBMISSION, "attempt": 2, "artifact": "Evidence-backed work",
        "challenge": {"id": "T01", "version": 3, "title": "AI audit", "track": "tech_ai"},
        "rubric": {"id": "R01", "version": 4, "criteria": [
            {"label": "Evidence", "weight": 25},
        ]},
    }


class Store(SupabaseWorkMixin):
    work_enabled = True

    def __init__(self, result):
        self._rpc = MagicMock(return_value=result)


def test_review_search_forwards_filters_and_keeps_pinned_snapshots():
    item = {"student_id": STUDENT, "status": "reviewed", "submission": submission()}
    store = Store({"items": [item], "total": 1})

    assert store.review_records(ADMIN, "reviewed", "tech_ai", " T01 ", STUDENT, 10, 20) == {
        "items": [item], "total": 1, "limit": 10, "offset": 20,
    }
    store._rpc.assert_called_once_with("fsc_work_review_search", {
        "p_reviewer_id": ADMIN, "p_status": "reviewed", "p_track": "tech_ai",
        "p_challenge_key": "T01", "p_student_id": STUDENT, "p_limit": 10,
        "p_offset": 20,
    })


def test_review_detail_returns_append_only_history_for_pinned_rubric():
    result = {
        "status": "reviewed", "student_id": STUDENT, "submission": submission(),
        "history": [{
            "id": "review-1", "criteria": [{"label": "Evidence", "score": 20,
                                                "evidence": "Quoted source", "status": "Assessed"}],
            "feedback": "Clear source use", "reviewed_at": "2026-12-03T12:00:00Z",
        }],
    }
    store = Store(result)
    assert store.review_detail(ADMIN, SUBMISSION) == result
    store._rpc.assert_called_once_with("fsc_work_review_detail", {
        "p_reviewer_id": ADMIN, "p_submission_id": SUBMISSION,
    })


@pytest.mark.parametrize("kwargs", [
    {"status": "deleted"}, {"track": "unknown"}, {"student_id": "not-a-uuid"},
    {"limit": 0}, {"limit": 101}, {"offset": -1}, {"challenge_key": " "},
])
def test_invalid_review_filters_fail_before_rpc(kwargs):
    store = Store({"items": [], "total": 0})
    with pytest.raises(ValueError):
        store.review_records(ADMIN, **kwargs)
    store._rpc.assert_not_called()


@pytest.mark.parametrize("result", [
    {"items": [], "total": "0"},
    {"items": [{"status": "pending", "submission": {"id": SUBMISSION}}], "total": 1},
    {"items": [{"status": "unknown", "submission": submission()}], "total": 1},
])
def test_malformed_review_search_fails_closed(result):
    with pytest.raises(StorageUnavailable):
        Store(result).review_records(ADMIN)
