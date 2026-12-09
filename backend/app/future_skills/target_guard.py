"""Fail-closed guard for the assessment-only test-project adapter.

This is an accident-prevention control, not an authorization boundary against
an operator able to alter code, DNS, configuration or service-role credentials.
"""
import re
from urllib.parse import urlsplit

from fastapi import HTTPException

# Project documented in the application's OAuth configuration; conservatively
# block it even if an operator describes it as a test project.
DENIED_PROJECTS = frozenset({"dpivlbbyzlbpwnwgajso"})
REF_PATTERN = re.compile(r"[a-z0-9]{20}\Z")


def _url(ref, value, path):
    if not isinstance(value, str):
        return False
    try:
        url = urlsplit(value)
        return (
            url.scheme == "https"
            and url.netloc == f"{ref}.supabase.co"
            and url.path in path
            and not url.query
            and not url.fragment
        )
    except ValueError:
        return False


def require_test_target(env, captured_url, client):
    """Validate both configuration and the shared client's stored endpoints."""
    ref = env.get("FUTURE_SKILLS_APPROVED_TEST_PROJECT_REF", "")
    if (
        env.get("FUTURE_SKILLS_STORAGE") != "supabase_assessment"
        or env.get("FUTURE_SKILLS_TEST_WRITE_OPT_IN") != "true"
        or not isinstance(ref, str)
        or not REF_PATTERN.fullmatch(ref)
        or ref in DENIED_PROJECTS
        or not _url(ref, env.get("SUPABASE_URL"), ("", "/"))
        or not _url(ref, captured_url, ("", "/"))
        or not _url(ref, getattr(client, "supabase_url", None), ("", "/"))
        or not _url(ref, getattr(client, "rest_url", None), ("/rest/v1", "/rest/v1/"))
    ):
        raise HTTPException(status_code=503, detail="Future Skills test storage is not configured")

    # The shared client may already have cached a PostgREST session. Inspect
    # the actual session target, not only the mutable client configuration.
    try:
        rest = client.postgrest
        base = str(rest.base_url)
        session_base = str(rest.session.base_url)
    except Exception:
        raise HTTPException(status_code=503, detail="Future Skills test storage is not configured") from None
    if not _url(ref, base, ("/rest/v1", "/rest/v1/")) or not _url(
        ref, session_base, ("/rest/v1", "/rest/v1/")
    ):
        raise HTTPException(status_code=503, detail="Future Skills test storage is not configured")
