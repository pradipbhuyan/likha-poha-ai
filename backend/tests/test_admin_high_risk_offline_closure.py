"""Synthetic characterization; known defects are observations, not requirements."""
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException

from app.routes import admin_ai_settings as legacy
from app.routes import admin_control, admin_payment_logs, admin_support
from app.services import ai_studio_service as studio
from app.services import audit_log_service, auth_service


@pytest.mark.parametrize("provider", list(legacy.ALLOWED_AI_MODELS))
def test_legacy_provider_and_catalog_model_are_accepted(provider):
    data = legacy.UpdateAiSettingsRequest(
        api_enabled=False, provider=provider,
        **{f"{provider}_model": sorted(legacy.ALLOWED_AI_MODELS[provider])[0]},
    )
    legacy._validate_provider_models(data)


@pytest.mark.parametrize("provider", list(legacy.ALLOWED_AI_MODELS))
def test_legacy_rejects_invalid_model_even_for_unselected_provider(provider):
    data = legacy.UpdateAiSettingsRequest(
        api_enabled=True, provider="openai", **{f"{provider}_model": "not-a-model"}
    )
    with pytest.raises(HTTPException) as exc:
        legacy._validate_provider_models(data)
    assert exc.value.status_code == 422
    assert provider in exc.value.detail


def test_legacy_rejects_unregistered_provider():
    with pytest.raises(HTTPException) as exc:
        legacy._validate_provider_models(
            legacy.UpdateAiSettingsRequest(api_enabled=True, provider="synthetic")
        )
    assert exc.value.status_code == 422


@pytest.mark.parametrize(
    ("provider", "key_field", "model_field"),
    [
        ("openai", "openai_api_key", None),
        ("groq", "groq_api_key", "groq_model"),
        ("cerebras", "cerebras_api_key", "cerebras_model"),
        ("gemini", "gemini_api_key", "gemini_model"),
        ("sambanova", "sambanova_api_key", "sambanova_model"),
        ("venice", "venice_api_key", "venice_model"),
        ("ollama_cloud", "ollama_cloud_api_key", "ollama_cloud_model"),
        ("ollama_local", None, "ollama_local_model"),
        ("anthropic", "anthropic_api_key", "anthropic_model"),
    ],
)
def test_studio_registry_save_mapping(monkeypatch, provider, key_field, model_field):
    save = MagicMock(return_value=True)
    client = MagicMock()
    monkeypatch.setattr(studio, "_save_ai_settings", save)
    monkeypatch.setattr(auth_service, "admin_client", client)
    result = studio.save_provider(
        provider, {"api_key": " synthetic-key ", "model": " synthetic-model "}, "admin"
    )
    expected = {}
    if key_field:
        expected[key_field] = "synthetic-key"
    if model_field:
        expected[model_field] = "synthetic-model"
    assert result["success"] is True
    save.assert_called_once_with(expected)
    client.table.assert_called_once_with("ai_provider_configs")


@pytest.mark.parametrize("key", ["", "  ", "••••••••", "••masked"])
def test_studio_blank_or_masked_key_does_not_write_settings(monkeypatch, key):
    save = MagicMock()
    monkeypatch.setattr(studio, "_save_ai_settings", save)
    monkeypatch.setattr(auth_service, "admin_client", MagicMock())
    assert studio.save_provider("openai", {"api_key": key}, "admin")["success"]
    save.assert_not_called()


@pytest.mark.parametrize("failure", ["settings", "metadata"])
def test_studio_independent_write_failure_reports_uncertain_result(monkeypatch, failure):
    save = MagicMock(return_value=failure != "settings")
    client = MagicMock()
    if failure == "metadata":
        client.table.side_effect = RuntimeError("synthetic metadata failure")
    monkeypatch.setattr(studio, "_save_ai_settings", save)
    monkeypatch.setattr(auth_service, "admin_client", client)
    result = studio.save_provider("groq", {"model": "synthetic-model"}, "admin")
    assert result["success"] is False
    assert "partial" in result["message"]
    save.assert_called_once_with({"groq_model": "synthetic-model"})
    if failure == "metadata":
        client.table.assert_called_once_with("ai_provider_configs")
    else:
        client.table.assert_not_called()


def test_missing_target_and_profile_read_failure_are_both_not_found(monkeypatch):
    client = MagicMock()
    monkeypatch.setattr(admin_support, "admin_client", client)
    audit = MagicMock()
    monkeypatch.setattr(admin_support, "write_audit_event", audit)
    execute = client.table.return_value.select.return_value.eq.return_value.limit.return_value.execute
    execute.return_value.data = []
    assert admin_support.support_view_as_user("missing", admin={}) == {
        "success": False, "error": "User not found"
    }
    execute.side_effect = RuntimeError("synthetic read failure")
    assert admin_support.support_view_as_user("missing", admin={}) == {
        "success": False, "error": "User not found"
    }
    audit.assert_not_called()


def test_view_as_downstream_failures_return_null_and_still_audit(monkeypatch):
    monkeypatch.setattr(admin_support, "_safe_one", lambda _: (
        {"id": "student", "username": "synthetic", "role": "student"}, None
    ))
    def fail(*args, **kwargs):
        raise RuntimeError("synthetic failure")
    monkeypatch.setattr(admin_support, "resolve_user_subscription", fail)
    monkeypatch.setattr(admin_control, "build_student_activity", fail)
    audit = MagicMock()
    monkeypatch.setattr(admin_support, "write_audit_event", audit)
    result = admin_support.support_view_as_user(
        "student", admin={"auth_user": SimpleNamespace(id="admin"), "profile": {"id": "admin"}}
    )
    assert result["success"] is True
    assert result["activity"] is None
    assert result["resolved_subscription"] is None
    assert audit.call_args.kwargs["actor_user_id"] == "admin"
    assert audit.call_args.kwargs["target_user_id"] == "student"


def test_invalid_lifecycle_event_does_not_write_audit(monkeypatch):
    audit = MagicMock()
    monkeypatch.setattr(admin_support, "write_audit_event", audit)
    req = admin_support.ImpersonationEventRequest(event_type="other", target_user_id="student")
    result = admin_support.log_impersonation_event(req, admin={})
    assert result["success"] is False
    assert "Invalid event_type" in result["error"]
    audit.assert_not_called()


def test_audit_insert_failure_is_suppressed(monkeypatch, caplog):
    client = MagicMock()
    client.table.return_value.insert.return_value.execute.side_effect = RuntimeError("synthetic")
    monkeypatch.setattr(audit_log_service, "admin_client", client)
    assert audit_log_service.write_audit_event(
        event_type="impersonation.ended", actor_user_id=None, target_user_id="student"
    ) is None
    assert "audit_log.write_failed" in caplog.text
    client.table.assert_called_once_with("platform_audit_logs")


def test_empty_payment_query_has_zero_summary_not_failure_shape(monkeypatch):
    client = MagicMock()
    client.table.return_value.select.return_value.order.return_value.execute.return_value.data = []
    monkeypatch.setattr(admin_payment_logs, "admin_client", client)
    result = admin_payment_logs.get_payment_logs(admin={})
    assert result["payments"] == []
    assert result["summary"]["total_transactions"] == 0
    assert len(result["trends"]) == 12


def test_legacy_new_key_is_trimmed_and_masked_text_is_not_special(monkeypatch):
    client = MagicMock()
    refresh = MagicMock()
    monkeypatch.setattr(legacy, "admin_client", client)
    monkeypatch.setattr(legacy, "_load_ai_settings_row", lambda: {"openai_api_key": "old"})
    from app.services import openai_service
    monkeypatch.setattr(openai_service, "force_refresh_settings", refresh)
    result = legacy.update_ai_settings(
        legacy.UpdateAiSettingsRequest(api_enabled=False, openai_api_key="  ••synthetic  "), admin={}
    )
    assert client.table.return_value.upsert.call_args.args[0]["value"]["openai_api_key"] == "••synthetic"
    assert result["api_key_prefix"] == "••synthetic"
    assert result["key_source"] == "database"
    assert result["api_enabled"] is False
    refresh.assert_called_once_with()


def test_studio_openai_readback_uses_suggested_model_not_saved_setting(monkeypatch):
    from app.services import openai_service
    monkeypatch.setattr(openai_service, "get_effective_settings", lambda: {
        "provider": "openai", "openai_model": "synthetic-saved", "openai_api_key": "synthetic-key",
    })
    client = MagicMock()
    client.table.return_value.select.return_value.execute.return_value.data = []
    monkeypatch.setattr(auth_service, "admin_client", client)
    openai = next(p for p in studio.get_providers() if p["provider_key"] == "openai")
    assert openai["current_model"] == studio.PROVIDER_REGISTRY["openai"]["suggested_models"][0]
    assert openai["current_model"] != "synthetic-saved"
    assert "synthetic-key" not in openai["masked_key"]


@pytest.mark.parametrize("provider", ["ollama_cloud", "ollama_local", "groq"])
def test_studio_url_settings_are_only_written_for_ollama(monkeypatch, provider):
    save = MagicMock(return_value=True)
    client = MagicMock()
    monkeypatch.setattr(studio, "_save_ai_settings", save)
    monkeypatch.setattr(auth_service, "admin_client", client)
    assert studio.save_provider(provider, {"base_url": " synthetic-url "}, "admin")["success"]
    if provider.startswith("ollama_"):
        save.assert_called_once_with({f"{provider}_base_url": "synthetic-url"})
    else:
        save.assert_not_called()
    assert client.table.return_value.upsert.call_args.args[0]["base_url"] == " synthetic-url "


def test_payment_summary_counts_paid_only_and_retains_currency_and_zero(monkeypatch):
    client = MagicMock()
    client.table.return_value.select.return_value.order.return_value.execute.return_value.data = [
        {"status": "paid", "amount": 0, "currency": "USD", "plan_key": "starter",
         "metadata": {"signup_email": "a@example.test"}},
        {"status": "paid", "amount": 25, "currency": "INR", "plan_key": "starter",
         "metadata": {"signup_email": "a@example.test"}},
        {"status": "failed", "amount": 900},
    ]
    monkeypatch.setattr(admin_payment_logs, "admin_client", client)
    result = admin_payment_logs.get_payment_logs(admin={})
    assert result["payments"][0]["amount"] == 0
    assert result["payments"][0]["currency"] == "USD"
    assert result["summary"]["total_revenue"] == 25
    assert result["summary"]["total_transactions"] == 2
    assert result["summary"]["failed_transactions"] == 1
    assert result["summary"]["active_paid_users"] == 1
    assert result["summary"]["plan_distribution"] == {"starter": 2}


@pytest.mark.parametrize("amount", [None, "not-a-number"])
def test_malformed_paid_amount_raises_after_successful_query(monkeypatch, amount):
    client = MagicMock()
    client.table.return_value.select.return_value.order.return_value.execute.return_value = (
        SimpleNamespace(data=[{"status": "paid", "amount": amount}])
    )
    monkeypatch.setattr(admin_payment_logs, "admin_client", client)
    with pytest.raises(TypeError):
        admin_payment_logs.get_payment_logs(admin={})
