"""Authenticated Future Skills endpoints.

Persistence is disabled by default. An explicit non-production configuration
selects the assessment-only Supabase adapter; tests may override the dependency.
The configured adapter writes to its configured Supabase project.
"""
import json
import os
import re

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, StrictInt, StrictStr, ValidationError

from app.future_skills.engine.compass import ASSESSMENT
from app.services.auth_service import require_student

router = APIRouter(prefix="/api/future-skills", tags=["Future Skills"])


class DraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    answers: dict[str, StrictInt]
    expected_revision: StrictInt


class CompleteRequest(DraftRequest):
    request_id: StrictStr


class ActivatePathRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    assessment_id: StrictStr


class WorkRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    artifact: StrictStr
    expected_revision: StrictInt
    version: StrictInt | None = None


class SubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: StrictInt
    request_id: StrictStr
    version: StrictInt | None = None


def get_store():
    from app.config import Settings

    if (os.getenv("FUTURE_SKILLS_STORAGE") == "supabase_assessment"
            and not Settings.is_production()):
        from app.future_skills.supabase_assessments import SupabaseAssessmentStore
        from app.future_skills.target_guard import require_test_target
        from app.services.auth_service import SUPABASE_URL, admin_client

        require_test_target(os.environ, SUPABASE_URL, admin_client)
        return SupabaseAssessmentStore(
            admin_client,
            work_enabled=os.getenv("FUTURE_SKILLS_TEST_WORK_ENABLED") == "true",
            admin_drafts_enabled=os.getenv("FUTURE_SKILLS_TEST_ADMIN_DRAFTS_ENABLED") == "true",
            analytics_enabled=os.getenv("FUTURE_SKILLS_TEST_ANALYTICS_ENABLED") == "true",
            objective_enabled=False,
        )
    raise HTTPException(status_code=503, detail="Future Skills storage is not configured.")


def _profile(auth):
    profile = auth["profile"]
    identity = profile.get("id")
    if not identity or str(identity) != str(auth["auth_user"].id):
        raise HTTPException(status_code=403, detail="Student profile identity mismatch")
    _grade(profile)
    return profile


def _grade(profile):
    value = profile.get("grade")
    if type(value) is int:
        grade = value
    elif isinstance(value, str) and re.fullmatch(r"(?:Grade\s*)?(?:[5-9]|1[0-2])", value.strip(), re.I):
        grade = int(re.search(r"\d+", value).group())
    else:
        raise HTTPException(status_code=422, detail="A grade from 5 to 12 is required in your profile")
    if not 5 <= grade <= 12:
        raise HTTPException(status_code=422, detail="A grade from 5 to 12 is required in your profile")
    return grade


def _unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON field")
        result[key] = value
    return result


async def _body(request, model):
    chunks = []
    size = 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > 100000:
            raise HTTPException(status_code=413, detail="Request too large")
        chunks.append(chunk)
    try:
        parsed = json.loads(b"".join(chunks), object_pairs_hook=_unique_pairs)
        return model.model_validate(parsed)
    except (ValueError, UnicodeDecodeError, ValidationError):
        raise HTTPException(status_code=422, detail="Invalid request body") from None


def _call(operation, *args):
    try:
        return operation(*args)
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from None
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


@router.get("/assessment")
def assessment(auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    return {"questionnaire": ASSESSMENT, **_call(store.read, str(profile["id"])),
            "student_id": str(profile["id"]),
            "work_enabled": getattr(store, "work_enabled", True)}


@router.put("/assessment/draft")
async def save_draft(request: Request, auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    body = await _body(request, DraftRequest)
    return _call(store.save_draft, str(profile["id"]), body.answers, body.expected_revision)


@router.post("/assessment/complete")
async def complete(request: Request, auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    body = await _body(request, CompleteRequest)
    return _call(
        store.complete, str(profile["id"]), body.answers, _grade(profile),
        body.request_id, body.expected_revision,
    )


@router.get("/path")
def path(auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    record = _call(store.read, str(profile["id"]))
    if not record["latest_completed"]:
        raise HTTPException(status_code=403, detail="Complete the interest assessment first")
    return {"path": record["path"], "storage": record["storage"]}


@router.post("/path/activate")
async def activate_path(request: Request, auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    body = await _body(request, ActivatePathRequest)
    return {"path": _call(store.activate_path, str(profile["id"]), body.assessment_id)}


@router.get("/challenges")
def challenges(auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    record = _call(store.read, str(profile["id"]))
    if not record["latest_completed"]:
        raise HTTPException(status_code=403, detail="Complete the interest assessment first")
    return {
        "challenges": _call(store.published_challenges, _grade(profile)),
        "simulated_publication": record["simulated_publication"],
    }


@router.get("/challenges/{challenge_key}")
def challenge(challenge_key: str, version: int | None = Query(default=None, ge=1),
              auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    if not _call(store.read, str(profile["id"]))["latest_completed"]:
        raise HTTPException(status_code=403, detail="Complete the interest assessment first")
    items = _call(store.published_challenges, _grade(profile))
    item = next((c for c in items if c["id"] == challenge_key
                 and (version is None or c["version"] == version)), None)
    if item is None:
        raise HTTPException(status_code=404, detail="Challenge not found")
    return item


def _expected_student(request, profile):
    expected = request.headers.get("X-Future-Skills-Student")
    if expected is not None and expected != str(profile["id"]):
        raise HTTPException(status_code=403, detail="Student profile identity mismatch")


@router.get("/submissions/{challenge_key}")
def workspace(challenge_key: str, request: Request, version: int | None = Query(default=None, ge=1),
              auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    _expected_student(request, profile)
    return _call(store.workspace, str(profile["id"]), challenge_key, _grade(profile), version)


@router.put("/submissions/{challenge_key}")
async def save_work(challenge_key: str, request: Request, auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    _expected_student(request, profile)
    body = await _body(request, WorkRequest)
    args = (str(profile["id"]), challenge_key, _grade(profile), body.artifact, body.expected_revision)
    return _call(store.save_work, *args, body.version) if body.version is not None else _call(store.save_work, *args)


@router.post("/submissions/{challenge_key}/submit")
async def submit_work(challenge_key: str, request: Request, auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    _expected_student(request, profile)
    body = await _body(request, SubmitRequest)
    args = (str(profile["id"]), challenge_key, _grade(profile), body.expected_revision, body.request_id)
    return _call(store.submit_work, *args, body.version) if body.version is not None else _call(store.submit_work, *args)


@router.get("/objective/{challenge_key}/workspace")
def objective_workspace(challenge_key: str, request: Request, version: int = Query(ge=1),
                        auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    _expected_student(request, profile)
    return _call(store.objective_workspace, str(profile["id"]), challenge_key, _grade(profile), version)


@router.put("/objective/{challenge_key}/workspace")
async def objective_save(challenge_key: str, request: Request,
                         auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    _expected_student(request, profile)
    body = await _body(request, WorkRequest)
    if body.version is None:
        raise HTTPException(status_code=422, detail="Challenge version is required")
    return _call(store.objective_save, str(profile["id"]), challenge_key, _grade(profile),
                 body.artifact, body.expected_revision, body.version)


@router.post("/objective/{challenge_key}/submit")
async def objective_submit(challenge_key: str, request: Request,
                           auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    _expected_student(request, profile)
    body = await _body(request, SubmitRequest)
    if body.version is None:
        raise HTTPException(status_code=422, detail="Challenge version is required")
    return _call(store.objective_submit, str(profile["id"]), challenge_key, _grade(profile),
                 body.expected_revision, body.request_id, body.version)


@router.get("/objective/results/{result_id}")
def objective_result(result_id: str, request: Request,
                     auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    _expected_student(request, profile)
    return _call(store.objective_result, str(profile["id"]), result_id)


@router.get("/passport")
def passport(auth=Depends(require_student), store=Depends(get_store)):
    profile = _profile(auth)
    return _call(store.passport, str(profile["id"]))
