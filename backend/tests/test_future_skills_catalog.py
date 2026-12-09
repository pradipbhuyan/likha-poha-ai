"""Offline catalog and recommendation tests; no database execution."""
from copy import deepcopy
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.future_skills.engine.compass import CATEGORY_KEYS, CHALLENGE_CATALOG, QUESTION_IDS
from app.future_skills.service import recommend_published
from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_catalog import published_challenges
from app.future_skills.supabase_drafts import StorageUnavailable

STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"


def rows_for_grade(grade):
    return [
        {
            "challenge_key": c["id"],
            "version": c["version"],
            "status": "published",
            "grade_min": c["grade_min"],
            "grade_max": c["grade_max"],
            "rubric_id": c["rubric_id"],
            "rubric_version": 1,
            "future_skills_challenge_editorial": {"active": True},
            "content": deepcopy(c),
        }
        for c in CHALLENGE_CATALOG["challenges"]
        if c["grade_min"] <= grade <= c["grade_max"]
    ]


def client_with_rows(rows):
    client = MagicMock()
    client.table.return_value.select.return_value.eq.return_value.eq.return_value.lte.return_value.gte.return_value.execute.return_value = SimpleNamespace(data=rows)
    return client


@pytest.mark.parametrize("grade", range(5, 13))
def test_published_catalog_and_six_recommendations_for_each_grade(grade):
    client = client_with_rows(rows_for_grade(grade))
    catalog = published_challenges(client, grade)
    scores = dict.fromkeys(CATEGORY_KEYS, 50)
    path = recommend_published(scores, grade, catalog)
    assert len(path["challenge_ids"]) == 6
    assert len(set(path["challenge_ids"])) == 6
    assert path["catalog_status"] == "ready"
    assert path == recommend_published(scores, grade, list(reversed(catalog)))
    assert all(c["status"] == "published" and c["grade_min"] <= grade <= c["grade_max"] for c in catalog)
    assert path["challenge_versions"] == [
        {"id": c["id"], "version": c["version"]}
        for key in path["challenge_ids"] for c in catalog if c["id"] == key
    ]
    client.table.assert_called_once_with("future_skills_challenge_versions")
    query = client.table.return_value.select.return_value
    query.eq.assert_called_once_with("status", "published")
    query.eq.return_value.eq.assert_called_once_with("future_skills_challenge_editorial.active", True)
    query.eq.return_value.eq.return_value.lte.assert_called_once_with("grade_min", grade)
    query.eq.return_value.eq.return_value.lte.return_value.gte.assert_called_once_with("grade_max", grade)


def test_insufficient_catalog_and_tie_order():
    catalog = published_challenges(client_with_rows(rows_for_grade(8)[:3]), 8)
    scores = dict.fromkeys(CATEGORY_KEYS, 50)
    path = recommend_published(scores, 8, catalog)
    assert path["catalog_status"] == "insufficient_published_content"
    assert len(path["challenge_ids"]) == 3
    assert path["focus_categories"] == list(CATEGORY_KEYS[:2])


@pytest.mark.parametrize("mutation", ["draft", "wrong_grade", "bad_version", "duplicate", "bad_track", "bad_content_version", "retired"])
def test_untrusted_or_invalid_catalog_rows_fail_closed(mutation):
    rows = rows_for_grade(8)[:1]
    if mutation == "draft":
        rows[0]["status"] = "draft"
    elif mutation == "wrong_grade":
        rows[0]["grade_max"] = 7
    elif mutation == "bad_version":
        rows[0]["version"] = 0
    elif mutation == "bad_track":
        rows[0]["content"]["track"] = []
    elif mutation == "bad_content_version":
        rows[0]["content"]["version"] = True
    elif mutation == "retired":
        rows[0]["future_skills_challenge_editorial"] = {"active": False}
    else:
        rows.append(deepcopy(rows[0]))
    with pytest.raises(StorageUnavailable):
        published_challenges(client_with_rows(rows), 8)


@pytest.mark.parametrize("method", ["OBJECTIVE", "MIXED", [], {}])
def test_legacy_catalog_fails_closed_on_unsupported_assessment_method(method):
    rows = rows_for_grade(8)[:1]
    rows[0]["content"]["assessment_method"] = method
    with pytest.raises(StorageUnavailable):
        published_challenges(client_with_rows(rows), 8)


def test_objective_catalog_requires_capability_and_projects_public_metadata():
    rows = rows_for_grade(8)[:1]
    rows[0]["content"].update({
        "assessment_method": "OBJECTIVE", "question_bank_version": 2,
        "question_bank_revision": 3, "private_key": "secret",
    })
    client = client_with_rows(rows)
    store = SupabaseAssessmentStore(client, work_enabled=True, objective_enabled=True)
    store._rpc = MagicMock(return_value={"ready": False})
    with pytest.raises(StorageUnavailable):
        store.published_challenges(8)
    client.table.assert_not_called()
    store._rpc.return_value = {"ready": True}
    item = store.published_challenges(8)[0]
    assert item["assessment_method"] == "OBJECTIVE"
    assert item["question_bank_version"] == 2
    assert item["question_bank_revision"] == 3
    assert "private_key" not in item
    store._rpc.assert_called_with("fsc_objective_capabilities", {})


def test_objective_catalog_rejects_invalid_bank_version():
    rows = rows_for_grade(8)[:1]
    rows[0]["content"].update({
        "assessment_method": "OBJECTIVE", "question_bank_version": True,
        "question_bank_revision": 1,
    })
    with pytest.raises(StorageUnavailable):
        published_challenges(client_with_rows(rows), 8, objective_enabled=True)


def test_catalog_does_not_expose_unrecognized_content_fields():
    rows = rows_for_grade(8)[:1]
    rows[0]["content"]["internal_notes"] = "private"
    assert "internal_notes" not in published_challenges(client_with_rows(rows), 8)[0]


def test_completion_uses_catalog_and_does_not_write_on_failure():
    client = client_with_rows(rows_for_grade(8))
    client.rpc.return_value.execute.return_value = SimpleNamespace(data={"assessment": {}})
    store = SupabaseAssessmentStore(client)
    store.complete(STUDENT, dict.fromkeys(QUESTION_IDS, 3), 8, "req", 1)
    name, payload = client.rpc.call_args.args
    assert name == "fsc_assessment_complete"
    assert payload["p_student_id"] == STUDENT
    assert payload["p_grade"] == 8
    assert len(payload["p_path"]["challenge_versions"]) == 6
    client.reset_mock()
    client.table.side_effect = TimeoutError("private detail")
    with pytest.raises(StorageUnavailable) as exc:
        store.complete(STUDENT, dict.fromkeys(QUESTION_IDS, 3), 8, "req", 1)
    assert "private detail" not in str(exc.value.detail)
    client.rpc.assert_called_once_with("fsc_assessment_completion_recover", {
        "p_student_id": STUDENT, "p_grade": 8, "p_request_id": "req",
        "p_answers": dict.fromkeys(QUESTION_IDS, 3),
    })


def test_catalog_failure_recovers_only_a_matching_stored_response():
    client = MagicMock()
    client.table.side_effect = TimeoutError("private detail")
    saved = {"assessment": {"id": "saved"}, "path": {"challenge_ids": ["T01"]}}
    client.rpc.return_value.execute.return_value = SimpleNamespace(
        data={"found": True, "response": saved}
    )
    answers = dict.fromkeys(QUESTION_IDS, 3)
    assert SupabaseAssessmentStore(client).complete(STUDENT, answers, 8, "req", 1) == saved
    client.rpc.assert_called_once_with("fsc_assessment_completion_recover", {
        "p_student_id": STUDENT, "p_grade": 8, "p_request_id": "req", "p_answers": answers,
    })


def test_catalog_failure_recovery_maps_conflict_without_leaking_details():
    client = MagicMock()
    client.table.side_effect = TimeoutError("catalog secret")
    conflict = Exception()
    conflict.code = "P0001"
    conflict.message = "FSC_CONFLICT private provider detail"
    client.rpc.return_value.execute.side_effect = conflict
    with pytest.raises(RuntimeError) as exc:
        SupabaseAssessmentStore(client).complete(
            STUDENT, dict.fromkeys(QUESTION_IDS, 3), 8, "req", 1
        )
    assert "private provider detail" not in str(exc.value)
    assert client.rpc.call_args.args[0] == "fsc_assessment_completion_recover"


def test_persistent_catalog_http_is_scoped_and_fails_closed(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from app.routes.future_skills import get_store, router
    from app.services import auth_service

    client = client_with_rows(rows_for_grade(8))
    state = {"user": STUDENT, "profile": STUDENT, "role": "student", "grade": 8}
    client.rpc.return_value.execute.return_value = SimpleNamespace(
        data={"latest_completed": {"id": "assessment"}, "simulated_publication": False}
    )
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: SupabaseAssessmentStore(client)
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=state["user"])
    monkeypatch.setattr(auth_service, "get_user_profile", lambda _: {
        "id": state["profile"], "role": state["role"], "grade": state["grade"],
    })
    with TestClient(app) as http:
        response = http.get("/api/future-skills/challenges")
        assert response.status_code == 200
        assert response.json()["simulated_publication"] is False
        assert len(response.json()["challenges"]) >= 6
        item = response.json()["challenges"][0]
        detail = http.get(f"/api/future-skills/challenges/{item['id']}")
        assert detail.status_code == 200
        assert detail.json()["version"] == item["version"]
        assert detail.json()["rubric_version"] == 1
        assert http.get(f"/api/future-skills/challenges/{item['id']}?version={item['version']}").status_code == 200
        assert http.get(f"/api/future-skills/challenges/{item['id']}?version=999").status_code == 404
        assert http.get(f"/api/future-skills/challenges/{item['id']}?version=0").status_code == 422
        assert http.get("/api/future-skills/challenges/unknown").status_code == 404
        client.rpc.assert_called_with("fsc_assessment_read", {
            "p_student_id": STUDENT, "p_questionnaire_version": "1.0.0",
        })
        client.reset_mock()
        state["profile"] = "ccf5240f-d712-4363-bb9c-5485946ae5e6"
        assert http.get("/api/future-skills/challenges").status_code == 403
        client.rpc.assert_not_called()
        state["profile"] = STUDENT
        state["role"] = "admin"
        assert http.get("/api/future-skills/challenges").status_code == 403
        state["role"] = "student"
        state["grade"] = 4
        assert http.get("/api/future-skills/challenges").status_code == 422
        state["grade"] = 8
        client.table.side_effect = TimeoutError("secret")
        unavailable = http.get("/api/future-skills/challenges")
        assert unavailable.status_code == 503
        assert "secret" not in unavailable.text
