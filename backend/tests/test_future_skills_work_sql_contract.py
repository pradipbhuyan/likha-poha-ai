"""Static interface checks only; no SQL execution or RLS verification."""
import re
from pathlib import Path

import pytest

SQL = (Path(__file__).resolve().parents[2] / "docs/sql/20261202_future_skills_work_REVIEW_ONLY.sql").read_text().lower()

CONTRACT = {
    "fsc_work_read": ("uuid", "text", "integer", "integer"),
    "fsc_work_save": ("uuid", "text", "integer", "text", "integer", "integer"),
    "fsc_work_submit": ("uuid", "text", "integer", "integer", "text", "integer"),
    "fsc_work_review": ("uuid", "uuid", "jsonb", "text"),
    "fsc_work_passport": ("uuid",),
    "fsc_work_review_queue": ("uuid",),
}


@pytest.mark.parametrize("name,types", CONTRACT.items())
def test_work_rpc_contract_and_grants(name, types):
    match = re.search(rf"create function public\.{name}\s*\(([^)]*)\)", SQL)
    assert match
    assert tuple(arg.strip().split()[1] for arg in match.group(1).split(",")) == types
    signature = ", ".join(types)
    assert f"revoke all on function public.{name}({signature}) from public, anon, authenticated;" in SQL
    assert f"grant execute on function public.{name}({signature}) to service_role;" in SQL


@pytest.mark.parametrize("name", ["fsc_work_read", "fsc_work_save", "fsc_work_submit", "fsc_work_review"])
def test_mutating_rpc_has_runtime_lock_timeout(name):
    declaration = re.search(rf"create function public\.{name}\s*\([^)]*\)(.*?)as \$\$", SQL, re.S)
    assert declaration
    assert "set lock_timeout = '2s'" in declaration.group(1)


def test_work_proposal_safeguards():
    assert SQL.rstrip().endswith("rollback;")
    assert "unique (student_id, challenge_key, challenge_version)" in SQL
    assert "unique (student_id, request_id)" in SQL
    assert "x.challenge_version = p_version" in SQL
    assert "fsc_conflict specify version" in SQL
    assert "unique (workspace_id, draft_revision)" in SQL
    assert "foreign key (workspace_id, student_id)" in SQL
    assert "fsc_submission_immutable before update or delete" in SQL
    assert "fsc_review_immutable before update or delete" in SQL
    assert "fsc_workspace_binding_immutable before update or delete" in SQL
    assert "workspace history cannot be deleted" in SQL
    assert "fsc_review_audit_immutable before update or delete" in SQL
    assert "insert into public.future_skills_review_audit" in SQL
    assert "pg_advisory_xact_lock" in SQL
    assert "role::text = 'admin'" in SQL
    assert "security definer set search_path = pg_catalog" in SQL
