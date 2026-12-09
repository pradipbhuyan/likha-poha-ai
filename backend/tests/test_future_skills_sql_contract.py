"""Static SQL/adapter contract checks; no PostgreSQL or PostgREST is run."""
import re
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.future_skills.engine.compass import ASSESSMENT, QUESTION_IDS
from app.future_skills.supabase_assessments import SupabaseAssessmentStore

SQL_PATH = Path(__file__).resolve().parents[2] / "docs/sql/20261202_future_skills_assessment_REVIEW_ONLY.sql"
STUDENT = "4a4ac71c-4a6f-484c-af5f-157194868a81"
ASSESSMENT_ID = "ccf5240f-d712-4363-bb9c-5485946ae5e6"

# Reviewed PostgREST interface: every argument is mandatory, with no defaults.
RPC_CONTRACT = {
    "fsc_assessment_read": [("p_student_id", "uuid"), ("p_questionnaire_version", "text")],
    "fsc_assessment_complete": [
        ("p_student_id", "uuid"), ("p_grade", "integer"),
        ("p_request_id", "text"), ("p_revision", "integer"),
        ("p_answers", "jsonb"), ("p_result", "jsonb"), ("p_path", "jsonb"),
    ],
    "fsc_assessment_activate": [("p_student_id", "uuid"), ("p_assessment_id", "uuid")],
}


@pytest.mark.parametrize("name", RPC_CONTRACT)
def test_sql_declares_exact_rpc_and_restricted_privileges(name):
    sql = SQL_PATH.read_text().lower()
    match = re.search(rf"create function public\.{name}\s*\(([^)]*)\)", sql)
    assert match is not None
    args = [tuple(item.strip().split()) for item in match.group(1).split(",")]
    assert args == RPC_CONTRACT[name]
    types = ", ".join(arg_type for _, arg_type in args)
    assert f"revoke all on function public.{name}({types}) from public, anon, authenticated;" in sql
    assert f"grant execute on function public.{name}({types}) to service_role;" in sql
    assert "security definer set search_path = pg_catalog" in sql


def test_adapter_sends_sql_contract_arguments():
    client = MagicMock()
    client.rpc.return_value.execute.return_value = SimpleNamespace(data={})
    client.table.return_value.select.return_value.eq.return_value.eq.return_value.lte.return_value.gte.return_value.execute.return_value = SimpleNamespace(data=[])
    store = SupabaseAssessmentStore(client)
    store.read(STUDENT)
    name, params = client.rpc.call_args.args
    assert name == "fsc_assessment_read"
    assert params == {"p_student_id": STUDENT, "p_questionnaire_version": ASSESSMENT["version"]}
    store.complete(STUDENT, dict.fromkeys(QUESTION_IDS, 3), 8, "request-1", 1)
    name, params = client.rpc.call_args.args
    assert name == "fsc_assessment_complete"
    assert list(params) == [arg for arg, _ in RPC_CONTRACT[name]]
    assert params["p_result"]["assessment_version"] == ASSESSMENT["version"]
    assert params["p_result"]["scores"]["tech_ai"] == 50
    store.activate_path(STUDENT, ASSESSMENT_ID)
    name, params = client.rpc.call_args.args
    assert name == "fsc_assessment_activate"
    assert params == {"p_student_id": STUDENT, "p_assessment_id": ASSESSMENT_ID}


def test_proposed_sql_contains_adapter_columns_and_result_keys():
    sql = SQL_PATH.read_text().lower()
    table = sql.split("create table public.future_skills_assessments (", 1)[1].split(
        "create unique index", 1
    )[0]
    for column in ("id", "student_id", "questionnaire_version", "status", "revision",
                   "answers", "grade", "result", "suggested_path", "completion_request_id",
                   "completion_response", "active", "created_at", "completed_at"):
        assert re.search(rf"\b{column}\s+(uuid|text|integer|jsonb|boolean|timestamptz)\b", table)
    for key in ("draft", "history", "latest_completed", "path", "pending_path",
                "progress", "storage", "simulated_publication", "assessment",
                "suggested_path", "requires_path_confirmation"):
        assert f"'{key}'" in sql
    assert "questionnaire_version = p_questionnaire_version" in sql
    assert "v_row.revision <> p_revision" in sql
    assert "pg_advisory_xact_lock" in sql
    assert "where status = 'draft'" in sql
    assert "enable row level security" in sql
    assert sql.rstrip().endswith("rollback;")


def test_additive_pathway_proposal_static_contract():
    sql = (SQL_PATH.parent / "20261202_future_skills_pathways_REVIEW_ONLY.sql").read_text().lower()
    assessment = SQL_PATH.read_text().lower()
    assert sql.rstrip().endswith("rollback;")
    assert "create table public.future_skills_challenge_versions" in sql
    assert "create table public.future_skills_rubric_versions" in sql
    assert "foreign key (rubric_id, rubric_version)" in sql
    assert "where status = 'published'" in sql
    assert "lock table public.future_skills_challenge_versions in share mode" in sql
    assert "set search_path = pg_catalog set lock_timeout = '2s'" in sql
    assert "before update on public.future_skills_assessments" in sql
    assert "raise exception 'published challenge versions are immutable'" in sql
    assert "raise exception 'rubric versions are immutable'" in sql
    assert "revoke all on public.future_skills_challenge_versions from public, anon, authenticated" in sql
    assert "grant select on public.future_skills_challenge_versions to service_role" in sql
    match = re.search(r"create function public\.fsc_assessment_completion_recover\s*\(([^)]*)\)", sql)
    assert match is not None
    assert [tuple(item.strip().split()) for item in match.group(1).split(",")] == [
        ("p_student_id", "uuid"), ("p_grade", "integer"),
        ("p_request_id", "text"), ("p_answers", "jsonb"),
    ]
    assert re.search(
        r"revoke all on function public\.fsc_assessment_completion_recover"
        r"\(uuid, integer, text, jsonb\)\s+from public, anon, authenticated;",
        sql,
    )
    assert re.search(
        r"grant execute on function public\.fsc_assessment_completion_recover"
        r"\(uuid, integer, text, jsonb\)\s+to service_role;",
        sql,
    )
    assert "'suggested_path', suggested_path" in assessment
    assert "pg_advisory_xact_lock" in assessment
