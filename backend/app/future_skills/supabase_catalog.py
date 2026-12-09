"""Read-only published challenge catalog for the assessment slice."""
from copy import deepcopy

from app.future_skills.supabase_drafts import StorageUnavailable

STUDENT_FIELDS = (
    "id", "version", "title", "track", "secondary_categories", "grade_min", "grade_max",
    "level", "estimated_minutes", "scenario", "deliverable", "student_steps",
    "success_criteria", "rubric_id",
)
TRACKS = {"tech_ai", "analysis", "communication", "creativity", "enterprise", "collaboration"}


def _text_list(value):
    return isinstance(value, list) and all(isinstance(item, str) and item for item in value)


def published_challenges(client, grade, *, objective_enabled=False):
    """Read a grade-filtered catalog; never substitute package or fixture data."""
    if type(grade) is not int or not 5 <= grade <= 12:
        raise ValueError("Grade must be between 5 and 12")
    try:
        response = (
            client.table("future_skills_challenge_versions")
            .select("challenge_key,version,status,grade_min,grade_max,rubric_id,rubric_version,content,"
                    "future_skills_challenge_editorial!inner(active)")
            .eq("status", "published")
            .eq("future_skills_challenge_editorial.active", True)
            .lte("grade_min", grade)
            .gte("grade_max", grade)
            .execute()
        )
        rows = response.data
    except Exception:
        raise StorageUnavailable("Future Skills catalog is unavailable") from None
    if not isinstance(rows, list):
        raise StorageUnavailable("Future Skills catalog returned an invalid response")
    items = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            raise StorageUnavailable("Future Skills catalog returned an invalid response")
        content = row.get("content")
        method = content.get("assessment_method") if isinstance(content, dict) else None
        if method == "OBJECTIVE":
            if (objective_enabled is not True
                    or type(content.get("question_bank_version")) is not int
                    or content["question_bank_version"] < 1
                    or type(content.get("question_bank_revision")) is not int
                    or content["question_bank_revision"] < 1):
                raise StorageUnavailable("Future Skills objective catalog is not configured")
        elif method not in (None, "HUMAN_REVIEWED_PROJECT"):
            raise StorageUnavailable("Future Skills objective catalog is not configured")
        key = row.get("challenge_key")
        version = row.get("version")
        minimum, maximum = row.get("grade_min"), row.get("grade_max")
        if (
            not isinstance(content, dict)
            or not isinstance(key, str) or not key
            or type(version) is not int or version < 1
            or type(minimum) is not int or type(maximum) is not int
            or not 5 <= minimum <= grade <= maximum <= 12
            or row.get("status") != "published"
            or row.get("future_skills_challenge_editorial") not in ({"active": True}, [{"active": True}])
            or not isinstance(row.get("rubric_id"), str) or not row["rubric_id"]
            or type(row.get("rubric_version")) is not int or row["rubric_version"] < 1
            or key in seen
            or content.get("id") != key
            or type(content.get("version")) is not int or content["version"] != version
            or type(content.get("grade_min")) is not int or content["grade_min"] != minimum
            or type(content.get("grade_max")) is not int or content["grade_max"] != maximum
            or content.get("rubric_id") != row["rubric_id"]
            or not isinstance(content.get("title"), str) or not content["title"]
            or not isinstance(content.get("track"), str) or content["track"] not in TRACKS
            or content.get("level") not in ("starter", "builder")
            or type(content.get("estimated_minutes")) is not int
            or content["estimated_minutes"] <= 0
            or not isinstance(content.get("scenario"), str)
            or not isinstance(content.get("deliverable"), str)
            or not _text_list(content.get("secondary_categories"))
            or not _text_list(content.get("student_steps"))
            or not _text_list(content.get("success_criteria"))
        ):
            raise StorageUnavailable("Future Skills catalog returned an invalid response")
        seen.add(key)
        item = deepcopy({field: content[field] for field in STUDENT_FIELDS})
        item["status"] = "published"
        item["rubric_version"] = row["rubric_version"]
        if method == "OBJECTIVE":
            item.update({field: content[field] for field in (
                "assessment_method", "question_bank_version", "question_bank_revision"
            )})
        items.append(item)
    return sorted(items, key=lambda item: item["id"])
