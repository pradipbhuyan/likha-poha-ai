"""Offline mock tests for the unwired Supabase assessment draft component."""
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.future_skills.engine.compass import ASSESSMENT, QUESTION_IDS
from app.future_skills.supabase_drafts import StorageUnavailable, SupabaseAssessmentDrafts

STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"
ANSWERS = {QUESTION_IDS[0]: 3}


def client_with(*responses):
    client = MagicMock()
    query = client.table.return_value
    for name in ("select", "insert", "update", "eq"):
        getattr(query, name).return_value = query
    query.execute.side_effect = responses
    return client, query


def row(revision=1, answers=None):
    return {"answers": ANSWERS if answers is None else answers, "revision": revision,
            "questionnaire_version": ASSESSMENT["version"]}


def response(*rows):
    return SimpleNamespace(data=list(rows))


class Duplicate(Exception):
    code = "23505"


def test_insert_and_identity_validation():
    client, query = client_with(response(row()))
    store = SupabaseAssessmentDrafts(client)
    assert store.save_draft(STUDENT, ANSWERS, 0) == row()
    client.table.assert_called_with("future_skills_assessments")
    assert query.insert.call_args.args[0]["student_id"] == STUDENT
    with pytest.raises(ValueError):
        store.read_draft("not-a-uuid")


def test_update_is_owner_version_status_and_revision_scoped():
    client, query = client_with(response(row(2)))
    assert SupabaseAssessmentDrafts(client).save_draft(STUDENT, ANSWERS, 1) == row(2)
    filters = [call.args for call in query.eq.call_args_list]
    assert ("student_id", STUDENT) in filters
    assert ("questionnaire_version", ASSESSMENT["version"]) in filters
    assert ("status", "draft") in filters
    assert ("revision", 1) in filters


def test_duplicate_retry_and_conflicts():
    client, _ = client_with(Duplicate(), response(row()))
    assert SupabaseAssessmentDrafts(client).save_draft(STUDENT, ANSWERS, 0) == row()
    client, _ = client_with(response(), response(row(2, {})))
    with pytest.raises(RuntimeError, match="Draft changed"):
        SupabaseAssessmentDrafts(client).save_draft(STUDENT, ANSWERS, 1)
    client, _ = client_with(response(), response(row(2)))
    assert SupabaseAssessmentDrafts(client).save_draft(STUDENT, ANSWERS, 1) == row(2)


@pytest.mark.parametrize("failure", [TimeoutError(), PermissionError(), Exception("missing table")])
def test_storage_failures_do_not_fall_back(failure):
    client, _ = client_with(failure)
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentDrafts(client).save_draft(STUDENT, ANSWERS, 0)


def test_invalid_response_and_uniqueness_violation():
    client, _ = client_with(SimpleNamespace(data=None))
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentDrafts(client).read_draft(STUDENT)
    client, _ = client_with(response(row(), row()))
    with pytest.raises(StorageUnavailable):
        SupabaseAssessmentDrafts(client).read_draft(STUDENT)


def test_invalid_inputs_never_contact_database():
    client = MagicMock()
    store = SupabaseAssessmentDrafts(client)
    with pytest.raises(ValueError):
        store.save_draft(STUDENT, {"unknown": 2}, 0)
    with pytest.raises(ValueError):
        store.save_draft(STUDENT, ANSWERS, True)
    client.table.assert_not_called()
