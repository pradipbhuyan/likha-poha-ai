"""Offline characterization of the existing legacy AI settings writer.

These assertions document current behavior, including field loss; they do not
endorse it or establish database persistence or HTTP authorization.
"""

from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.routes import admin_ai_settings as legacy
from app.services import ai_studio_service, auth_service, openai_service


@pytest.fixture
def writer(monkeypatch):
    client = MagicMock()
    refresh = MagicMock()
    monkeypatch.setattr(legacy, "admin_client", client)
    monkeypatch.setattr(openai_service, "force_refresh_settings", refresh)
    return client, refresh


def test_blank_keys_are_preserved_but_unknown_fields_are_omitted(writer, monkeypatch):
    client, refresh = writer
    monkeypatch.setattr(legacy, "_load_ai_settings_row", lambda: {
        "openai_api_key": "synthetic-old-openai",
        "gemini_api_key": "synthetic-old-gemini",
        "fallback_provider": "synthetic-fallback",
        "unknown_field": {"synthetic": True},
    })
    result = legacy.update_ai_settings(
        legacy.UpdateAiSettingsRequest(api_enabled=False, openai_api_key=" ", gemini_api_key=""),
        admin={},
    )
    kwargs = client.table.return_value.upsert.call_args
    assert client.table.call_args.args == ("admin_settings",)
    assert kwargs.kwargs == {"on_conflict": "key"}
    written = kwargs.args[0]
    assert written["key"] == "ai_settings"
    assert written["value"]["api_enabled"] is False
    assert written["value"]["openai_api_key"] == "synthetic-old-openai"
    assert written["value"]["gemini_api_key"] == "synthetic-old-gemini"
    assert "fallback_provider" not in written["value"]
    assert "unknown_field" not in written["value"]
    assert result["success"] is True
    assert result["api_key_prefix"] == "synthetic-ol"
    refresh.assert_called_once_with()


def test_read_failure_is_treated_as_missing_row_and_still_upserts(writer):
    client, refresh = writer
    client.table.return_value.select.return_value.eq.return_value.limit.return_value.execute.side_effect = (
        RuntimeError("synthetic read failure")
    )
    result = legacy.update_ai_settings(legacy.UpdateAiSettingsRequest(api_enabled=True), admin={})
    written = client.table.return_value.upsert.call_args.args[0]["value"]
    assert written["openai_api_key"] == ""
    assert written["gemini_api_key"] == ""
    assert result["success"] is True
    refresh.assert_called_once_with()


def test_invalid_model_is_rejected_before_read_or_write(writer):
    client, refresh = writer
    with pytest.raises(HTTPException) as exc:
        legacy.update_ai_settings(
            legacy.UpdateAiSettingsRequest(api_enabled=True, gemini_model="synthetic-invalid"),
            admin={},
        )
    assert exc.value.status_code == 422
    client.table.assert_not_called()
    refresh.assert_not_called()


def test_studio_merge_preserves_unknown_and_fallback_fields(monkeypatch):
    client = MagicMock()
    refresh = MagicMock()
    monkeypatch.setattr(auth_service, "admin_client", client)
    monkeypatch.setattr(openai_service, "force_refresh_settings", refresh)
    monkeypatch.setattr(ai_studio_service, "_get_ai_settings", lambda: {
        "fallback_provider": "synthetic-fallback",
        "unknown_field": {"synthetic": True},
        "api_enabled": True,
    })

    assert ai_studio_service._save_ai_settings({"api_enabled": False}) is True
    written = client.table.return_value.upsert.call_args.args[0]
    assert written == {
        "key": "ai_settings",
        "value": {
            "fallback_provider": "synthetic-fallback",
            "unknown_field": {"synthetic": True},
            "api_enabled": False,
        },
    }
    refresh.assert_called_once_with()


def test_studio_provider_stops_after_settings_failure(monkeypatch):
    client = MagicMock()
    save_settings = MagicMock(return_value=False)
    monkeypatch.setattr(auth_service, "admin_client", client)
    monkeypatch.setattr(ai_studio_service, "_save_ai_settings", save_settings)

    result = ai_studio_service.save_provider(
        "openai",
        {"api_key": "synthetic-new-key", "set_as_fallback": True},
        "synthetic-admin",
    )
    assert result["success"] is False
    assert "partial" in result["message"]
    save_settings.assert_called_once_with({"openai_api_key": "synthetic-new-key"})
    client.table.assert_not_called()


@pytest.mark.parametrize("invalid_value", ["read_error", "malformed"])
def test_studio_failed_or_invalid_settings_read_never_upserts(monkeypatch, invalid_value):
    client = MagicMock()
    read = client.table.return_value.select.return_value.eq.return_value.limit.return_value.execute
    if invalid_value == "read_error":
        read.side_effect = RuntimeError("synthetic read failure")
    else:
        read.return_value.data = [{"value": ["invalid"]}]
    monkeypatch.setattr(auth_service, "admin_client", client)

    assert ai_studio_service._save_ai_settings({"api_enabled": False}) is False
    client.table.return_value.upsert.assert_not_called()


@pytest.mark.parametrize("field", ["set_as_primary", "set_as_fallback"])
def test_studio_switch_failure_reports_partial_write(monkeypatch, field):
    client = MagicMock()
    monkeypatch.setattr(auth_service, "admin_client", client)
    monkeypatch.setattr(ai_studio_service, "_save_ai_settings", MagicMock(return_value=False))

    result = ai_studio_service.save_provider("openai", {field: True}, "synthetic-admin")
    assert result["success"] is False
    assert "partial" in result["message"]
    client.table.return_value.upsert.return_value.execute.assert_called_once_with()


@pytest.mark.parametrize("key", [
    "openai_api_key", "venice_api_key", "groq_api_key", "cerebras_api_key",
    "gemini_api_key", "sambanova_api_key", "nvidia_api_key", "ollama_cloud_api_key",
])
def test_each_blank_provider_key_preserves_existing_value(writer, monkeypatch, key):
    client, _ = writer
    monkeypatch.setattr(legacy, "_load_ai_settings_row", lambda: {key: "synthetic-old"})
    legacy.update_ai_settings(
        legacy.UpdateAiSettingsRequest(api_enabled=True, **{key: "  "}), admin={}
    )
    assert client.table.return_value.upsert.call_args.args[0]["value"][key] == "synthetic-old"


def test_venice_model_is_discarded_by_legacy_writer(writer, monkeypatch):
    client, _ = writer
    monkeypatch.setattr(legacy, "_load_ai_settings_row", lambda: {"venice_model": "existing"})
    legacy.update_ai_settings(legacy.UpdateAiSettingsRequest(api_enabled=True), admin={})
    # Existing field loss, not a desired compatibility requirement.
    assert client.table.return_value.upsert.call_args.args[0]["value"]["venice_model"] == ""


def test_refresh_failure_propagates_after_upsert(writer, monkeypatch):
    client, refresh = writer
    monkeypatch.setattr(legacy, "_load_ai_settings_row", lambda: {})
    refresh.side_effect = RuntimeError("synthetic refresh failure")
    with pytest.raises(RuntimeError, match="synthetic refresh failure"):
        legacy.update_ai_settings(legacy.UpdateAiSettingsRequest(api_enabled=True), admin={})
    client.table.return_value.upsert.return_value.execute.assert_called_once_with()


def test_failed_upsert_returns_500_without_cache_refresh(writer, monkeypatch):
    client, refresh = writer
    monkeypatch.setattr(legacy, "_load_ai_settings_row", lambda: {})
    client.table.return_value.upsert.return_value.execute.side_effect = RuntimeError(
        "synthetic write failure"
    )
    with pytest.raises(HTTPException) as exc:
        legacy.update_ai_settings(legacy.UpdateAiSettingsRequest(api_enabled=True), admin={})
    assert exc.value.status_code == 500
    assert "synthetic write failure" in exc.value.detail
    refresh.assert_not_called()
