"""Guarded service-role RPC adapter for Admin draft authoring.

API authentication binds the actor; service role bypasses RLS. Mutations and
publication are delegated to guarded, transactional database RPCs.
"""
import re

from app.future_skills.content_import import import_unpublished_drafts
from app.future_skills.content_manifest import load_curated_manifest
from app.future_skills.studio import MemoryStudioStore
from app.future_skills.supabase_drafts import StorageUnavailable, _identity

RUBRICS = frozenset(("tech_ai", "creativity", "communication", "enterprise", "analysis", "collaboration"))


def _number(value, *, minimum=0):
    if type(value) is not int or value < minimum:
        raise ValueError("Invalid version or revision")
    return value


def _challenge(definition):
    if not isinstance(definition, dict):
        raise ValueError("Challenge must be an object")
    if set(definition) != {
        "id", "version", "revision", "rubric_version", "title", "track",
        "secondary_categories", "grade_min", "grade_max", "level", "estimated_minutes",
        "status", "scenario", "deliverable", "success_criteria", "rubric_id", "student_steps",
    }:
        raise ValueError("Challenge must contain exactly the supported fields")
    _number(definition["revision"])
    _number(definition["rubric_version"], minimum=1)
    if definition["status"] != "draft":
        raise ValueError("Only drafts may be saved")
    if (not isinstance(definition["rubric_id"], str)
            or definition["rubric_id"] not in RUBRICS
            or definition["rubric_id"] != definition["track"]):
        raise ValueError("The rubric must match the challenge track")
    validator = MemoryStudioStore.__new__(MemoryStudioStore)
    validator._rubrics = {definition["rubric_id"]: {
        "criteria": [{"weight": 25}] * 4,
    }}
    validator._validate_challenge({
        key: value for key, value in definition.items()
        if key not in ("revision", "rubric_version")
    })
    return definition


def _challenge_key(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Z][A-Z0-9_-]{1,31}", value):
        raise ValueError("Invalid challenge ID")
    return value


def _stored_challenge(result, key=None, version=None, revision=None):
    try:
        _challenge(result)
        if (key is not None and result["id"] != key
                or version is not None and result["version"] != version
                or revision is not None and result["revision"] != revision):
            raise ValueError("Unexpected challenge identity or revision")
    except (ValueError, TypeError, KeyError):
        raise StorageUnavailable("Future Skills storage returned an invalid response") from None
    return result


def _rubric_id(value):
    if not isinstance(value, str) or value not in RUBRICS:
        raise ValueError("Unknown rubric")
    return value


def _stored_rubric(item, *, key=None, version=None, revision=None, status=None):
    try:
        if not isinstance(item, dict) or set(item) != {"id", "version", "revision", "status", "criteria"}:
            raise ValueError("Invalid rubric")
        _rubric_id(item["id"])
        _number(item["version"], minimum=1)
        _number(item["revision"])
        if item["status"] not in ("draft", "reference", "published", "archived"):
            raise ValueError("Invalid status")
        MemoryStudioStore._validate_rubric_criteria(item["criteria"])
        if ((key is not None and item["id"] != key)
                or (version is not None and item["version"] != version)
                or (revision is not None and item["revision"] != revision)
                or (status is not None and item["status"] != status)):
            raise ValueError("Unexpected rubric")
    except (ValueError, TypeError, KeyError):
        raise StorageUnavailable("Future Skills storage returned an invalid response") from None
    return item


class SupabaseAdminDraftMixin:
    """Admin authoring methods; callers must authenticate and bind the actor."""

    def _require_admin_drafts(self):
        if not getattr(self, "admin_drafts_enabled", False):
            raise StorageUnavailable("Future Skills admin draft storage is not configured")

    def _admin_draft(self, actor, action, kind=None, key=None, version=None, revision=None, content=None):
        self._require_admin_drafts()
        try:
            return self._rpc("fsc_admin_draft", {
                "p_actor": _identity(actor), "p_action": action, "p_kind": kind,
                "p_key": key, "p_version": version, "p_revision": revision, "p_content": content,
            })
        except RuntimeError:
            raise RuntimeError("Draft changed or already exists; reopen it before saving") from None

    def import_curated_drafts(self, actor):
        """Import only the checked-in, validated package through one RPC."""
        self._require_admin_drafts()
        return import_unpublished_drafts(self.client, actor, load_curated_manifest())

    def list_challenge_drafts(self, actor):
        result = self._admin_draft(actor, "list", "challenge")
        items = result.get("items")
        if not isinstance(items, list):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return {"items": [_stored_challenge(item) for item in items]}

    def list_challenge_versions(self, actor):
        result = self._admin_draft(actor, "list_versions", "challenge")
        items = result.get("items")
        if not isinstance(items, list):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        for item in items:
            if not isinstance(item, dict) or item.get("status") not in ("draft", "published", "archived"):
                raise StorageUnavailable("Future Skills storage returned an invalid response")
            _stored_challenge({**item, "status": "draft"})
        return {"items": items}

    def get_challenge_draft(self, actor, key, version=1):
        key = _challenge_key(key)
        version = _number(version, minimum=1)
        return _stored_challenge(
            self._admin_draft(actor, "get", "challenge", key, version), key, version
        )

    def challenge_draft_revision(self, actor, key, version=1):
        draft = self.get_challenge_draft(actor, key, version)
        return {"id": draft["id"], "version": draft["version"], "revision": draft["revision"]}

    def validate_challenge_draft(self, actor, definition):
        self._require_admin_drafts()
        _identity(actor)
        _challenge(definition)
        return {"valid": True}

    def _admin_rubric(self, actor, action, key=None, version=None, revision=None, criteria=None):
        self._require_admin_drafts()
        try:
            return self._rpc("fsc_admin_rubric", {
                "p_actor": _identity(actor), "p_action": action, "p_key": key,
                "p_version": version, "p_revision": revision, "p_criteria": criteria,
            })
        except RuntimeError:
            raise RuntimeError("Rubric draft changed or already exists; reopen before saving") from None

    def list_rubric_versions(self, actor):
        result = self._admin_rubric(actor, "list")
        if not isinstance(result.get("items"), list):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return {"items": [_stored_rubric(item) for item in result["items"]]}

    def get_rubric_version(self, actor, rubric_id, version):
        rubric_id = _rubric_id(rubric_id)
        version = _number(version, minimum=1)
        return _stored_rubric(self._admin_rubric(actor, "get", rubric_id, version),
                              key=rubric_id, version=version)

    def validate_rubric_draft(self, actor, rubric_id, criteria):
        self._require_admin_drafts()
        _identity(actor)
        _rubric_id(rubric_id)
        MemoryStudioStore._validate_rubric_criteria(criteria)
        return {"valid": True}

    def create_rubric_version(self, actor, rubric_id, criteria):
        self.validate_rubric_draft(actor, rubric_id, criteria)
        result = self._admin_rubric(actor, "create", rubric_id, revision=0, criteria=criteria)
        return _stored_rubric(result, key=rubric_id, revision=0, status="draft")

    def clone_rubric_version(self, actor, rubric_id, version):
        rubric_id = _rubric_id(rubric_id)
        version = _number(version, minimum=1)
        result = _stored_rubric(
            self._admin_rubric(actor, "clone", rubric_id, version),
            key=rubric_id, revision=0, status="draft",
        )
        if result["version"] <= version:
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return result

    def save_rubric_draft(self, actor, rubric_id, version, revision, criteria):
        self.validate_rubric_draft(actor, rubric_id, criteria)
        version = _number(version, minimum=1)
        revision = _number(revision)
        result = self._admin_rubric(actor, "save", rubric_id, version, revision, criteria)
        return _stored_rubric(result, key=rubric_id, version=version,
                              revision=revision + 1, status="draft")

    def publish_rubric(self, actor, rubric_id, version, revision, expected_active=None):
        rubric_id = _rubric_id(rubric_id)
        version = _number(version, minimum=1)
        revision = _number(revision)
        if expected_active is not None:
            expected_active = _number(expected_active, minimum=1)
        draft = self.get_rubric_version(actor, rubric_id, version)
        if draft["status"] != "draft" or draft["revision"] != revision:
            raise RuntimeError("Rubric draft changed; reopen before publishing")
        if any(item["weight"] <= 0 for item in draft["criteria"]):
            raise ValueError("Published rubric weights must be positive")
        try:
            result = self._rpc("fsc_publish_rubric", {
                "p_actor": _identity(actor), "p_key": rubric_id,
                "p_version": version, "p_revision": revision,
                "p_criteria": draft["criteria"], "p_expected_active": expected_active,
            })
        except RuntimeError:
            raise RuntimeError("Rubric publication conflicts with current state") from None
        result = _stored_rubric(result, key=rubric_id, version=version, revision=revision, status="published")
        if result["criteria"] != draft["criteria"]:
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return result

    def rubric_history(self, actor, rubric_id, version):
        result = self._admin_rubric(actor, "history", _rubric_id(rubric_id),
                                    _number(version, minimum=1))
        if not isinstance(result.get("items"), list):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        for entry in result["items"]:
            if not isinstance(entry, dict) or not isinstance(entry.get("content"), dict):
                raise StorageUnavailable("Future Skills storage returned an invalid response")
            _stored_rubric(entry["content"], key=rubric_id, version=version, status="draft")
        return result

    def rubric_revision(self, actor, rubric_id, version):
        item = self.get_rubric_version(actor, rubric_id, version)
        return {key: item[key] for key in ("id", "version", "revision", "status")}

    def studio_snapshot(self, actor):
        return {
            "challenges": self.list_challenge_versions(actor)["items"],
            "rubrics": self.list_rubric_versions(actor)["items"],
            "storage": "supabase",
            "capabilities": ["drafts"] + (["review"] if self.work_enabled else []),
        }

    def create_challenge(self, actor, definition):
        definition = _challenge(definition)
        if definition["version"] != 1 or definition["revision"] != 0:
            raise ValueError("New challenges must start at version 1, revision 0")
        result = self._admin_draft(actor, "create", "challenge", definition["id"], 1, 0, definition)
        return _stored_challenge(result, definition["id"], 1, 0)

    def save_challenge(self, actor, definition):
        definition = _challenge(definition)
        result = self._admin_draft(actor, "save", "challenge", definition["id"],
                                   definition["version"], definition["revision"], definition)
        return _stored_challenge(result, definition["id"], definition["version"], definition["revision"] + 1)

    def clone_version(self, actor, key, version):
        key = _challenge_key(key)
        version = _number(version, minimum=1)
        result = _stored_challenge(
            self._admin_draft(actor, "clone", "challenge", key, version), key, revision=0
        )
        if result["version"] <= version:
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return result

    def retire(self, actor, key, version):
        self._require_admin_drafts()
        key = _challenge_key(key)
        version = _number(version, minimum=1)
        result = self._rpc("fsc_retire_challenge", {
            "p_actor": _identity(actor), "p_key": key, "p_version": version,
        })
        if not isinstance(result, dict) or result.get("status") != "archived":
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        _stored_challenge({**result, "status": "draft"}, key, version)
        return result

    def publish(self, actor, key, version, revision, expected_active=None):
        key = _challenge_key(key)
        version = _number(version, minimum=1)
        revision = _number(revision)
        if expected_active is not None:
            expected_active = _number(expected_active, minimum=1)
        try:
            draft = self.get_challenge_draft(actor, key, version)
        except LookupError:
            versions = self.list_challenge_versions(actor)["items"]
            if any(item["id"] == key and item["version"] == version and item["status"] == "published"
                   for item in versions):
                raise RuntimeError("Challenge is already published") from None
            raise
        if draft["revision"] != revision:
            raise RuntimeError("Challenge draft changed; reopen before publishing")
        rubric = self.get_rubric_version(actor, draft["rubric_id"], draft["rubric_version"])
        if rubric["status"] != "published":
            raise ValueError("A published rubric version is required")
        try:
            result = self._rpc("fsc_publish_challenge", {
                "p_actor": _identity(actor), "p_key": key, "p_version": version,
                "p_revision": revision, "p_content": draft, "p_expected_active": expected_active,
            })
        except RuntimeError:
            raise RuntimeError("Challenge publication conflicts with current state") from None
        expected = {**draft, "status": "published"}
        if result != expected:
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return result

    def draft_history(self, actor, kind, key, version):
        if kind != "challenge":
            raise ValueError("Invalid content type")
        result = self._admin_draft(actor, "history", kind, _challenge_key(key), _number(version, minimum=1))
        if not isinstance(result.get("items"), list):
            raise StorageUnavailable("Future Skills storage returned an invalid response")
        return result
