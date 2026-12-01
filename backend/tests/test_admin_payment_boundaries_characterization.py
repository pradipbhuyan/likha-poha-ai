"""Hermetic payment-report observations; defects are not approved behavior."""
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from app.routes import admin_payment_logs as report


@pytest.fixture
def mock_report(monkeypatch):
    client = MagicMock()
    monkeypatch.setattr(report, "admin_client", client)
    execute = client.table.return_value.select.return_value.order.return_value.execute
    return execute


def test_year_boundary_aggregates_paid_rows_without_currency_conversion(mock_report, monkeypatch):
    import datetime as datetime_module

    class FixedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 1, 15, tzinfo=timezone.utc)

    monkeypatch.setattr(datetime_module, "datetime", FixedDatetime)
    mock_report.return_value.data = [
        {"status": "paid", "amount": 10, "currency": "USD", "created_at": "2025-12-31T23:59:59Z"},
        {"status": "paid", "amount": 20, "currency": "INR", "created_at": "2026-01-01T00:00:00Z"},
        {"status": "paid", "created_at": "2026-01-10T00:00:00Z"},
        {"status": "failed", "amount": 900, "created_at": "2026-01-10T00:00:00Z"},
    ]
    result = report.get_payment_logs(admin={})
    assert result["summary"]["monthly_revenue"] == 20
    assert result["summary"]["total_revenue"] == 30
    assert result["summary"]["total_transactions"] == 3
    assert result["summary"]["failed_transactions"] == 1
    assert result["payments"][0]["currency"] == "USD"
    assert result["payments"][2]["amount"] == 0
    months = {entry["month"]: entry["revenue"] for entry in result["trends"]}
    assert len(months) == 12
    assert months["2025-12"] == 10
    assert months["2026-01"] == 20


@pytest.mark.parametrize("row", [
    {"status": "paid", "amount": None},
    {"status": "paid", "amount": "10"},
    {"status": "paid", "amount": 1, "metadata": "not-a-dict"},
    {"status": "paid", "amount": 1, "created_at": 123},
])
def test_malformed_database_record_raises_after_successful_query(mock_report, row):
    mock_report.return_value = SimpleNamespace(data=[row])
    with pytest.raises((TypeError, AttributeError)):
        report.get_payment_logs(admin={})


def test_failed_query_differs_from_valid_empty_report(mock_report):
    mock_report.return_value.data = []
    empty = report.get_payment_logs(admin={})
    assert empty["success"] is True
    assert empty["payments"] == []
    assert empty["summary"]["total_transactions"] == 0
    assert len(empty["trends"]) == 12
    mock_report.side_effect = RuntimeError("synthetic database failure")
    failed = report.get_payment_logs(admin={})
    assert failed == {"success": True, "payments": [], "summary": {}, "trends": []}
