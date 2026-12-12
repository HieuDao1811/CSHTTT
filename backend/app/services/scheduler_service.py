"""
Daily Overdue Scan Cron Scheduler & Persistent Policy Sync Service
Coordinates:
- Fixed daily CronTrigger (e.g. 07:00 Asia/Ho_Chi_Minh) persisted in ERPNext Single DocType `Debt Policy`
- Optional minute-based IntervalTrigger (`AUTO_SCAN_INTERVAL_MINUTES`) for rapid testing/demo
- Overlap protection via lock + live telemetry (`next_daily_run_at`, `last_scan`) persisted back to ERPNext
"""

from __future__ import annotations

import logging
import re
import threading
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional, Tuple
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from ..config import settings
from ..erp_client import erp
from .ai_agent import sync_overdue_follow_ups
from .imap_inbox import is_imap_configured, sync_imap_replies
from .policy_config import DEFAULT_DEBT_POLICY, get_debt_policy

logger = logging.getLogger(__name__)

DAILY_CRON_JOB_ID = "debt_daily_cron_scan"
INTERVAL_JOB_ID = "debt_overdue_scan"
IMAP_POLL_JOB_ID = "debt_imap_reply_poll"
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")

scheduler = BackgroundScheduler()
_SCAN_LOCK = threading.Lock()
_STATE_LOCK = threading.Lock()

_RUNTIME_STATE: Dict[str, Any] = {
    "daily_cron_enabled": bool(DEFAULT_DEBT_POLICY["enable_daily_cron"]),
    "daily_scan_time": str(DEFAULT_DEBT_POLICY["daily_scan_time"]),
    "scan_timezone": str(DEFAULT_DEBT_POLICY["scan_timezone"]),
    "interval_minutes": int(settings.auto_scan_interval_minutes),
    "imap_poll_minutes": int(settings.imap_poll_interval_minutes),
    "last_scan": None,
}


def parse_scan_time(time_str: str) -> Tuple[int, int]:
    """Validate and parse `HH:MM` (24-hour format) into `(hour, minute)`."""
    cleaned = (time_str or "").strip()
    m = _TIME_RE.match(cleaned)
    if not m:
        raise ValueError("Giờ chạy Cron phải đúng định dạng HH:MM (từ 00:00 đến 23:59), ví dụ: 07:00.")
    return int(m.group(1)), int(m.group(2))


def resolve_timezone(tz_name: str) -> Any:
    """Resolve an IANA timezone name (e.g. `Asia/Ho_Chi_Minh`); raises ValueError if invalid."""
    cleaned = (tz_name or "").strip() or "Asia/Ho_Chi_Minh"
    try:
        return ZoneInfo(cleaned)
    except ZoneInfoNotFoundError as exc:
        if cleaned == "Asia/Ho_Chi_Minh":
            return timezone(timedelta(hours=7), name="Asia/Ho_Chi_Minh")
        raise ValueError(f"Múi giờ không hợp lệ: '{cleaned}'. Ví dụ hợp lệ: Asia/Ho_Chi_Minh, UTC.") from exc


def _ensure_scheduler_running() -> None:
    if not scheduler.running:
        scheduler.start()


def _persist_last_scan_to_erpnext(ran_at_erp: str, summary: str) -> None:
    """Persist last scan telemetry onto ERPNext `Debt Policy` without breaking scan on schema lag."""
    try:
        erp.update_doc(
            "Debt Policy",
            "Debt Policy",
            {
                "last_auto_scan_at": ran_at_erp,
                "last_auto_scan_summary": summary,
            },
        )
    except Exception as exc:
        logger.debug("[Scheduler] Could not persist last_auto_scan metadata to ERPNext: %s", exc)


def run_overdue_scan(trigger: str = "cron") -> Dict[str, Any]:
    """
    Execute an overdue invoice aging scan (`sync_overdue_follow_ups`),
    record result telemetry in memory and persist it to ERPNext `Debt Policy`.
    """
    if not _SCAN_LOCK.acquire(blocking=False):
        return {
            "status": "skipped_busy",
            "trigger": trigger,
            "summary": "Một phiên quét tuổi nợ khác đang chạy; bỏ qua để tránh chồng chéo.",
        }

    started_utc = datetime.now(timezone.utc)
    ran_at_iso = started_utc.isoformat()
    ran_at_erp = started_utc.strftime("%Y-%m-%d %H:%M:%S")
    try:
        items = sync_overdue_follow_ups(read_only=False)
        overdue_count = len(items)
        blocked_count = sum(1 for it in items if it.get("guardrail"))
        ready_count = overdue_count - blocked_count
        summary = (
            f"Đã quét {overdue_count} hóa đơn quá hạn "
            f"({ready_count} sẵn sàng nhắc, {blocked_count} đang tạm dừng Guardrail) · nguồn={trigger}"
        )
        record = {
            "ran_at": ran_at_iso,
            "trigger": trigger,
            "status": "ok",
            "overdue_count": overdue_count,
            "ready_count": ready_count,
            "blocked_count": blocked_count,
            "summary": summary,
            "error": None,
        }
        with _STATE_LOCK:
            _RUNTIME_STATE["last_scan"] = record
        _persist_last_scan_to_erpnext(ran_at_erp, summary)
        logger.info("[Scheduler] %s", summary)
        return record
    except Exception as exc:
        err_msg = str(exc)
        summary = f"Quét tuổi nợ thất bại ({trigger}): {err_msg[:180]}"
        record = {
            "ran_at": ran_at_iso,
            "trigger": trigger,
            "status": "error",
            "overdue_count": 0,
            "ready_count": 0,
            "blocked_count": 0,
            "summary": summary,
            "error": err_msg,
        }
        with _STATE_LOCK:
            _RUNTIME_STATE["last_scan"] = record
        logger.warning("[Scheduler] %s", summary)
        return record
    finally:
        _SCAN_LOCK.release()


def configure_daily_cron_scheduler(
    enabled: bool,
    daily_scan_time: str = "07:00",
    scan_timezone: str = "Asia/Ho_Chi_Minh",
) -> None:
    """Start, update, or remove the fixed daily Cron job for overdue scanning."""
    hour, minute = parse_scan_time(daily_scan_time)
    tz = resolve_timezone(scan_timezone)
    clean_time = f"{hour:02d}:{minute:02d}"
    clean_tz = (scan_timezone or "Asia/Ho_Chi_Minh").strip()

    with _STATE_LOCK:
        _RUNTIME_STATE["daily_cron_enabled"] = bool(enabled)
        _RUNTIME_STATE["daily_scan_time"] = clean_time
        _RUNTIME_STATE["scan_timezone"] = clean_tz

    if enabled:
        trigger = CronTrigger(hour=hour, minute=minute, timezone=tz)
        scheduler.add_job(
            run_overdue_scan,
            trigger=trigger,
            kwargs={"trigger": "cron"},
            id=DAILY_CRON_JOB_ID,
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        _ensure_scheduler_running()
        logger.info("[Scheduler] Daily Cron enabled at %s (%s)", clean_time, clean_tz)
    else:
        if scheduler.get_job(DAILY_CRON_JOB_ID):
            scheduler.remove_job(DAILY_CRON_JOB_ID)
            logger.info("[Scheduler] Daily Cron disabled")


def configure_auto_scan_scheduler(interval_minutes: int) -> None:
    """Dynamically start, reschedule, or remove the optional minute-based interval scan job."""
    interval = max(0, int(interval_minutes))
    with _STATE_LOCK:
        _RUNTIME_STATE["interval_minutes"] = interval

    if interval > 0:
        scheduler.add_job(
            run_overdue_scan,
            "interval",
            minutes=interval,
            kwargs={"trigger": "interval"},
            id=INTERVAL_JOB_ID,
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        _ensure_scheduler_running()
        logger.info("[Scheduler] Periodic interval overdue scan enabled every %d minutes", interval)
    else:
        if scheduler.get_job(INTERVAL_JOB_ID):
            scheduler.remove_job(INTERVAL_JOB_ID)
            logger.info("[Scheduler] Periodic interval overdue scan disabled")


def sync_scheduler_from_policy(policy: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Load `Debt Policy` (or use provided dict) and apply its daily Cron settings live."""
    cfg = policy if policy is not None else get_debt_policy()
    enabled = bool(int(cfg.get("enable_daily_cron", DEFAULT_DEBT_POLICY["enable_daily_cron"])))
    scan_time = str(cfg.get("daily_scan_time") or DEFAULT_DEBT_POLICY["daily_scan_time"])
    tz_name = str(cfg.get("scan_timezone") or DEFAULT_DEBT_POLICY["scan_timezone"])

    # Hydrate persisted last_scan telemetry on startup if runtime memory is empty
    with _STATE_LOCK:
        if _RUNTIME_STATE["last_scan"] is None and cfg.get("last_auto_scan_at"):
            _RUNTIME_STATE["last_scan"] = {
                "ran_at": str(cfg.get("last_auto_scan_at")),
                "trigger": "persisted",
                "status": "ok",
                "summary": str(cfg.get("last_auto_scan_summary") or "Lần quét gần nhất (lưu trên ERPNext)"),
                "error": None,
            }

    configure_daily_cron_scheduler(enabled=enabled, daily_scan_time=scan_time, scan_timezone=tz_name)
    return get_scheduler_status()


def _run_background_imap_poll() -> None:
    if not is_imap_configured():
        return
    try:
        res = sync_imap_replies(limit=20, trigger="poll")
        if res.get("processed_count"):
            logger.info("[Scheduler/IMAP] Synced %d inbound customer replies", res["processed_count"])
    except Exception as exc:
        logger.warning("[Scheduler/IMAP] Background IMAP poll error: %s", exc)


def configure_imap_poll_scheduler(interval_minutes: int) -> None:
    """Start, update, or remove the background periodic IMAP inbound reply poll job."""
    interval = max(0, int(interval_minutes))
    with _STATE_LOCK:
        _RUNTIME_STATE["imap_poll_minutes"] = interval

    if interval > 0 and is_imap_configured():
        scheduler.add_job(
            _run_background_imap_poll,
            "interval",
            minutes=interval,
            id=IMAP_POLL_JOB_ID,
            replace_existing=True,
            max_instances=1,
            coalesce=True,
        )
        _ensure_scheduler_running()
        logger.info("[Scheduler/IMAP] Background IMAP reply polling enabled every %d minutes", interval)
    else:
        if scheduler.get_job(IMAP_POLL_JOB_ID):
            scheduler.remove_job(IMAP_POLL_JOB_ID)
            logger.info("[Scheduler/IMAP] Background IMAP reply polling disabled")


def start_scheduler() -> Dict[str, Any]:
    """Initialize persistent daily Cron, optional interval scan, and background IMAP polling."""
    try:
        sync_scheduler_from_policy()
    except Exception as exc:
        logger.warning("[Scheduler] Falling back to default daily Cron (07:00): %s", exc)
        configure_daily_cron_scheduler(enabled=True, daily_scan_time="07:00", scan_timezone="Asia/Ho_Chi_Minh")
    configure_auto_scan_scheduler(settings.auto_scan_interval_minutes)
    configure_imap_poll_scheduler(settings.imap_poll_interval_minutes)
    return get_scheduler_status()


def shutdown_scheduler() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)


def get_scheduler_status() -> Dict[str, Any]:
    daily_job = scheduler.get_job(DAILY_CRON_JOB_ID)
    interval_job = scheduler.get_job(INTERVAL_JOB_ID)
    imap_job = scheduler.get_job(IMAP_POLL_JOB_ID)
    with _STATE_LOCK:
        state_copy = dict(_RUNTIME_STATE)

    return {
        "running": bool(scheduler.running),
        "daily_cron_enabled": state_copy["daily_cron_enabled"],
        "daily_scan_time": state_copy["daily_scan_time"],
        "scan_timezone": state_copy["scan_timezone"],
        "next_daily_run_at": (
            daily_job.next_run_time.isoformat() if daily_job and daily_job.next_run_time else None
        ),
        "interval_minutes": state_copy["interval_minutes"],
        "next_interval_run_at": (
            interval_job.next_run_time.isoformat() if interval_job and interval_job.next_run_time else None
        ),
        "imap_poll_minutes": state_copy["imap_poll_minutes"],
        "imap_poll_active": bool(imap_job),
        "next_imap_poll_at": (
            imap_job.next_run_time.isoformat() if imap_job and imap_job.next_run_time else None
        ),
        "last_scan": state_copy["last_scan"],
    }
