"""Offline RPC contract tests. These tests do not execute SQL or Supabase."""

from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable

ADMIN = "4a4ac71c-4a6f-484c-af5f-157194868a81"


class AnalyticsStore(SupabaseAssessmentStore):
    def __init__(self, client, *, enabled=True):
        super().__init__(
            client, work_enabled=True, admin_drafts_enabled=True, analytics_enabled=enabled
        )


def participation(eligible=20, assessed=10, starters=8, submitters=4):
    return {
        "eligible_students": eligible, "assessed_students": assessed,
        "challenge_starters": starters, "submitters": submitters,
        "assessment_completion": {
            "numerator": assessed, "denominator": eligible,
            "percent": None if eligible == 0 else round(assessed * 100 / eligible, 1),
        },
        "challenge_participation": {
            "numerator": starters, "denominator": assessed,
            "percent": None if assessed == 0 else round(starters * 100 / assessed, 1),
        },
        "submission": {
            "numerator": submitters, "denominator": starters,
            "percent": None if starters == 0 else round(submitters * 100 / starters, 1),
        },
    }


def snapshot():
    return {
        "generated_at": "2026-12-03T10:00:00Z",
        "window": {"days": 30, "start": "2026-11-03T10:00:00Z", "end": "2026-12-03T10:00:00Z"},
        "counts": {
            "eligible_students": 20, "assessed_students": 10, "challenge_starters": 8,
            "submitters": 4, "reviewed_submitters": 2, "submissions": 5,
            "reviewed_submissions": 2,
        },
        "rates": {
            "assessment_completion": {"numerator": 10, "denominator": 20, "percent": 50.0},
            "challenge_participation": {"numerator": 8, "denominator": 10, "percent": 80.0},
            "submission": {"numerator": 4, "denominator": 8, "percent": 50.0},
            "review_completion": {"numerator": 2, "denominator": 5, "percent": 40.0},
        },
        "grades": {str(grade): participation() if grade == 8 else participation(0, 0, 0, 0)
                   for grade in range(5, 13)},
        "tracks": {"tech_ai": {
            "starters": 3, "submitters": 2, "reviewed_submitters": 1,
            "review_rate": {"numerator": 1, "denominator": 2, "percent": 50.0},
        }},
        "trends": [{
            "start": "2026-11-03T10:00:00Z", "end": "2026-11-10T10:00:00Z",
            "counts": {
                "eligible_students": 20, "assessed_students": 4, "challenge_starters": 3,
                "submitters": 2, "reviewed_submitters": 1, "submissions": 2,
                "reviewed_submissions": 1,
            },
            "rates": {
                "assessment_completion": {"numerator": 4, "denominator": 20, "percent": 20.0},
                "challenge_participation": {"numerator": 3, "denominator": 4, "percent": 75.0},
                "submission": {"numerator": 2, "denominator": 3, "percent": 66.7},
                "review_completion": {"numerator": 1, "denominator": 2, "percent": 50.0},
            },
        }],
    }


def test_metrics_use_actor_bound_rpc_and_preserve_denominators():
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data=snapshot())
    result = AnalyticsStore(client).analytics(ADMIN, 30)
    assert result["rates"]["review_completion"] == {
        "numerator": 2, "denominator": 5, "percent": 40.0,
    }
    assert result["privacy"] == "aggregate_only"
    assert result["grades"]["8"]["challenge_participation"] == {
        "numerator": 8, "denominator": 10, "percent": 80.0,
    }
    assert result["trends"][0]["rates"]["submission"]["denominator"] == 3
    client.rpc.assert_called_once_with("fsc_admin_analytics_read", {
        "p_actor": ADMIN, "p_window_days": 30,
    })


def test_zero_denominator_is_explicit_not_synthetic_success():
    payload = snapshot()
    payload["rates"]["review_completion"] = {"numerator": 0, "denominator": 0, "percent": None}
    payload["tracks"] = {}
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data=payload)
    assert AnalyticsStore(client).analytics(ADMIN)["rates"]["review_completion"]["percent"] is None


def test_rpc_requires_exact_expanded_sql_response_shape():
    """This is the exact JSON contract the fsc_admin_analytics_read SQL must emit."""
    payload = snapshot()
    assert set(payload) == {
        "generated_at", "window", "counts", "rates", "grades", "tracks", "trends",
    }
    assert set(payload["grades"]) == {str(grade) for grade in range(5, 13)}
    assert set(payload["grades"]["5"]) == {
        "eligible_students", "assessed_students", "challenge_starters", "submitters",
        "assessment_completion", "challenge_participation", "submission",
    }
    assert set(payload["trends"][0]) == {"start", "end", "counts", "rates"}


@pytest.mark.parametrize("field", ["grades", "trends"])
def test_legacy_sql_shape_fails_closed_when_required_analytics_are_missing(field):
    payload = snapshot()
    payload.pop(field)
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data=payload)
    with pytest.raises(StorageUnavailable):
        AnalyticsStore(client).analytics(ADMIN)


def test_response_window_must_match_request_and_duration():
    client = MagicMock()
    payload = snapshot()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data=payload)
    with pytest.raises(StorageUnavailable):
        AnalyticsStore(client).analytics(ADMIN, 7)

    payload["window"]["end"] = "2026-12-03T10:00:01Z"
    with pytest.raises(StorageUnavailable):
        AnalyticsStore(client).analytics(ADMIN, 30)


def test_trend_boundaries_compare_instants_and_allow_adjacent_buckets():
    payload = snapshot()
    first = payload["trends"][0]
    first["start"] = "2026-11-03T15:30:00+05:30"
    first["end"] = "2026-11-10T15:30:00+05:30"
    second = {**first, "start": "2026-11-10T10:00:00Z",
              "end": "2026-12-03T10:00:00Z"}
    payload["trends"].append(second)
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data=payload)
    assert len(AnalyticsStore(client).analytics(ADMIN)["trends"]) == 2


@pytest.mark.parametrize("mutate", [
    lambda value: value["window"].update(start=value["window"]["end"]),
    lambda value: value["window"].update(start="2026-11-03T10:00:00"),
    lambda value: value["trends"][0].update(start="2026-11-03T09:59:59Z"),
    lambda value: value["trends"][0].update(end="2026-12-03T10:00:01Z"),
    lambda value: value["trends"].append({
        **value["trends"][0], "start": "2026-11-10T09:59:59Z",
        "end": "2026-11-11T10:00:00Z",
    }),
])
def test_invalid_window_and_trend_boundaries_fail_closed(mutate):
    payload = snapshot()
    mutate(payload)
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data=payload)
    with pytest.raises(StorageUnavailable):
        AnalyticsStore(client).analytics(ADMIN)


@pytest.mark.parametrize("mutate", [
    lambda value: value["rates"]["submission"].update(percent=99),
    lambda value: value.update(student_ids=["private"]),
    lambda value: value["tracks"].update(unknown=value["tracks"]["tech_ai"]),
])
def test_invalid_or_privacy_expanding_metrics_fail_closed(mutate):
    payload = snapshot()
    mutate(payload)
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data=payload)
    with pytest.raises(StorageUnavailable):
        AnalyticsStore(client).analytics(ADMIN)


def test_audit_readback_is_limited_and_contains_no_student_content():
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data={
        "items": [{
            "id": "event-1", "action": "challenge_published", "entity_type": "challenge",
            "entity_key": "AI01", "entity_version": 2, "created_at": "2026-12-03T10:00:00Z",
            "actor": {"id": ADMIN, "display_name": "Program Admin"},
        }],
        "next_cursor": "cursor-2",
    })
    result = AnalyticsStore(client).audit_readback(ADMIN, 25, "cursor-1")
    assert set(result["items"][0]) == {
        "id", "action", "entity_type", "entity_key", "entity_version", "created_at", "actor",
    }
    assert result["items"][0]["actor"] == {"id": ADMIN, "display_name": "Program Admin"}
    assert result["privacy"] == "trusted_actor_no_student_content"
    client.rpc.assert_called_once_with("fsc_admin_audit_read", {
        "p_actor": ADMIN, "p_limit": 25, "p_before": "cursor-1",
    })


def test_staged_audit_readback_preserves_reviewer_and_pinned_version():
    """Source contract only; no database executes these statements."""
    path = Path(__file__).resolve().parents[2] / "docs/sql/future_skills_release/06b_admin_reads.sql"
    sql = path.read_text().lower().split("create function public.fsc_admin_audit_read(", 1)[1]
    assert "a.submission_id::text, w.challenge_version, a.created_at, a.actor_id" in sql
    assert "w.id = s.workspace_id and w.student_id = s.student_id" in sql
    assert "'actor', jsonb_build_object('id', actor_id, 'display_name', actor_id::text)" in sql
    assert "kind || '_retired'" in sql


def test_audit_accepts_rubric_retirement_with_trusted_actor_id():
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data={
        "items": [{
            "id": "lifecycle:1", "action": "rubric_retired", "entity_type": "rubric",
            "entity_key": "tech_ai", "entity_version": 1,
            "created_at": "2026-12-03T10:00:00Z",
            "actor": {"id": ADMIN, "display_name": ADMIN},
        }],
        "next_cursor": None,
    })
    item = AnalyticsStore(client).audit_readback(ADMIN)["items"][0]
    assert item["action"] == "rubric_retired"
    assert item["actor"]["id"] == ADMIN


def test_audit_rejects_payloads_with_actor_or_student_details():
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data={
        "items": [{
            "id": "event-1", "action": "submission_reviewed", "entity_type": "submission",
            "entity_key": "submission-1", "entity_version": None,
            "created_at": "2026-12-03T10:00:00Z", "student_id": "private",
            "actor": {"id": ADMIN, "display_name": "Program Admin"},
        }],
        "next_cursor": None,
    })
    with pytest.raises(StorageUnavailable):
        AnalyticsStore(client).audit_readback(ADMIN)


def test_audit_requires_database_trusted_actor_shape():
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data={
        "items": [{
            "id": "event-1", "action": "challenge_saved", "entity_type": "challenge",
            "entity_key": "AI01", "entity_version": 2, "created_at": "2026-12-03T10:00:00Z",
        }],
        "next_cursor": None,
    })
    with pytest.raises(StorageUnavailable):
        AnalyticsStore(client).audit_readback(ADMIN)


def test_feature_is_disabled_by_default_and_validates_before_rpc():
    client = MagicMock()
    with pytest.raises(StorageUnavailable):
        AnalyticsStore(client, enabled=False).analytics(ADMIN)
    with pytest.raises(ValueError):
        AnalyticsStore(client).analytics(ADMIN, 0)
    with pytest.raises(ValueError):
        AnalyticsStore(client).audit_readback(ADMIN, 101)
    client.rpc.assert_not_called()


@pytest.mark.parametrize(("grade", "valid"), [
    (None, False), ("", False), ("Grade", False), ("abc8", False),
    ("Grade 8 extra", False), ("999999999999999999999", False),
    ("4", False), ("Grade 13", False), ("5", True), ("12", True),
    ("Grade 8", True), ("grade 10", True), (" Grade 12 ", True),
])
def test_grade_format_and_guarded_cast_are_static_contracts(grade, valid):
    """Offline format model and source inspection, not PostgreSQL execution."""
    import re

    pattern = re.compile(r"(?:Grade\s*)?(?:[5-9]|1[0-2])", re.IGNORECASE)
    assert (grade is not None and pattern.fullmatch(grade.strip()) is not None) == valid
    path = Path(__file__).resolve().parents[2] / "docs/sql/future_skills_release/06b_admin_reads.sql"
    sql = path.read_text().lower().split("create function public.fsc_analytics_interval(", 1)[1]
    sql = sql.split("$$;", 1)[0]
    assert "and case" in sql
    assert "when btrim(p.grade::text) ~*" in sql
    assert "then p_grade is null" in sql
    assert "::integer = p_grade" in sql
    assert "else false" in sql


def test_interval_event_windows_and_version_binding_are_static_contracts():
    """Inspect source only: this does not execute SQL or evaluate event results."""
    path = Path(__file__).resolve().parents[2] / "docs/sql/future_skills_release/06b_admin_reads.sql"
    source = path.read_text().lower()
    interval = source.split("create function public.fsc_analytics_interval(", 1)[1]
    interval = interval.split("$$;", 1)[0]
    for timestamp in ("a.completed_at", "w.created_at", "s.submitted_at", "r.reviewed_at"):
        assert f"{timestamp} >= p_start" in interval
        assert f"{timestamp} < p_end" in interval
    reviewed = interval.split("), reviewed as (", 1)[1].split("), totals as (", 1)[0]
    assert "s.submitted_at" not in reviewed
    assert "w.created_at" not in reviewed
    assert "count(distinct student_id) from started" in interval
    assert "join started w on w.id = s.workspace_id" in interval
    assert "(select count(*) from submitted) as submissions" in interval
    assert "cv.challenge_key = w.challenge_key and cv.version = w.challenge_version" in source


def test_daily_trend_contract_supports_full_window():
    """Adapter validation and static SQL inspection; no SQL is executed."""
    from datetime import datetime, timedelta, timezone

    payload = snapshot()
    start = datetime(2025, 12, 3, 10, tzinfo=timezone.utc)
    end = start + timedelta(days=365)
    payload["window"] = {"days": 365, "start": start.isoformat(), "end": end.isoformat()}
    payload["generated_at"] = end.isoformat()
    template = payload["trends"][0]
    payload["trends"] = [
        {**template, "start": (start + timedelta(days=day)).isoformat(),
         "end": (start + timedelta(days=day + 1)).isoformat()}
        for day in range(365)
    ]
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data=payload)
    assert len(AnalyticsStore(client).analytics(ADMIN, 365)["trends"]) == 365
    path = Path(__file__).resolve().parents[2] / "docs/sql/future_skills_release/06b_admin_reads.sql"
    assert "v_bucket_start + interval '24 hours'" in path.read_text().lower()
