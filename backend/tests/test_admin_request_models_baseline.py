"""Offline characterization of existing admin request-model defaults and bounds."""

import pytest
from pydantic import ValidationError

from app.routes.admin_associations import AssignTeacherStudentRequest
from app.routes.admin_bulk import (
    BulkAssignRequest,
    BulkExportRequest,
    BulkGrantRequest,
    BulkImportRequest,
    BulkResetRequest,
)


def test_teacher_assignment_defaults_preserve_grade_subject_and_section():
    request = AssignTeacherStudentRequest(teacher_id="teacher", student_id="student")
    assert request.model_dump() == {
        "teacher_id": "teacher",
        "student_id": "student",
        "grade": "Grade 9",
        "subject": "",
        "section": "",
    }


def test_bulk_assignment_optional_context_defaults_to_none():
    request = BulkAssignRequest(teacher_id="teacher", student_ids=["student"])
    assert request.model_dump() == {
        "teacher_id": "teacher",
        "student_ids": ["student"],
        "grade": None,
        "subject": None,
        "section": None,
    }


@pytest.mark.parametrize(
    ("model", "field", "maximum", "additional"),
    [
        (BulkAssignRequest, "student_ids", 100, {"teacher_id": "teacher"}),
        (BulkResetRequest, "student_ids", 50, {}),
        (BulkGrantRequest, "user_ids", 200, {}),
        (BulkExportRequest, "user_ids", 1000, {}),
    ],
)
def test_bulk_selection_bounds(model, field, maximum, additional):
    assert len(getattr(model(**{field: ["synthetic"] * maximum}, **additional), field)) == maximum
    for values in ([], ["synthetic"] * (maximum + 1)):
        with pytest.raises(ValidationError):
            model(**{field: values}, **additional)


def test_bulk_grant_defaults_to_skipping_active_paid_subscriptions():
    assert BulkGrantRequest(user_ids=["synthetic"]).skip_active_paid is True


def test_student_import_defaults_to_preview():
    request = BulkImportRequest(rows=[{"name": "Synthetic Student"}])
    assert request.confirmed is False
    assert request.school_id is None
    assert request.rows[0].grade == "Grade 9"


def test_student_import_requires_name():
    with pytest.raises(ValidationError):
        BulkImportRequest(rows=[{"grade": "Grade 9"}])
