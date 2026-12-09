"""Offline grade/date review-filter contracts; no database or SQL execution."""
from pathlib import Path
from unittest.mock import MagicMock

import pytest

from app.future_skills.supabase_work import SupabaseWorkMixin


ADMIN = "ccf5240f-d712-4363-bb9c-5485946ae5e6"


class Store(SupabaseWorkMixin):
    work_enabled = True

    def __init__(self):
        self._rpc = MagicMock(return_value={"items": [], "total": 0})


def test_staged_search_filters_and_count_share_one_query():
    """Static contract only; PostgreSQL execution remains unverified."""
    release = Path(__file__).resolve().parents[2] / "docs/sql/future_skills_release"
    sql = (release / "06b_admin_reads.sql").read_text().lower()
    search = sql.split("create function public.fsc_work_review_search(", 1)[1].split(
        "create function public.fsc_work_review_detail(", 1
    )[0]
    assert "p_grade integer default null" in search
    assert "p_submitted_from date default null" in search
    assert "p_submitted_to date default null" in search
    assert "s.submission_grade = p_grade" in search
    assert "select count(*) from filtered" in search
    assert "into v_items, v_total from page" in search
    assert "fsc_work_review_search(uuid,text,text,text,uuid,integer,integer,integer,date,date)" in search


def test_review_search_forwards_grade_dates_and_page():
    store = Store()
    assert store.review_records(
        ADMIN, grade=8, submitted_from="2026-11-01", submitted_to="2026-11-30",
        limit=25, offset=50,
    ) == {"items": [], "total": 0, "limit": 25, "offset": 50}
    assert store._rpc.call_args.args == ("fsc_work_review_search", {
        "p_reviewer_id": ADMIN, "p_status": "pending", "p_track": None,
        "p_challenge_key": None, "p_student_id": None, "p_grade": 8,
        "p_submitted_from": "2026-11-01", "p_submitted_to": "2026-11-30",
        "p_limit": 25, "p_offset": 50,
    })


@pytest.mark.parametrize("filters", [
    {"grade": 4}, {"grade": True}, {"submitted_from": "01-11-2026"},
    {"submitted_to": "2026-02-30"},
    {"submitted_from": "2026-12-01", "submitted_to": "2026-11-01"},
])
def test_invalid_grade_and_date_filters_fail_before_rpc(filters):
    store = Store()
    with pytest.raises(ValueError):
        store.review_records(ADMIN, **filters)
    store._rpc.assert_not_called()
