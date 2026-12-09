"""Supabase assessment-draft persistence used by the assessment store.

The caller must authenticate and authorize the student before calling this
module. The service-role client bypasses RLS. This class is not a complete
Future Skills store and must not be selected directly as the route dependency.
"""
from uuid import UUID

from fastapi import HTTPException

from app.future_skills.engine.compass import ASSESSMENT
from app.future_skills.service import validate_draft


class StorageUnavailable(HTTPException):
    """Storage failed; never fall back to an in-memory fixture."""

    def __init__(self, detail):
        super().__init__(status_code=503, detail=detail)


def _identity(student_id):
    try:
        return str(UUID(str(student_id)))
    except (ValueError, TypeError, AttributeError):
        raise ValueError("An authenticated profile UUID is required") from None


def _data(response):
    data = getattr(response, "data", None)
    if not isinstance(data, list):
        raise StorageUnavailable("Future Skills storage returned an invalid response")
    return data


class SupabaseAssessmentDrafts:
    """One-row compare-and-swap draft adapter for the proposed schema.

    Requires a unique index on (student_id, questionnaire_version) for rows
    with status='draft'. The conditional update is one atomic database request.
    """

    def __init__(self, client):
        self.client = client

    def _rows(self, student_id):
        try:
            return _data(
                self.client.table("future_skills_assessments")
                .select("answers,revision,questionnaire_version")
                .eq("student_id", student_id)
                .eq("questionnaire_version", ASSESSMENT["version"])
                .eq("status", "draft")
                .execute()
            )
        except StorageUnavailable:
            raise
        except Exception:
            raise StorageUnavailable("Future Skills storage is unavailable") from None

    def read_draft(self, student_id):
        rows = self._rows(_identity(student_id))
        if len(rows) > 1:
            raise StorageUnavailable("Future Skills draft uniqueness is violated")
        return rows[0] if rows else None

    def save_draft(self, student_id, answers, expected_revision):
        student_id = _identity(student_id)
        validate_draft(answers)
        if type(expected_revision) is not int or expected_revision < 0:
            raise ValueError("A non-negative draft revision is required")

        if expected_revision == 0:
            try:
                result = _data(
                    self.client.table("future_skills_assessments")
                    .insert({
                        "student_id": student_id,
                        "questionnaire_version": ASSESSMENT["version"],
                        "status": "draft",
                        "answers": answers,
                        "revision": 1,
                    }).execute()
                )
            except StorageUnavailable:
                raise
            except Exception as exc:
                # Only a unique violation can mean a concurrent create or retry.
                if getattr(exc, "code", None) != "23505":
                    raise StorageUnavailable("Future Skills storage is unavailable") from None
                result = []
        else:
            try:
                result = _data(
                    self.client.table("future_skills_assessments")
                    .update({"answers": answers, "revision": expected_revision + 1})
                    .eq("student_id", student_id)
                    .eq("questionnaire_version", ASSESSMENT["version"])
                    .eq("status", "draft")
                    .eq("revision", expected_revision)
                    .execute()
                )
            except StorageUnavailable:
                raise
            except Exception:
                raise StorageUnavailable("Future Skills storage is unavailable") from None

        if len(result) > 1:
            raise StorageUnavailable("Future Skills draft uniqueness is violated")
        if result:
            return {
                "answers": result[0]["answers"],
                "revision": result[0]["revision"],
                "questionnaire_version": result[0]["questionnaire_version"],
            }
        existing = self.read_draft(student_id)
        if (existing and existing["revision"] == expected_revision + 1
                and existing["answers"] == answers):
            return existing
        raise RuntimeError("Draft changed; reload before saving")
