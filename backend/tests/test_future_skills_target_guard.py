"""Offline checks: no Supabase operations or network requests."""
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.future_skills.target_guard import require_test_target

REF = "abcdefghijklmnopqrst"
URL = f"https://{REF}.supabase.co"
PROD = "dpivlbbyzlbpwnwgajso"


def settings():
    return {
        "FUTURE_SKILLS_STORAGE": "supabase_assessment",
        "FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF": REF,
        "FUTURE_SKILLS_TEST_WRITE_OPT_IN": "true",
        "SUPABASE_URL": URL,
    }


def test_valid_synthetic_target():
    require_test_target(settings(), URL, SimpleNamespace(
        supabase_url=URL + "/", rest_url=URL + "/rest/v1",
        postgrest=SimpleNamespace(
            base_url=URL + "/rest/v1", session=SimpleNamespace(base_url=URL + "/rest/v1/")
        ),
    ))


@pytest.mark.parametrize("base,session_base", [
    ("https://bbbbbbbbbbbbbbbbbbbb.supabase.co/rest/v1", URL + "/rest/v1/"),
    (URL + "/rest/v1", "https://bbbbbbbbbbbbbbbbbbbb.supabase.co/rest/v1/"),
])
def test_cached_endpoint_mismatch_is_rejected(base, session_base):
    client = SimpleNamespace(
        supabase_url=URL, rest_url=URL + "/rest/v1",
        postgrest=SimpleNamespace(base_url=base, session=SimpleNamespace(base_url=session_base)),
    )
    with pytest.raises(HTTPException):
        require_test_target(settings(), URL, client)


@pytest.mark.parametrize("key,value", [
    ("FUTURE_SKILLS_STORAGE", None),
    ("FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF", None),
    ("FUTURE_SKILLS_TEST_WRITE_OPT_IN", None),
    ("FUTURE_SKILLS_TEST_WRITE_OPT_IN", "TRUE"),
    ("FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF", "short"),
    ("FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF", "bbbbbbbbbbbbbbbbbbbb"),
    ("SUPABASE_URL", "http://abcdefghijklmnopqrst.supabase.co"),
    ("SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co.evil.example"),
    ("SUPABASE_URL", "https://u:p@abcdefghijklmnopqrst.supabase.co"),
    ("SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co:443"),
    ("SUPABASE_URL", "https://abcdefghijklmnopqrst.supabase.co/?x=y"),
])
def test_invalid_settings_fail_closed(key, value):
    env = settings()
    if value is None:
        del env[key]
    else:
        env[key] = value
    client = MagicMock(supabase_url=URL, rest_url=URL + "/rest/v1")
    with pytest.raises(HTTPException) as error:
        require_test_target(env, URL, client)
    assert error.value.status_code == 503
    client.rpc.assert_not_called()
    client.table.assert_not_called()


def test_documented_project_is_blocked_even_with_opt_in():
    url = f"https://{PROD}.supabase.co"
    env = settings()
    env["FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF"] = PROD
    env["SUPABASE_URL"] = url
    with pytest.raises(HTTPException):
        require_test_target(env, url, SimpleNamespace(
            supabase_url=url, rest_url=url + "/rest/v1"
        ))


@pytest.mark.parametrize("captured,client_url,rest_url", [
    ("https://bbbbbbbbbbbbbbbbbbbb.supabase.co", URL, URL + "/rest/v1"),
    (URL, "https://bbbbbbbbbbbbbbbbbbbb.supabase.co", URL + "/rest/v1"),
    (URL, URL, "https://bbbbbbbbbbbbbbbbbbbb.supabase.co/rest/v1"),
    (URL, URL, None),
])
def test_actual_client_target_must_match(captured, client_url, rest_url):
    with pytest.raises(HTTPException):
        require_test_target(settings(), captured, SimpleNamespace(
            supabase_url=client_url, rest_url=rest_url
        ))
