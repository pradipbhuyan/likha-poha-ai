"""Guarded contract for atomically importing curated unpublished drafts.

This adapter does not make a sequence of table writes.  The required database
integration is one authorization-checking, insert-only transaction RPC.  The
RPC must serialize by manifest digest, return the original result for an exact
retry, and conflict rather than overwrite any existing challenge or rubric.
"""
from app.future_skills.content_manifest import validate_manifest
from app.future_skills.supabase_drafts import StorageUnavailable, _identity

RPC_NAME = "fsc_import_content_drafts"
RESULT_FIELDS = frozenset(("digest", "outcome", "challenge_count", "rubric_count"))
OUTCOMES = frozenset(("imported", "already_imported"))


def _result(value, digest):
    if (
        not isinstance(value, dict)
        or set(value) != RESULT_FIELDS
        or value.get("digest") != digest
        or value.get("outcome") not in OUTCOMES
        or type(value.get("challenge_count")) is not int
        or value["challenge_count"] != 24
        or type(value.get("rubric_count")) is not int
        or value["rubric_count"] != 6
    ):
        raise StorageUnavailable("Future Skills content import returned an invalid response")
    return value


def import_unpublished_drafts(client, actor, manifest):
    """Validate and request one idempotent, unpublished-draft-only import.

    ``actor`` is the authenticated Admin profile UUID bound by the API.  A
    service-role client bypasses RLS, so the RPC must independently verify that
    actor and must never accept a published/reference/archived row. The guarded
    Admin route supplies only the validated checked-in manifest; production
    persistent storage remains disabled.
    """
    actor = _identity(actor)
    prepared = validate_manifest(manifest)
    digest = prepared["sha256"]
    try:
        response = client.rpc(RPC_NAME, {
            "p_actor": actor,
            "p_manifest_digest": digest,
            "p_manifest": prepared,
        }).execute()
    except Exception as exc:
        code = str(getattr(exc, "code", ""))
        message = str(getattr(exc, "message", ""))
        if code == "42501":
            raise PermissionError("Future Skills content import access denied") from None
        if code == "P0001" and message.startswith("FSC_CONFLICT"):
            raise RuntimeError("Future Skills content already exists or the import conflicts") from None
        if code == "22023" and message == "FSC_INVALID":
            raise ValueError("Invalid Future Skills content import") from None
        raise StorageUnavailable("Future Skills content import storage is unavailable") from None
    return _result(getattr(response, "data", None), digest)
