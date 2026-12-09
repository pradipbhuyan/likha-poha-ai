"""Guarded objective RPC boundary. Calling routes must bind authenticated actors.

This module deliberately does not accept grading results from the browser.
The backend grades the saved draft and the RPC commits the result atomically.
It is disabled unless the hosting store explicitly enables the capability.
"""
import json

from app.future_skills.objective import grade_answers, public_questions, validate_answers, validate_definition
from app.future_skills.supabase_drafts import StorageUnavailable, _identity
from app.future_skills.supabase_work import _grade, _key, _revision


def _unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate answer field")
        result[key] = value
    return result


def _version(value):
    if type(value) is not int or value < 1:
        raise ValueError("An explicit positive version is required")
    return value


def _public(value, *, feedback_released=False):
    """Reject private grading material and unreleased explanations recursively."""
    if isinstance(value, dict):
        forbidden = {
            "answer_key", "scoring_rule", "private_key", "grading_snapshot",
            "private_snapshot", "approved_answers", "correct_answer",
        }
        if not feedback_released:
            forbidden.add("explanation")
        if forbidden & value.keys():
            raise StorageUnavailable("Objective storage returned private grading material")
        for item in value.values():
            _public(item, feedback_released=feedback_released)
    elif isinstance(value, list):
        for item in value:
            _public(item, feedback_released=feedback_released)
    return value


class SupabaseObjectiveMixin:
    """Dedicated RPCs; never fall back to the volatile fixture or project submit."""

    def _require_objective(self):
        self._require_work()
        if not getattr(self, "objective_enabled", False):
            raise StorageUnavailable("Objective storage is not configured")

    def objective_workspace(self, student_id, challenge_key, grade, version):
        self._require_objective()
        result = self._rpc("fsc_objective_workspace", {
            "p_student_id": _identity(student_id), "p_challenge_key": _key(challenge_key),
            "p_grade": _grade(grade), "p_version": _version(version),
        })
        snapshot = result.pop("snapshot", None)
        try:
            if (snapshot["id"] != challenge_key or snapshot["version"] != version
                    or snapshot["question_bank_version"] != result.get("question_bank_version")):
                raise ValueError("Snapshot identity mismatch")
            questions = public_questions(snapshot, grade)
        except (ValueError, TypeError, LookupError, KeyError):
            raise StorageUnavailable("Objective storage returned an invalid snapshot") from None
        attempts = result.pop("attempts", [])
        _public(result)
        if not isinstance(attempts, list):
            raise StorageUnavailable("Objective storage returned an invalid response")
        result["attempts"] = [_public(item, feedback_released=True) for item in attempts]
        result["questions"] = questions
        return _public(result, feedback_released=True)

    def objective_save(self, student_id, challenge_key, grade, artifact, expected_revision, version):
        self._require_objective()
        if not isinstance(artifact, str) or len(artifact) > 20000:
            raise ValueError("Invalid objective draft")
        workspace = self._rpc("fsc_objective_workspace", {
            "p_student_id": _identity(student_id), "p_challenge_key": _key(challenge_key),
            "p_grade": _grade(grade), "p_version": _version(version),
        })
        try:
            answers = json.loads(artifact, object_pairs_hook=_unique_pairs)
            validate_answers(workspace["snapshot"], grade, answers)
        except (ValueError, TypeError, KeyError):
            raise ValueError("Invalid objective answers") from None
        result = self._rpc("fsc_objective_save", {
            "p_student_id": _identity(student_id), "p_challenge_key": _key(challenge_key),
            "p_grade": _grade(grade), "p_artifact": artifact,
            "p_revision": _revision(expected_revision), "p_version": _version(version),
        })
        return _public(result)

    def objective_submit(self, student_id, challenge_key, grade, expected_revision, request_id, version):
        self._require_objective()
        if not isinstance(request_id, str) or not 1 <= len(request_id) <= 128:
            raise ValueError("A submission request ID is required")
        params = {
            "p_student_id": _identity(student_id), "p_challenge_key": _key(challenge_key),
            "p_grade": _grade(grade), "p_request_id": request_id, "p_version": _version(version),
        }
        expected_revision = _revision(expected_revision)
        source = self._rpc("fsc_objective_scoring_input", params)
        if source.get("revision") != expected_revision:
            raise RuntimeError("Future Skills record changed or request ID already used")
        replay = source.get("replay")
        if replay is not None:
            if not isinstance(replay, dict):
                raise StorageUnavailable("Objective storage returned an invalid response")
            challenge = replay.get("challenge")
            if (replay.get("status") != "completed"
                    or replay.get("assessment_method") != "OBJECTIVE"
                    or replay.get("request_id") != request_id
                    or replay.get("draft_revision") != expected_revision
                    or replay.get("artifact") != source.get("artifact")
                    or replay.get("question_bank_version") != source.get("bank_version")
                    or replay.get("question_bank_revision") != source.get("bank_revision")
                    or not isinstance(replay.get("id"), str)
                    or not isinstance(replay.get("feedback"), dict)
                    or not isinstance(challenge, dict)
                    or challenge.get("id") != challenge_key
                    or challenge.get("version") != version):
                raise StorageUnavailable("Objective storage returned an invalid response")
            return _public(replay, feedback_released=True)
        try:
            snapshot = source["snapshot"]
            if (snapshot["id"] != challenge_key or snapshot["version"] != version
                    or snapshot["question_bank_version"] != source["bank_version"]):
                raise ValueError("Snapshot identity mismatch")
            answers = json.loads(source["artifact"], object_pairs_hook=_unique_pairs)
            feedback = {"type": "objective", "formal": False, "criteria": [],
                        **grade_answers(snapshot, grade, answers)}
        except (ValueError, TypeError, KeyError, LookupError):
            raise StorageUnavailable("Objective storage returned invalid grading input") from None
        result = self._rpc("fsc_objective_submit", {
            **params, "p_revision": expected_revision, "p_bank_version": source["bank_version"],
            "p_bank_revision": source["bank_revision"], "p_snapshot": snapshot,
            "p_snapshot_hash": source.get("snapshot_hash"), "p_artifact": source["artifact"],
            "p_feedback": feedback,
        })
        if (result.get("status") != "completed"
                or result.get("assessment_method") != "OBJECTIVE"
                or not isinstance(result.get("id"), str)
                or type(result.get("question_bank_version")) is not int
                or result.get("question_bank_version") != source["bank_version"]
                or result.get("question_bank_revision") != source["bank_revision"]
                or result.get("feedback") != feedback):
            raise StorageUnavailable("Objective storage returned an invalid response")
        return _public(result, feedback_released=True)

    def validate_question_bank(self, actor, definition):
        self._require_objective()
        self._require_admin_drafts()
        _identity(actor)
        validate_definition(definition)
        if definition["status"] != "draft":
            raise ValueError("Question bank must be a draft")
        challenge = self.get_challenge_draft(actor, definition["id"], definition["version"])
        if (definition["grade_min"], definition["grade_max"]) != (
            challenge["grade_min"], challenge["grade_max"]
        ):
            raise ValueError("Question bank grade range must match its challenge")
        return {"valid": True}

    def preview_question_bank(self, actor, definition, grade):
        self.validate_question_bank(actor, definition)
        return {
            "id": definition["id"], "version": definition["version"],
            "question_bank_version": definition["question_bank_version"],
            "questions": public_questions(definition, _grade(grade)),
        }

    def save_question_bank(self, actor, definition, expected_revision):
        self.validate_question_bank(actor, definition)
        revision = _revision(expected_revision)
        result = self._rpc("fsc_objective_bank_save", {
            "p_actor": _identity(actor), "p_definition": definition, "p_revision": revision,
        })
        if result.get("revision") != revision + 1 or result.get("definition") != definition:
            raise StorageUnavailable("Objective storage returned an invalid response")
        return result

    def get_question_bank(self, actor, key, version, bank_version):
        self._require_objective()
        self._require_admin_drafts()
        result = self._rpc("fsc_objective_bank_draft", {
            "p_actor": _identity(actor), "p_key": _key(key),
            "p_version": _version(version), "p_bank_version": _version(bank_version),
        })
        try:
            definition = validate_definition(result["definition"])
            if (definition["id"], definition["version"], definition["question_bank_version"]) != (
                key, version, bank_version
            ) or definition["status"] != "draft":
                raise ValueError("Invalid bank identity")
            _version(result["revision"])
        except (ValueError, TypeError, KeyError):
            raise StorageUnavailable("Objective storage returned an invalid response") from None
        return result

    def objective_publish(self, actor, challenge_key, version, revision, expected_active, bank_version, bank_revision):
        self._require_objective()
        self._require_admin_drafts()
        if expected_active is not None:
            expected_active = _version(expected_active)
        revision = _revision(revision)
        challenge = self.get_challenge_draft(actor, challenge_key, version)
        if challenge["revision"] != revision:
            raise RuntimeError("Challenge draft changed; reopen before publishing")
        rubric = self.get_rubric_version(actor, challenge["rubric_id"], challenge["rubric_version"])
        if rubric["status"] != "published":
            raise ValueError("A published rubric version is required")
        draft = self._rpc("fsc_objective_bank_draft", {
            "p_actor": _identity(actor), "p_key": _key(challenge_key),
            "p_version": _version(version), "p_bank_version": _version(bank_version),
        })
        if draft.get("revision") != _version(bank_revision):
            raise RuntimeError("Future Skills record changed or request ID already used")
        try:
            definition = validate_definition(draft["definition"])
            if (definition["id"], definition["version"], definition["question_bank_version"]) != (
                challenge_key, version, bank_version
            ) or definition["status"] != "draft":
                raise ValueError("Invalid bank identity")
            if (definition["grade_min"], definition["grade_max"]) != (
                challenge["grade_min"], challenge["grade_max"]
            ):
                raise ValueError("Question bank grade range mismatch")
        except (ValueError, TypeError, KeyError):
            raise StorageUnavailable("Objective storage returned an invalid snapshot") from None
        return _public(self._rpc("fsc_objective_publish", {
            "p_actor": _identity(actor), "p_key": _key(challenge_key),
            "p_version": _version(version), "p_revision": _revision(revision),
            "p_expected_active": expected_active, "p_bank_version": _version(bank_version),
            "p_bank_revision": _version(bank_revision), "p_definition": definition,
            "p_content": challenge,
        }))

    def objective_result(self, student_id, result_id):
        self._require_objective()
        result = self._rpc("fsc_objective_result", {
            "p_student_id": _identity(student_id), "p_result_id": _identity(result_id),
        })
        if result.get("status") != "completed" or result.get("assessment_method") != "OBJECTIVE":
            raise StorageUnavailable("Objective storage returned an invalid response")
        return _public(result, feedback_released=True)
