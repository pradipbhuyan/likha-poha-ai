"""Final offline acceptance checks for the Future Skills fixture.

These tests exercise FastAPI and the volatile in-memory store only.  They are
not evidence that the review-only SQL, Supabase Auth, RLS, or durability work.
"""
from copy import deepcopy
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.future_skills.studio import MemoryStudioStore
from app.routes.future_skills import get_store, router as student_router
from app.routes.future_skills_admin import router as admin_router
from app.services import auth_service


ADMIN = "00000000-0000-4000-8000-000000000001"
STUDENT = "00000000-0000-4000-8000-000000000002"


@pytest.fixture
def api(monkeypatch):
    store = MemoryStudioStore()
    state = {"id": STUDENT, "profile_id": STUDENT, "role": "student", "grade": 8}
    app = FastAPI()
    app.include_router(student_router)
    app.include_router(admin_router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[auth_service.get_current_user] = lambda: SimpleNamespace(id=state["id"])
    monkeypatch.setattr(
        auth_service,
        "get_user_profile",
        lambda _: {
            "id": state["profile_id"],
            "role": state["role"],
            "grade": state["grade"],
        },
    )
    with TestClient(app) as client:
        yield client, store, state


def _as(state, identity, role, grade=8):
    state.update(id=identity, profile_id=identity, role=role, grade=grade)


def _answers(client):
    questions = client.get("/api/future-skills/assessment").json()["questionnaire"]["questions"]
    return {question["id"]: 3 for question in questions}


@pytest.mark.parametrize(
    ("method", "path", "payload"),
    [
        ("put", "/api/future-skills/assessment/draft", {"answers": {}, "expected_revision": 0}),
        ("post", "/api/future-skills/assessment/complete", {"answers": {}, "expected_revision": 0, "request_id": "x"}),
        ("put", "/api/future-skills/submissions/T01", {"artifact": "forged", "expected_revision": 0, "version": 1}),
        ("post", "/api/future-skills/submissions/T01/submit", {"expected_revision": 0, "request_id": "x", "version": 1}),
    ],
)
def test_student_mutations_fail_closed_on_profile_identity_mismatch(api, method, path, payload):
    client, store, state = api
    state["profile_id"] = "00000000-0000-4000-8000-000000000099"
    before = deepcopy((store._students, store._challenges, store._audit))
    response = getattr(client, method)(path, json=payload)
    assert response.status_code == 403
    assert response.json()["detail"] == "Student profile identity mismatch"
    assert (store._students, store._challenges, store._audit) == before


@pytest.mark.parametrize(
    ("path", "payload"),
    [
        ("/api/admin/future-skills/rubrics/tech_ai/publish", {"version": 1, "revision": 0}),
        ("/api/admin/future-skills/challenges/T01/publish", {"version": 1, "revision": 0}),
        ("/api/admin/future-skills/submissions/not-a-submission/review", {"criteria": [], "feedback": "x"}),
    ],
)
def test_admin_mutations_fail_closed_on_profile_identity_mismatch(api, path, payload):
    client, store, state = api
    _as(state, ADMIN, "admin")
    state["profile_id"] = "00000000-0000-4000-8000-000000000099"
    before = deepcopy(store._audit)
    response = client.post(path, json=payload)
    assert response.status_code == 403
    assert response.json()["detail"] == "Admin profile identity mismatch"
    assert store._audit == before


def test_security_contract_rejects_forged_ownership_scores_and_duplicate_fields(api):
    client, _, state = api
    assert client.put(
        "/api/future-skills/assessment/draft",
        json={"answers": {}, "expected_revision": 0, "student_id": ADMIN},
    ).status_code == 422
    assert client.post(
        "/api/future-skills/assessment/complete",
        json={"answers": {}, "expected_revision": 0, "request_id": "x", "scores": {"tech_ai": 100}},
    ).status_code == 422
    duplicate = '{"answers":{},"answers":{},"expected_revision":0}'
    assert client.put(
        "/api/future-skills/assessment/draft",
        content=duplicate,
        headers={"content-type": "application/json"},
    ).status_code == 422
    _as(state, ADMIN, "admin")
    assert client.post(
        "/api/admin/future-skills/challenges/T01/publish",
        json={"version": 1, "revision": 0, "actor_id": STUDENT},
    ).status_code == 422


def test_rubric_publication_review_and_v2_history_through_fastapi(api):
    client, store, state = api
    _as(state, ADMIN, "admin")
    base = "/api/admin/future-skills"

    reference = store.get_rubric_version(ADMIN, "tech_ai", 1)
    rubric_v2 = client.post(
        f"{base}/rubrics/tech_ai/versions", json={"criteria": reference["criteria"]}
    ).json()
    published_rubric = client.post(
        f"{base}/rubrics/tech_ai/publish",
        json={"version": rubric_v2["version"], "revision": 0, "expected_active": 1},
    )
    assert published_rubric.status_code == 200

    definition = deepcopy(store.list_challenge_drafts(ADMIN)["items"][0])
    definition.update(
        id="ACCEPTANCE_FINAL",
        title="Acceptance history challenge",
        track="tech_ai",
        rubric_id="tech_ai",
        rubric_version=rubric_v2["version"],
        grade_min=8,
        grade_max=8,
    )
    created = client.post(f"{base}/challenges", json={"definition": definition}).json()
    published_v1 = client.post(
        f"{base}/challenges/ACCEPTANCE_FINAL/publish",
        json={"version": 1, "revision": created["revision"]},
    )
    assert published_v1.status_code == 200
    assert published_v1.json()["rubric_version"] == rubric_v2["version"]

    _as(state, STUDENT, "student")
    answers = _answers(client)
    assert client.put(
        "/api/future-skills/assessment/draft", json={"answers": answers, "expected_revision": 0}
    ).status_code == 200
    assert client.post(
        "/api/future-skills/assessment/complete",
        json={"answers": answers, "expected_revision": 1, "request_id": "acceptance-assessment"},
    ).status_code == 200
    workspace = "/api/future-skills/submissions/ACCEPTANCE_FINAL"
    assert client.get(workspace, params={"version": 1}).status_code == 200
    saved = client.put(
        workspace,
        json={"artifact": "Version one evidence", "expected_revision": 0, "version": 1},
    ).json()
    submission_v1 = client.post(
        f"{workspace}/submit",
        json={"expected_revision": saved["revision"], "request_id": "acceptance-v1", "version": 1},
    ).json()

    _as(state, ADMIN, "admin")
    review = client.post(
        f"{base}/submissions/{submission_v1['id']}/review",
        json={
            "criteria": [
                {"label": item["label"], "score": 1, "evidence": f"Evidence for {item['label']}"}
                for item in submission_v1["rubric"]["criteria"]
            ],
            "feedback": "Human review for version one",
        },
    )
    assert review.status_code == 200
    reviewed_v1 = deepcopy(review.json())

    draft_v2 = client.post(
        f"{base}/challenges/ACCEPTANCE_FINAL/clone", json={"version": 1}
    ).json()
    draft_v2["scenario"] = "A revised version two scenario"
    saved_v2 = client.put(
        f"{base}/challenges/ACCEPTANCE_FINAL", json={"definition": draft_v2}
    ).json()
    published_v2 = client.post(
        f"{base}/challenges/ACCEPTANCE_FINAL/publish",
        json={"version": 2, "revision": saved_v2["revision"], "expected_active": 1},
    )
    assert published_v2.status_code == 200

    _as(state, STUDENT, "student")
    v1_after = client.get(workspace, params={"version": 1}).json()["attempts"][0]
    assert v1_after == reviewed_v1
    assert v1_after["feedback"]["feedback"] == "Human review for version one"
    saved = client.put(
        workspace,
        json={"artifact": "Version two evidence", "expected_revision": 0, "version": 2},
    ).json()
    submission_v2 = client.post(
        f"{workspace}/submit",
        json={"expected_revision": saved["revision"], "request_id": "acceptance-v2", "version": 2},
    )
    assert submission_v2.status_code == 200
    assert submission_v2.json()["challenge"]["version"] == 2
    passport = client.get("/api/future-skills/passport").json()
    attempts = [attempt for work in passport["work"].values() for attempt in work["attempts"]]
    assert {(attempt["challenge"]["version"], attempt["artifact"]) for attempt in attempts} == {
        (1, "Version one evidence"),
        (2, "Version two evidence"),
    }
    assert sum(item["reviewed"] for item in passport["track_progress"].values()) == 1
