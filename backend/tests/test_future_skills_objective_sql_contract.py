"""Static review checks only; these do not verify PostgreSQL transactions."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "docs/sql/future_skills_objective_review"


def sql(name):
    return (ROOT / name).read_text().lower()


def test_schema_immutable_and_unique_contracts():
    text = sql("00_schema.sql")
    for expected in (
        "do not execute", "unique (student_id, request_id)",
        "unique (workspace_id, draft_revision)",
        "references public.future_skills_objective_banks",
        "fsc_objective_bank_immutable", "fsc_objective_result_immutable",
        "fsc_objective_workspace_immutable", "enable row level security",
    ):
        assert expected in text


def test_grading_has_locked_snapshot_and_service_only_grants():
    text = sql("01_atomic_grading.sql")
    for expected in (
        "do not execute", "create function public.fsc_objective_submit(",
        "pg_advisory_xact_lock", "for update", "b.definition is distinct from p_snapshot",
        "md5(b.definition::text) is distinct from p_snapshot_hash",
        "r.draft_revision <> p_revision", "r.artifact is distinct from p_artifact",
        "insert into public.future_skills_objective_results",
        "insert into public.future_skills_objective_audit",
        "update public.future_skills_objective_workspaces",
        "from public, anon, authenticated, service_role",
        "to service_role", "set search_path = pg_catalog",
        "fsc_objective_guard_project_submission",
    ):
        assert expected in text


def test_publication_checks_and_service_only_grants():
    text = sql("02_atomic_publication.sql")
    for expected in (
        "do not execute", "create function public.fsc_objective_publish(",
        "role::text = 'admin'", "for update", "d.revision <> p_bank_revision",
        "d.definition is distinct from p_definition", "p_expected_active",
        "insert into public.future_skills_objective_banks",
        "insert into public.future_skills_objective_audit",
        "from public, anon, authenticated, service_role",
        "to service_role", "set search_path = pg_catalog",
    ):
        assert expected in text
