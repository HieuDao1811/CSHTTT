"""
Unit & API tests for Feature 3:
- Daily Cron time (`HH:MM`) and IANA timezone validation in `DebtPolicyUpdate`
- Persistent daily Cron scheduling via `CronTrigger` synced from `Debt Policy`
- Overdue scan execution telemetry persisted back to ERPNext `Debt Policy`
- API endpoints: `PUT /api/policy/debt-policy`, `GET /api/system/status`, `POST /api/system/scheduler/run-now`
"""

from pathlib import Path
import sys
from unittest.mock import patch

from fastapi.testclient import TestClient
from pydantic import ValidationError
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import app
from app.routers.policy import DebtPolicyUpdate
from app.services import scheduler_service


def test_debt_policy_cron_time_and_timezone_validation():
    ok = DebtPolicyUpdate(enable_daily_cron=1, daily_scan_time="07:00", scan_timezone="Asia/Ho_Chi_Minh")
    assert ok.daily_scan_time == "07:00"
    assert ok.scan_timezone == "Asia/Ho_Chi_Minh"

    ok_late = DebtPolicyUpdate(daily_scan_time="23:59", scan_timezone="UTC")
    assert ok_late.daily_scan_time == "23:59"

    with pytest.raises(ValidationError):
        DebtPolicyUpdate(daily_scan_time="25:00")

    with pytest.raises(ValidationError):
        DebtPolicyUpdate(daily_scan_time="7:00")

    with pytest.raises(ValidationError):
        DebtPolicyUpdate(scan_timezone="Mars/Olympus_Mons")


def test_sync_scheduler_from_policy_creates_and_disables_daily_cron_job():
    try:
        st_on = scheduler_service.sync_scheduler_from_policy({
            "enable_daily_cron": 1,
            "daily_scan_time": "07:30",
            "scan_timezone": "Asia/Ho_Chi_Minh",
        })
        assert st_on["running"] is True
        assert st_on["daily_cron_enabled"] is True
        assert st_on["daily_scan_time"] == "07:30"
        assert st_on["scan_timezone"] == "Asia/Ho_Chi_Minh"
        assert st_on["next_daily_run_at"] is not None
        assert "07:30:00" in st_on["next_daily_run_at"]

        st_off = scheduler_service.sync_scheduler_from_policy({
            "enable_daily_cron": 0,
            "daily_scan_time": "07:30",
            "scan_timezone": "Asia/Ho_Chi_Minh",
        })
        assert st_off["daily_cron_enabled"] is False
        assert st_off["next_daily_run_at"] is None
    finally:
        scheduler_service.configure_daily_cron_scheduler(enabled=False)


def test_run_overdue_scan_updates_telemetry_and_persists_to_erpnext():
    fake_items = [
        {"invoice_name": "ACC-SINV-2026-00001", "guardrail": None},
        {"invoice_name": "ACC-SINV-2026-00002", "guardrail": {"reason_code": "DISPUTED"}},
    ]
    with (
        patch.object(scheduler_service, "sync_overdue_follow_ups", return_value=fake_items) as mock_sync,
        patch.object(scheduler_service.erp, "update_doc") as mock_erp_update,
    ):
        rec = scheduler_service.run_overdue_scan(trigger="cron")

    mock_sync.assert_called_once_with(read_only=False)
    assert rec["status"] == "ok"
    assert rec["trigger"] == "cron"
    assert rec["overdue_count"] == 2
    assert rec["ready_count"] == 1
    assert rec["blocked_count"] == 1
    assert "2 hóa đơn quá hạn" in rec["summary"]

    mock_erp_update.assert_called_once()
    args = mock_erp_update.call_args[0]
    assert args[0] == "Debt Policy"
    assert args[1] == "Debt Policy"
    assert "last_auto_scan_at" in args[2]
    assert "last_auto_scan_summary" in args[2]

    status = scheduler_service.get_scheduler_status()
    assert status["last_scan"]["overdue_count"] == 2


def test_policy_update_and_system_scheduler_endpoints():
    client = TestClient(app)
    try:
        fake_updated_policy = {
            "aging_buckets": "1-15,16-30,31-60,60+",
            "reminder_cooldown": 3,
            "enable_ai_draft": 1,
            "llm_model": "gemini-4-hydrogen",
            "soft_max_overdue_days": 14,
            "firm_max_overdue_days": 30,
            "warning_max_overdue_days": 60,
            "auto_pause_on_dispute": 1,
            "auto_pause_on_promise": 1,
            "auto_pause_on_payment_claim": 1,
            "enable_daily_cron": 1,
            "daily_scan_time": "08:15",
            "scan_timezone": "Asia/Ho_Chi_Minh",
        }
        with patch("app.routers.policy.update_debt_policy", return_value=fake_updated_policy):
            res_put = client.put(
                "/api/policy/debt-policy",
                json={
                    "enable_daily_cron": 1,
                    "daily_scan_time": "08:15",
                    "scan_timezone": "Asia/Ho_Chi_Minh",
                },
            )
        assert res_put.status_code == 200
        body = res_put.json()
        assert body["scheduler"]["daily_cron_enabled"] is True
        assert body["scheduler"]["daily_scan_time"] == "08:15"
        assert "08:15:00" in body["scheduler"]["next_daily_run_at"]

        with (
            patch("app.routers.system.erp.ping", return_value=True),
            patch("app.routers.system.requests.get", side_effect=Exception("skip mailpit")),
        ):
            res_status = client.get("/api/system/status")
        assert res_status.status_code == 200
        assert res_status.json()["scheduler"]["daily_scan_time"] == "08:15"

        with patch.object(scheduler_service, "sync_overdue_follow_ups", return_value=[]):
            with patch.object(scheduler_service.erp, "update_doc"):
                res_run = client.post("/api/system/scheduler/run-now")
        assert res_run.status_code == 200
        assert res_run.json()["scan"]["status"] == "ok"
        assert res_run.json()["scan"]["trigger"] == "manual"
    finally:
        scheduler_service.configure_daily_cron_scheduler(enabled=False)
