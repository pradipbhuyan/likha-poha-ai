"""Offline contract tests for the unwired curated draft importer."""
from copy import deepcopy
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock
from uuid import uuid4

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from app.future_skills.content_import import import_unpublished_drafts
from app.future_skills.content_manifest import load_curated_manifest, validate_manifest
from app.future_skills.supabase_assessments import SupabaseAssessmentStore
from app.future_skills.supabase_drafts import StorageUnavailable
from app.routes.future_skills import get_store
from app.routes.future_skills_admin import router
from app.services.auth_service import require_admin


class RpcError(Exception):
    def __init__(self, code, message):
        self.code = code
        self.message = message


class Client:
    def __init__(self, result=None, error=None):
        self.result = result
        self.error = error
        self.calls = []

    def rpc(self, name, params):
        self.calls.append((name, params))
        return self

    def execute(self):
        if self.error:
            raise self.error
        return SimpleNamespace(data=self.result)


def response(manifest, outcome="imported"):
    return {
        "digest": manifest["sha256"], "outcome": outcome,
        "challenge_count": 24, "rubric_count": 6,
    }


def test_staged_import_contract_matches_adapter_and_seed():
    """Text checks only; they do not verify SQL syntax or transaction behavior."""
    release = Path(__file__).resolve().parents[2] / "docs/sql/future_skills_release"
    sql = (release / "06a_seed_audit.sql").read_text().lower()
    seed = (release / "07_seed_drafts.psql").read_text().lower()
    challenge = (release / "05_challenge_drafts.sql").read_text().lower()
    assert "p_actor uuid, p_manifest_digest text, p_manifest jsonb" in sql
    assert "create function public.fsc_import_content_drafts(" in sql
    assert "grant execute on function public.fsc_import_content_drafts(uuid,text,jsonb)" in sql
    assert "insert into public.future_skills_rubric_drafts" in sql
    assert "insert into public.future_skills_rubric_draft_history" in sql
    assert "public.fsc_admin_draft(p_actor, 'create', 'challenge'" in sql
    assert "'already_imported'" in sql
    assert "previous is distinct from p_manifest" in sql
    assert "insert into public.future_skills_content_seed_audit" in sql
    assert "public.fsc_import_content_drafts(" in seed
    assert "public.future_skills_rubric_drafts d" in challenge
    assert "d.published_at is null" in challenge
    assert "do not execute" in sql and "do not execute" in seed


def test_import_route_binds_admin_and_requires_confirmation():
    actor = str(uuid4())
    manifest = load_curated_manifest()
    rpc = MagicMock()
    rpc.rpc.return_value.execute.return_value = SimpleNamespace(data=response(manifest))
    store = SupabaseAssessmentStore(rpc, admin_drafts_enabled=True)
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[require_admin] = lambda: {
        "auth_user": SimpleNamespace(id=actor), "profile": {"id": actor},
    }
    with TestClient(app) as client:
        url = "/api/admin/future-skills/content/import"
        assert client.post(url, json={"confirm": False}).status_code == 400
        assert client.post(url, json={"confirm": True, "actor": actor}).status_code == 422
        assert client.post(url, json={"confirm": "true"}).status_code == 422
        rpc.rpc.assert_not_called()
        result = client.post(url, json={"confirm": True})
        assert result.status_code == 200
        assert result.json() == response(manifest)
        rpc.rpc.assert_called_once_with("fsc_import_content_drafts", {
            "p_actor": actor, "p_manifest_digest": manifest["sha256"],
            "p_manifest": manifest,
        })

        app.dependency_overrides[require_admin] = lambda: {
            "auth_user": SimpleNamespace(id=actor), "profile": {"id": str(uuid4())},
        }
        assert client.post(url, json={"confirm": True}).status_code == 403
        app.dependency_overrides[require_admin] = lambda: (_ for _ in ()).throw(
            HTTPException(status_code=403, detail="Not admin")
        )
        assert client.post(url, json={"confirm": True}).status_code == 403

        app.dependency_overrides[require_admin] = lambda: {
            "auth_user": SimpleNamespace(id=actor), "profile": {"id": actor},
        }
        app.dependency_overrides[get_store] = lambda: SupabaseAssessmentStore(rpc)
        assert client.post(url, json={"confirm": True}).status_code == 503
        assert rpc.rpc.call_count == 1


@pytest.mark.parametrize("error,status", (
    (RpcError("P0001", "FSC_CONFLICT existing"), 409),
    (RpcError("XX000", "database unavailable"), 503),
))
def test_import_route_reports_conflict_and_storage_failure(error, status):
    actor = str(uuid4())
    rpc = MagicMock()
    rpc.rpc.return_value.execute.side_effect = error
    store = SupabaseAssessmentStore(rpc, admin_drafts_enabled=True)
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_store] = lambda: store
    app.dependency_overrides[require_admin] = lambda: {
        "auth_user": SimpleNamespace(id=actor), "profile": {"id": actor},
    }
    with TestClient(app) as client:
        result = client.post("/api/admin/future-skills/content/import", json={"confirm": True})
    assert result.status_code == status
    assert rpc.rpc.call_count == 1


def test_import_is_one_atomic_rpc_with_validated_draft_manifest():
    manifest = load_curated_manifest()
    actor = str(uuid4())
    client = Client(response(manifest))
    assert import_unpublished_drafts(client, actor, manifest) == response(manifest)
    assert client.calls == [("fsc_import_content_drafts", {
        "p_actor": actor, "p_manifest_digest": manifest["sha256"], "p_manifest": manifest,
    })]
    assert all(item["status"] == "draft" for item in manifest["challenges"] + manifest["rubrics"])


def test_exact_retry_is_an_explicit_idempotent_result():
    manifest = load_curated_manifest()
    client = Client(response(manifest, "already_imported"))
    result = import_unpublished_drafts(client, uuid4(), manifest)
    assert result["outcome"] == "already_imported"
    assert len(client.calls) == 1


@pytest.mark.parametrize("change", ("digest", "published", "revision", "extra"))
def test_manifest_is_revalidated_before_any_rpc(change):
    manifest = deepcopy(load_curated_manifest())
    if change == "digest":
        manifest["sha256"] = "0" * 64
    elif change == "published":
        manifest["challenges"][0]["status"] = "published"
    elif change == "revision":
        manifest["rubrics"][0]["revision"] = 1
    else:
        manifest["unexpected"] = True
    client = Client()
    with pytest.raises(ValueError):
        import_unpublished_drafts(client, uuid4(), manifest)
    assert client.calls == []


def test_validate_manifest_returns_a_copy():
    manifest = load_curated_manifest()
    validated = validate_manifest(manifest)
    validated["challenges"][0]["title"] = "changed"
    assert manifest["challenges"][0]["title"] != "changed"


@pytest.mark.parametrize("error,expected", (
    (RpcError("42501", "denied"), PermissionError),
    (RpcError("P0001", "FSC_CONFLICT duplicate"), RuntimeError),
    (RpcError("22023", "FSC_INVALID"), ValueError),
    (RpcError("XX000", "failure"), StorageUnavailable),
))
def test_rpc_failures_fail_closed(error, expected):
    manifest = load_curated_manifest()
    with pytest.raises(expected):
        import_unpublished_drafts(Client(error=error), uuid4(), manifest)


@pytest.mark.parametrize("bad", (
    None,
    {"digest": "wrong", "outcome": "imported", "challenge_count": 24, "rubric_count": 6},
    {"digest": "placeholder", "outcome": "published", "challenge_count": 24, "rubric_count": 6},
))
def test_invalid_rpc_success_is_not_accepted(bad):
    manifest = load_curated_manifest()
    if isinstance(bad, dict) and bad["digest"] == "placeholder":
        bad["digest"] = manifest["sha256"]
    with pytest.raises(StorageUnavailable):
        import_unpublished_drafts(Client(bad), uuid4(), manifest)
