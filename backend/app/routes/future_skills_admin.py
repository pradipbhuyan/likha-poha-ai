"""Admin-only Future Skills Studio routes; storage is disabled by default."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, StrictBool, StrictInt, StrictStr

from app.future_skills.studio import MemoryStudioStore
from app.routes.future_skills import _body, _call, get_store
from app.services.auth_service import require_admin

router = APIRouter(prefix="/api/admin/future-skills", tags=["Future Skills Studio"])


class ContentImportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: StrictBool


class DefinitionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    definition: dict


class QuestionBankRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    definition: dict
    expected_revision: StrictInt


class QuestionBankPreviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    definition: dict
    grade: StrictInt


class VersionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: StrictInt


class ChallengePublishRequest(VersionRequest):
    revision: StrictInt | None = None
    expected_active: StrictInt | None = None
    bank_version: StrictInt | None = None
    bank_revision: StrictInt | None = None


class CriterionReview(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: StrictStr
    score: StrictInt | None
    evidence: StrictStr


class ReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    criteria: list[CriterionReview]
    feedback: StrictStr


class RubricCriterion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: StrictStr
    weight: StrictInt


class RubricRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    criteria: list[RubricCriterion]


class RubricDraftRequest(RubricRequest):
    version: StrictInt
    revision: StrictInt


class RubricPublishRequest(VersionRequest):
    revision: StrictInt
    expected_active: StrictInt | None = None


def _actor(auth):
    profile_id = auth["profile"].get("id")
    if not profile_id or str(profile_id) != str(auth["auth_user"].id):
        raise HTTPException(status_code=403, detail="Admin profile identity mismatch")
    return str(profile_id)


@router.get("")
def snapshot(auth=Depends(require_admin), store=Depends(get_store)):
    return _call(store.studio_snapshot, _actor(auth))


@router.post("/content/import")
async def import_content(request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, ContentImportRequest)
    actor = _actor(auth)
    if not body.confirm:
        raise HTTPException(status_code=400, detail="Explicit import confirmation is required")
    operation = getattr(store, "import_curated_drafts", None)
    if not callable(operation):
        raise HTTPException(status_code=503, detail="Future Skills content import is not configured")
    return _call(operation, actor)


@router.get("/review-queue")
def review_queue(auth=Depends(require_admin), store=Depends(get_store)):
    actor = _actor(auth)
    return {"items": _call(store.review_queue, actor),
            "storage": getattr(store, "work_storage", "volatile_fixture")}


@router.get("/reviews")
def reviews(status: str = "pending", track: str | None = None,
            challenge_key: str | None = None, student_id: str | None = None,
            limit: int = Query(default=25, ge=1, le=100),
            offset: int = Query(default=0, ge=0),
            grade: int | None = Query(default=None, ge=5, le=12),
            submitted_from: str | None = None, submitted_to: str | None = None,
            auth=Depends(require_admin), store=Depends(get_store)):
    return _call(store.review_records, _actor(auth), status, track, challenge_key,
                 student_id, limit, offset, grade, submitted_from, submitted_to)


@router.get("/submissions/{submission_id}/review-detail")
def review_detail(submission_id: str, auth=Depends(require_admin), store=Depends(get_store)):
    return _call(store.review_detail, _actor(auth), submission_id)


@router.get("/analytics")
def analytics(window_days: int = Query(default=30, ge=1, le=365),
              auth=Depends(require_admin), store=Depends(get_store)):
    actor = _actor(auth)
    if isinstance(store, MemoryStudioStore):
        return _call(store.analytics)
    return _call(store.analytics, actor, window_days)


@router.get("/audit")
def audit(limit: int = Query(default=50, ge=1, le=100), before: str | None = None,
          auth=Depends(require_admin), store=Depends(get_store)):
    actor = _actor(auth)
    if isinstance(store, MemoryStudioStore):
        raise HTTPException(status_code=503, detail="Future Skills audit is not configured.")
    return _call(store.audit_readback, actor, limit, before)


@router.post("/submissions/{submission_id}/review")
async def review_submission(submission_id: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, ReviewRequest)
    return _call(store.review_submission, _actor(auth), submission_id,
                 [criterion.model_dump() for criterion in body.criteria], body.feedback)


@router.get("/rubrics")
def list_rubrics(auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(store.list_rubric_versions, _actor(auth))


@router.get("/rubrics/{rubric_id}/versions/{version}")
def get_rubric(rubric_id: str, version: int, auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(store.get_rubric_version, _actor(auth), rubric_id, version)


@router.get("/rubrics/{rubric_id}/versions/{version}/revision")
def rubric_revision(rubric_id: str, version: int, auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(store.rubric_revision, _actor(auth), rubric_id, version)


@router.get("/rubrics/{rubric_id}/versions/{version}/history")
def rubric_history(rubric_id: str, version: int, auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(store.rubric_history, _actor(auth), rubric_id, version)


@router.post("/rubrics/{rubric_id}/validate")
async def validate_rubric(rubric_id: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, RubricRequest)
    return _draft_call(store.validate_rubric_draft, _actor(auth), rubric_id,
                       [criterion.model_dump() for criterion in body.criteria])


@router.post("/rubrics/{rubric_id}/versions")
async def create_rubric(rubric_id: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, RubricRequest)
    call = _call if isinstance(store, MemoryStudioStore) else _draft_call
    return call(store.create_rubric_version, _actor(auth), rubric_id,
                [criterion.model_dump() for criterion in body.criteria])


@router.post("/rubrics/{rubric_id}/clone")
async def clone_rubric(rubric_id: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, VersionRequest)
    return _draft_call(store.clone_rubric_version, _actor(auth), rubric_id, body.version)


@router.put("/rubrics/{rubric_id}/versions")
async def save_rubric(rubric_id: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, RubricDraftRequest)
    call = _call if isinstance(store, MemoryStudioStore) else _draft_call
    return call(store.save_rubric_draft, _actor(auth), rubric_id, body.version, body.revision,
                [criterion.model_dump() for criterion in body.criteria])


@router.post("/rubrics/{rubric_id}/publish")
async def publish_rubric(rubric_id: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, RubricPublishRequest)
    return _draft_call(store.publish_rubric, _actor(auth), rubric_id, body.version, body.revision, body.expected_active)


def _draft_call(operation, *args):
    try:
        return operation(*args)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from None
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from None
    except RuntimeError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


def _question_bank_operation(store, name):
    operation = getattr(store, name, None)
    if not callable(operation):
        raise HTTPException(status_code=503, detail="Question bank storage is not configured")
    return operation


@router.post("/question-banks/validate")
async def validate_question_bank(request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, DefinitionRequest)
    return _draft_call(_question_bank_operation(store, "validate_question_bank"), _actor(auth), body.definition)


@router.post("/question-banks/preview")
async def preview_question_bank(request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, QuestionBankPreviewRequest)
    return _draft_call(_question_bank_operation(store, "preview_question_bank"), _actor(auth), body.definition, body.grade)


@router.put("/question-banks")
async def save_question_bank(request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, QuestionBankRequest)
    return _draft_call(_question_bank_operation(store, "save_question_bank"), _actor(auth), body.definition, body.expected_revision)


@router.get("/question-banks/{key}/{version}/{bank_version}/history")
def question_bank_history(key: str, version: int, bank_version: int, auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(_question_bank_operation(store, "question_bank_history"), _actor(auth), key, version, bank_version)


@router.get("/question-banks/{key}/{version}/{bank_version}")
def get_question_bank(key: str, version: int, bank_version: int, auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(_question_bank_operation(store, "get_question_bank"), _actor(auth), key, version, bank_version)


@router.get("/challenges")
def list_challenges(auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(store.list_challenge_drafts, _actor(auth))


@router.post("/challenges/validate")
async def validate_challenge(request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, DefinitionRequest)
    return _draft_call(store.validate_challenge_draft, _actor(auth), body.definition)


@router.get("/challenges/{key}")
def get_challenge(key: str, version: int = 1, auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(store.get_challenge_draft, _actor(auth), key, version)


@router.get("/challenges/{key}/revision")
def challenge_revision(key: str, version: int = 1, auth=Depends(require_admin), store=Depends(get_store)):
    return _draft_call(store.challenge_draft_revision, _actor(auth), key, version)


@router.post("/challenges")
async def create_challenge(request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, DefinitionRequest)
    call = _call if isinstance(store, MemoryStudioStore) and "revision" not in body.definition else _draft_call
    return call(store.create_challenge, _actor(auth), body.definition)


@router.put("/challenges")
async def save_challenge(request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, DefinitionRequest)
    call = _call if isinstance(store, MemoryStudioStore) and "revision" not in body.definition else _draft_call
    return call(store.save_challenge, _actor(auth), body.definition)


@router.put("/challenges/{key}")
async def save_challenge_by_key(key: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, DefinitionRequest)
    actor = _actor(auth)
    if body.definition.get("id") != key:
        raise HTTPException(status_code=400, detail="Challenge ID cannot be changed")
    _draft_call(store.validate_challenge_draft, actor, body.definition)
    return _draft_call(store.save_challenge, actor, body.definition)


@router.post("/challenges/{key}/clone")
async def clone(key: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, VersionRequest)
    return _call(store.clone_version, _actor(auth), key, body.version)


@router.post("/challenges/{key}/publish")
async def publish(key: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, ChallengePublishRequest)
    actor = _actor(auth)
    has_bank = body.bank_version is not None or body.bank_revision is not None
    if has_bank:
        if body.bank_version is None or body.bank_revision is None or body.revision is None:
            raise HTTPException(status_code=400, detail="Challenge and question bank revisions are required")
        if isinstance(store, MemoryStudioStore):
            return _draft_call(store.publish, actor, key, body.version, body.revision,
                               body.expected_active, body.bank_version, body.bank_revision)
        operation = getattr(store, "objective_publish", None)
        if not callable(operation):
            raise HTTPException(status_code=503, detail="Objective publication storage is not configured")
        return _draft_call(operation, actor, key, body.version, body.revision,
                           body.expected_active, body.bank_version, body.bank_revision)
    if body.revision is None:
        if isinstance(store, MemoryStudioStore):
            return _call(store.publish, actor, key, body.version)
        raise HTTPException(status_code=400, detail="Expected draft revision is required")
    return _draft_call(store.publish, actor, key, body.version, body.revision, body.expected_active)


@router.post("/challenges/{key}/retire")
async def retire(key: str, request: Request, auth=Depends(require_admin), store=Depends(get_store)):
    body = await _body(request, VersionRequest)
    return _call(store.retire, _actor(auth), key, body.version)
