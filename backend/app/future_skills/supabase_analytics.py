"""Privacy-limited persistent analytics and audit read adapters.

The calling API must authenticate an administrator and bind ``actor`` to that
administrator's profile ID.  The RPCs aggregate in PostgreSQL; this module
never downloads student-level rows or substitutes volatile fixture data.
"""

from datetime import datetime, timedelta

from app.future_skills.supabase_drafts import StorageUnavailable, _identity


TRACKS = frozenset((
    "tech_ai", "creativity", "communication", "enterprise", "analysis",
    "collaboration",
))
GRADES = frozenset(str(grade) for grade in range(5, 13))
RATE_KEYS = frozenset((
    "assessment_completion", "challenge_participation", "submission",
    "review_completion",
))
COUNT_KEYS = frozenset((
    "eligible_students", "assessed_students", "challenge_starters",
    "submitters", "reviewed_submitters", "submissions", "reviewed_submissions",
))
AUDIT_ACTIONS = frozenset((
    "challenge_created", "challenge_saved", "challenge_published",
    "challenge_retired", "rubric_created", "rubric_saved", "rubric_published", "rubric_retired",
    "submission_reviewed",
))
ENTITY_TYPES = frozenset(("challenge", "rubric", "submission"))


def _integer(value, *, minimum=0, maximum=None):
    if type(value) is not int or value < minimum or (maximum is not None and value > maximum):
        raise ValueError("Invalid analytics request")
    return value


def _timestamp(value):
    if not isinstance(value, str):
        raise ValueError("Invalid timestamp")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if parsed.tzinfo is None or parsed.utcoffset() is None:
            raise ValueError
    except ValueError:
        raise ValueError("Invalid timestamp") from None
    return parsed


def _rate(value):
    if not isinstance(value, dict) or set(value) != {"numerator", "denominator", "percent"}:
        raise ValueError("Invalid rate")
    numerator = _integer(value["numerator"])
    denominator = _integer(value["denominator"])
    percent = value["percent"]
    if denominator == 0:
        if numerator != 0 or percent is not None:
            raise ValueError("A zero denominator must have a null percentage")
    elif (type(percent) not in (int, float) or isinstance(percent, bool)
          or not 0 <= percent <= 100 or numerator > denominator
          or abs(percent - round(numerator * 100 / denominator, 1)) > 0.05):
        raise ValueError("Invalid percentage or denominator")
    return {"numerator": numerator, "denominator": denominator, "percent": percent}


def _participation(value):
    if not isinstance(value, dict) or set(value) != {
        "eligible_students", "assessed_students", "challenge_starters", "submitters",
        "assessment_completion", "challenge_participation", "submission",
    }:
        raise ValueError("Invalid participation breakdown")
    return {
        "eligible_students": _integer(value["eligible_students"]),
        "assessed_students": _integer(value["assessed_students"]),
        "challenge_starters": _integer(value["challenge_starters"]),
        "submitters": _integer(value["submitters"]),
        "assessment_completion": _rate(value["assessment_completion"]),
        "challenge_participation": _rate(value["challenge_participation"]),
        "submission": _rate(value["submission"]),
    }


def _trend_bucket(value):
    if not isinstance(value, dict) or set(value) != {"start", "end", "counts", "rates"}:
        raise ValueError("Invalid trend bucket")
    _timestamp(value["start"])
    _timestamp(value["end"])
    if not isinstance(value["counts"], dict) or set(value["counts"]) != COUNT_KEYS:
        raise ValueError("Invalid trend counts")
    if not isinstance(value["rates"], dict) or set(value["rates"]) != RATE_KEYS:
        raise ValueError("Invalid trend rates")
    return {
        "start": value["start"], "end": value["end"],
        "counts": {key: _integer(item) for key, item in value["counts"].items()},
        "rates": {key: _rate(item) for key, item in value["rates"].items()},
    }


def _metric_snapshot(result):
    try:
        if not isinstance(result, dict) or set(result) != {
            "generated_at", "window", "counts", "rates", "grades", "tracks", "trends",
        }:
            raise ValueError
        window = result["window"]
        if not isinstance(window, dict) or set(window) != {"days", "start", "end"}:
            raise ValueError
        _integer(window["days"], minimum=1, maximum=365)
        window_start = _timestamp(window["start"])
        window_end = _timestamp(window["end"])
        if window_end - window_start != timedelta(days=window["days"]):
            raise ValueError
        _timestamp(result["generated_at"])
        if not isinstance(result["counts"], dict) or set(result["counts"]) != COUNT_KEYS:
            raise ValueError
        counts = {key: _integer(value) for key, value in result["counts"].items()}
        if not isinstance(result["rates"], dict) or set(result["rates"]) != RATE_KEYS:
            raise ValueError
        rates = {key: _rate(value) for key, value in result["rates"].items()}
        if not isinstance(result["grades"], dict) or set(result["grades"]) != GRADES:
            raise ValueError
        grades = {grade: _participation(values) for grade, values in result["grades"].items()}
        if not isinstance(result["tracks"], dict) or not set(result["tracks"]).issubset(TRACKS):
            raise ValueError
        tracks = {}
        for track, values in result["tracks"].items():
            if not isinstance(values, dict) or set(values) != {
                "starters", "submitters", "reviewed_submitters", "review_rate",
            }:
                raise ValueError
            tracks[track] = {
                "starters": _integer(values["starters"]),
                "submitters": _integer(values["submitters"]),
                "reviewed_submitters": _integer(values["reviewed_submitters"]),
                "review_rate": _rate(values["review_rate"]),
            }
        if not isinstance(result["trends"], list) or len(result["trends"]) > 365:
            raise ValueError
        trends = [_trend_bucket(value) for value in result["trends"]]
        previous_end = window_start
        for trend in trends:
            start = _timestamp(trend["start"])
            end = _timestamp(trend["end"])
            if start < previous_end or start >= end or end > window_end:
                raise ValueError
            previous_end = end
    except (KeyError, TypeError, ValueError):
        raise StorageUnavailable("Future Skills storage returned an invalid analytics response") from None
    return {
        "generated_at": result["generated_at"], "window": window,
        "counts": counts, "rates": rates, "grades": grades, "tracks": tracks,
        "trends": trends, "privacy": "aggregate_only",
        "storage": "supabase",
    }


def _audit_page(result):
    try:
        if not isinstance(result, dict) or set(result) != {"items", "next_cursor"}:
            raise ValueError
        if not isinstance(result["items"], list) or len(result["items"]) > 100:
            raise ValueError
        items = []
        for item in result["items"]:
            if not isinstance(item, dict) or set(item) != {
                "id", "action", "entity_type", "entity_key", "entity_version", "created_at",
                "actor",
            }:
                raise ValueError
            if (not isinstance(item["id"], str) or not item["id"]
                    or item["action"] not in AUDIT_ACTIONS
                    or item["entity_type"] not in ENTITY_TYPES
                    or not isinstance(item["entity_key"], str) or not item["entity_key"]
                    or len(item["entity_key"]) > 128):
                raise ValueError
            version = item["entity_version"]
            if version is not None:
                _integer(version, minimum=1)
            _timestamp(item["created_at"])
            actor = item["actor"]
            if (not isinstance(actor, dict) or set(actor) != {"id", "display_name"}
                    or not isinstance(actor["id"], str) or not actor["id"]
                    or not isinstance(actor["display_name"], str)
                    or not actor["display_name"].strip() or len(actor["display_name"]) > 128):
                raise ValueError
            items.append(dict(item))
        cursor = result["next_cursor"]
        if cursor is not None and (not isinstance(cursor, str) or not cursor or len(cursor) > 256):
            raise ValueError
    except (KeyError, TypeError, ValueError):
        raise StorageUnavailable("Future Skills storage returned an invalid audit response") from None
    return {"items": items, "next_cursor": result["next_cursor"],
            "privacy": "trusted_actor_no_student_content", "storage": "supabase"}


class SupabaseAnalyticsMixin:
    """Read-only RPC methods for an authenticated Admin API."""

    def _require_analytics(self):
        if not getattr(self, "analytics_enabled", False):
            raise StorageUnavailable("Future Skills analytics storage is not configured")

    def analytics(self, actor, window_days=30):
        self._require_analytics()
        result = self._rpc("fsc_admin_analytics_read", {
            "p_actor": _identity(actor),
            "p_window_days": _integer(window_days, minimum=1, maximum=365),
        })
        snapshot = _metric_snapshot(result)
        if snapshot["window"]["days"] != window_days:
            raise StorageUnavailable("Future Skills storage returned an invalid analytics response")
        return snapshot

    def audit_readback(self, actor, limit=50, before=None):
        self._require_analytics()
        limit = _integer(limit, minimum=1, maximum=100)
        if before is not None and (not isinstance(before, str) or not before or len(before) > 256):
            raise ValueError("Invalid audit cursor")
        result = self._rpc("fsc_admin_audit_read", {
            "p_actor": _identity(actor), "p_limit": limit, "p_before": before,
        })
        return _audit_page(result)
