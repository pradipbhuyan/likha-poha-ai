"""Workspace RPC adapter. Authorization must be performed by the calling routes.

Each RPC is one database transaction. Never substitute fixture state on failure.
"""
from datetime import date

from app.future_skills.supabase_drafts import StorageUnavailable, _identity


_REVIEW_STATUSES = {"pending", "reviewed", "all"}
_TRACKS = {
    "tech_ai", "creativity", "communication", "enterprise", "analysis",
    "collaboration",
}


def _grade(grade):
    if type(grade) is not int or not 5 <= grade <= 12:
        raise ValueError("Grade must be between 5 and 12")
    return grade


def _key(key):
    if not isinstance(key, str) or not 1 <= len(key) <= 64:
        raise ValueError("Invalid challenge key")
    return key


def _revision(revision):
    if type(revision) is not int or revision < 0:
        raise ValueError("A non-negative revision is required")
    return revision


def _optional_text(value, name, maximum):
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise ValueError(f"Invalid {name}")
    return value.strip()


def _optional_date(value, name):
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"Invalid {name}")
    try:
        parsed = date.fromisoformat(value)
    except ValueError as exc:
        raise ValueError(f"Invalid {name}") from exc
    if parsed.isoformat() != value:
        raise ValueError(f"Invalid {name}")
    return value


def _review_submission(item):
    """Validate the immutable snapshots required to perform a fair review."""
    if not isinstance(item, dict):
        raise StorageUnavailable("Future Skills storage returned an invalid response")
    submission = item.get("submission")
    if not isinstance(submission, dict):
        raise StorageUnavailable("Future Skills storage returned an invalid response")
    try:
        _identity(submission.get("id"))
    except ValueError as exc:
        raise StorageUnavailable("Future Skills storage returned an invalid response") from exc
    challenge, rubric = submission.get("challenge"), submission.get("rubric")
    criteria = rubric.get("criteria") if isinstance(rubric, dict) else None
    if (not isinstance(challenge, dict) or not isinstance(challenge.get("id"), str)
            or type(challenge.get("version")) is not int or challenge["version"] < 1
            or not isinstance(rubric, dict)
            or not isinstance(rubric.get("id"), str)
            or type(rubric.get("version")) is not int or rubric["version"] < 1
            or not isinstance(criteria, list) or not criteria):
        raise StorageUnavailable("Future Skills storage returned an invalid response")
    for criterion in criteria:
        if (not isinstance(criterion, dict) or not isinstance(criterion.get("label"), str)
                or not criterion["label"].strip() or type(criterion.get("weight")) is not int
                or criterion["weight"] < 1):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
    return item


class SupabaseWorkMixin:
    """RPC methods; the authenticated API is the identity trust boundary."""

    work_storage = "supabase"

    def _require_work(self):
        if not getattr(self, "work_enabled", False):
            raise StorageUnavailable("Future Skills work storage is not configured")

    def studio_snapshot(self):
        self._require_work()
        return {"storage": "supabase", "capabilities": ["review"]}

    def workspace(self, student_id, challenge_key, grade, version=None):
        self._require_work()
        if version is not None and (type(version) is not int or version < 1):
            raise ValueError("Invalid challenge version")
        return self._rpc("fsc_work_read", {
            "p_student_id": _identity(student_id),
            "p_challenge_key": _key(challenge_key),
            "p_grade": _grade(grade),
            "p_version": version,
        })

    def save_work(self, student_id, challenge_key, grade, artifact, expected_revision, version=None):
        self._require_work()
        if not isinstance(artifact, str) or len(artifact) > 20000:
            raise ValueError("Work must be text of at most 20000 characters")
        params = {
            "p_student_id": _identity(student_id),
            "p_challenge_key": _key(challenge_key),
            "p_grade": _grade(grade),
            "p_artifact": artifact,
            "p_revision": _revision(expected_revision),
        }
        if version is not None:
            if type(version) is not int or version < 1:
                raise ValueError("Invalid challenge version")
            params["p_version"] = version
        return self._rpc("fsc_work_save", params)

    def submit_work(self, student_id, challenge_key, grade, expected_revision, request_id, version=None):
        self._require_work()
        if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
            raise ValueError("A submission request ID is required")
        params = {
            "p_student_id": _identity(student_id),
            "p_challenge_key": _key(challenge_key),
            "p_grade": _grade(grade),
            "p_revision": _revision(expected_revision),
            "p_request_id": request_id,
        }
        if version is not None:
            if type(version) is not int or version < 1:
                raise ValueError("Invalid challenge version")
            params["p_version"] = version
        return self._rpc("fsc_work_submit", params)

    def passport(self, student_id):
        self._require_work()
        result = self._rpc("fsc_work_passport", {"p_student_id": _identity(student_id)})
        work = result.get("work")
        if not isinstance(work, dict):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        tracks = {key: {"started": 0, "submitted": 0, "reviewed": 0} for key in (
            "tech_ai", "creativity", "communication", "enterprise", "analysis", "collaboration"
        )}
        evidence = []
        progress = {}
        for key, workspace in work.items():
            if not isinstance(workspace, dict) or not isinstance(workspace.get("challenge"), dict):
                raise StorageUnavailable("Future Skills storage returned an invalid response")
            track = workspace["challenge"].get("track")
            attempts = workspace.get("attempts")
            if not isinstance(track, str) or track not in tracks or not isinstance(attempts, list):
                raise StorageUnavailable("Future Skills storage returned an invalid response")
            challenge_id = workspace["challenge"].get("id")
            version = workspace["challenge"].get("version")
            if (not isinstance(challenge_id, str) or not challenge_id
                    or type(version) is not int or version < 1):
                raise StorageUnavailable("Future Skills storage returned an invalid response")
            counts = progress.setdefault(challenge_id, {
                "started": True, "submitted": False, "reviewed": False,
                "track": track, "version": version,
            })
            if version > counts["version"]:
                counts["track"], counts["version"] = track, version
            counts["submitted"] |= bool(attempts)
            has_review = False
            for attempt in attempts:
                if not isinstance(attempt, dict) or attempt.get("status") not in ("submitted", "reviewed"):
                    raise StorageUnavailable("Future Skills storage returned an invalid response")
                if attempt["status"] != "reviewed":
                    continue
                has_review = True
                feedback = attempt.get("feedback")
                if not isinstance(feedback, dict) or feedback.get("type") != "human_review" or feedback.get("formal") is not True or not isinstance(feedback.get("criteria"), list):
                    raise StorageUnavailable("Future Skills storage returned an invalid response")
                for criterion in feedback["criteria"]:
                    if isinstance(criterion, dict) and criterion.get("status") == "Assessed" and isinstance(criterion.get("evidence"), str) and criterion["evidence"].strip():
                        evidence.append({"challenge_id": challenge_id, "submission_id": attempt.get("id"),
                                         "track": track, "criterion": criterion.get("label"),
                                         "evidence": criterion["evidence"]})
            counts["reviewed"] |= has_review
        for counts in progress.values():
            for name in ("started", "submitted", "reviewed"):
                tracks[counts["track"]][name] += int(counts[name])
        return {**result, "track_progress": tracks, "reviewed_evidence": evidence}

    def review_queue(self, actor):
        self._require_work()
        result = self._rpc("fsc_work_review_queue", {"p_reviewer_id": _identity(actor)})
        if not isinstance(result.get("items"), list):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return result["items"]

    def review_records(self, actor, status="pending", track=None, challenge_key=None,
                       student_id=None, limit=25, offset=0, grade=None,
                       submitted_from=None, submitted_to=None):
        """Search pending and historical reviews using immutable submission snapshots.

        This is intentionally a separate RPC from the legacy pending-only queue so a
        deployment cannot silently treat an old response as durable review history.
        """
        self._require_work()
        if status not in _REVIEW_STATUSES:
            raise ValueError("Invalid review status")
        if track is not None and track not in _TRACKS:
            raise ValueError("Invalid Future Skills track")
        challenge_key = _optional_text(challenge_key, "challenge key", 64)
        student_id = _identity(student_id) if student_id is not None else None
        if grade is not None:
            grade = _grade(grade)
        submitted_from = _optional_date(submitted_from, "submitted-from date")
        submitted_to = _optional_date(submitted_to, "submitted-to date")
        if submitted_from and submitted_to and submitted_from > submitted_to:
            raise ValueError("Submitted-from date must not be after submitted-to date")
        if type(limit) is not int or not 1 <= limit <= 100:
            raise ValueError("Review page size must be between 1 and 100")
        if type(offset) is not int or offset < 0:
            raise ValueError("Review offset must be non-negative")
        params = {
            "p_reviewer_id": _identity(actor),
            "p_status": status,
            "p_track": track,
            "p_challenge_key": challenge_key,
            "p_student_id": student_id,
            "p_limit": limit,
            "p_offset": offset,
        }
        if grade is not None or submitted_from is not None or submitted_to is not None:
            params.update({
                "p_grade": grade,
                "p_submitted_from": submitted_from,
                "p_submitted_to": submitted_to,
            })
        result = self._rpc("fsc_work_review_search", params)
        items = result.get("items") if isinstance(result, dict) else None
        total = result.get("total") if isinstance(result, dict) else None
        if (not isinstance(items, list) or type(total) is not int or total < 0
                or total < len(items)):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        for item in items:
            _review_submission(item)
            if item.get("status") not in ("pending", "reviewed"):
                raise StorageUnavailable("Future Skills storage returned an invalid response")
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    def review_detail(self, actor, submission_id):
        """Read one submission and its append-only review history."""
        self._require_work()
        result = self._rpc("fsc_work_review_detail", {
            "p_reviewer_id": _identity(actor),
            "p_submission_id": _identity(submission_id),
        })
        _review_submission(result)
        history = result.get("history")
        if not isinstance(history, list):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        for entry in history:
            if (not isinstance(entry, dict) or not isinstance(entry.get("criteria"), list)
                    or not isinstance(entry.get("feedback"), str)
                    or not isinstance(entry.get("reviewed_at"), str)):
                raise StorageUnavailable("Future Skills storage returned an invalid response")
        return result

    def review_submission(self, actor, submission_id, criteria, feedback):
        self._require_work()
        if not isinstance(criteria, list) or not isinstance(feedback, str) or len(feedback) > 5000:
            raise ValueError("Invalid review")
        return self._rpc("fsc_work_review", {
            "p_reviewer_id": _identity(actor),
            "p_submission_id": _identity(submission_id),
            "p_criteria": criteria,
            "p_feedback": feedback,
        })
