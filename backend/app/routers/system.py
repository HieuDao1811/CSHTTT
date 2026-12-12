from typing import Optional
import requests
from fastapi import APIRouter, Header, HTTPException

from ..config import persist_env_updates, settings
from ..erp_client import erp
from ..schemas import RuntimeConfigUpdate
from ..services.approval_workflow import enforce_manager_rbac
from ..services.email_dispatcher import get_smtp_status, test_smtp_connection
from ..services.imap_inbox import get_imap_status, sync_imap_replies, test_imap_connection
from ..services.scheduler_service import (
    configure_auto_scan_scheduler,
    configure_imap_poll_scheduler,
    get_scheduler_status,
    run_overdue_scan,
)

router = APIRouter(prefix="/api/system", tags=["System"])


@router.get("/status")
def system_status():
    erp_ok = erp.ping()
    mailpit_base = settings.mailpit_url.rstrip("/")
    mailpit_ok = False
    mailpit_count = 0
    try:
        r = requests.get(f"{mailpit_base}/api/v1/messages", timeout=3)
        if r.status_code == 200:
            mailpit_ok = True
            mailpit_count = r.json().get("total", 0)
    except Exception:
        pass

    gemini_configured = bool((settings.gemini_api_key or "").strip())

    return {
        "erpnext": {
            "connected": erp_ok,
            "url": settings.erpnext_url,
            "site": settings.erpnext_site,
            "company": settings.company_name,
            "currency": settings.default_currency,
        },
        "mailpit": {
            "connected": mailpit_ok,
            "ui_url": mailpit_base,
            "smtp": f"{settings.smtp_host}:{settings.smtp_port}",
            "messages_count": mailpit_count,
        },
        "ai_engine": {
            "gemini_configured": gemini_configured,
            "gemini_model": settings.gemini_model,
            "active_provider": f"Google Gemini ({settings.gemini_model})" if gemini_configured else "VietTech Vietnamese Financial NLG Engine (Local Fallback)",
        },
        "auto_scan_interval_minutes": settings.auto_scan_interval_minutes,
        "scheduler": get_scheduler_status(),
        "smtp": get_smtp_status(),
        "imap": get_imap_status(),
        "demo_mode": settings.demo_mode,
        "api_auth_enabled": bool((settings.api_auth_token or "").strip()),
    }


@router.get("/health")
def system_health():
    erp_ok = erp.ping()
    sched = get_scheduler_status()
    return {
        "status": "ok" if erp_ok else "degraded",
        "erpnext_connected": erp_ok,
        "scheduler_running": sched.get("running", False),
    }


@router.post("/config")
def update_runtime_config(
    req: RuntimeConfigUpdate,
    authorization: Optional[str] = Header(default=None),
):
    try:
        enforce_manager_rbac(authorization, "cập nhật cấu hình hệ thống (AI / SMTP / IMAP)")
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))

    env_updates = {}
    if req.gemini_api_key is not None:
        settings.gemini_api_key = req.gemini_api_key.strip()
        env_updates["GEMINI_API_KEY"] = settings.gemini_api_key
    if req.gemini_model is not None and req.gemini_model.strip():
        settings.gemini_model = req.gemini_model.strip()
        env_updates["GEMINI_MODEL"] = settings.gemini_model
    if req.auto_scan_interval_minutes is not None:
        settings.auto_scan_interval_minutes = max(0, req.auto_scan_interval_minutes)
        env_updates["AUTO_SCAN_INTERVAL_MINUTES"] = settings.auto_scan_interval_minutes
        configure_auto_scan_scheduler(settings.auto_scan_interval_minutes)

    if req.smtp_host is not None:
        settings.smtp_host = req.smtp_host.strip()
        env_updates["SMTP_HOST"] = settings.smtp_host
    if req.smtp_port is not None and req.smtp_port > 0:
        settings.smtp_port = int(req.smtp_port)
        env_updates["SMTP_PORT"] = settings.smtp_port
    if req.smtp_user is not None:
        settings.smtp_user = req.smtp_user.strip()
        env_updates["SMTP_USER"] = settings.smtp_user
    if req.smtp_password is not None and req.smtp_password.strip():
        settings.smtp_password = req.smtp_password.strip()
        env_updates["SMTP_PASSWORD"] = settings.smtp_password
    if req.smtp_use_tls is not None:
        settings.smtp_use_tls = bool(req.smtp_use_tls)
        env_updates["SMTP_USE_TLS"] = settings.smtp_use_tls
    if req.smtp_use_ssl is not None:
        settings.smtp_use_ssl = bool(req.smtp_use_ssl)
        env_updates["SMTP_USE_SSL"] = settings.smtp_use_ssl
    if req.smtp_from_email is not None and req.smtp_from_email.strip():
        settings.smtp_from_email = req.smtp_from_email.strip()
        env_updates["SMTP_FROM_EMAIL"] = settings.smtp_from_email
    if req.smtp_from_name is not None and req.smtp_from_name.strip():
        settings.smtp_from_name = req.smtp_from_name.strip()
        env_updates["SMTP_FROM_NAME"] = settings.smtp_from_name

    if req.imap_host is not None:
        settings.imap_host = req.imap_host.strip()
        env_updates["IMAP_HOST"] = settings.imap_host
    if req.imap_port is not None and req.imap_port > 0:
        settings.imap_port = int(req.imap_port)
        env_updates["IMAP_PORT"] = settings.imap_port
    if req.imap_user is not None:
        settings.imap_user = req.imap_user.strip()
        env_updates["IMAP_USER"] = settings.imap_user
    if req.imap_password is not None and req.imap_password.strip():
        settings.imap_password = req.imap_password.strip()
        env_updates["IMAP_PASSWORD"] = settings.imap_password
    if req.imap_use_ssl is not None:
        settings.imap_use_ssl = bool(req.imap_use_ssl)
        env_updates["IMAP_USE_SSL"] = settings.imap_use_ssl
    if req.imap_folder is not None and req.imap_folder.strip():
        settings.imap_folder = req.imap_folder.strip()
        env_updates["IMAP_FOLDER"] = settings.imap_folder
    if req.imap_poll_interval_minutes is not None:
        settings.imap_poll_interval_minutes = max(0, int(req.imap_poll_interval_minutes))
        env_updates["IMAP_POLL_INTERVAL_MINUTES"] = settings.imap_poll_interval_minutes
    if any(
        x is not None
        for x in (req.imap_host, req.imap_user, req.imap_password, req.imap_poll_interval_minutes)
    ):
        configure_imap_poll_scheduler(settings.imap_poll_interval_minutes)

    persisted = persist_env_updates(env_updates)
    return {**system_status(), "persisted_to_env": persisted}


@router.post("/imap/test")
def api_test_imap_connection(authorization: Optional[str] = Header(default=None)):
    try:
        enforce_manager_rbac(authorization, "kiểm tra kết nối hộp thư IMAP")
        return test_imap_connection()
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ValueError, RuntimeError, Exception) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/smtp/test")
def api_test_smtp_connection(authorization: Optional[str] = Header(default=None)):
    try:
        enforce_manager_rbac(authorization, "kiểm tra kết nối máy chủ SMTP")
        return test_smtp_connection()
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ValueError, RuntimeError, Exception) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/imap/sync")
def trigger_imap_reply_sync(
    limit: int = 20,
    authorization: Optional[str] = Header(default=None),
):
    try:
        enforce_manager_rbac(authorization, "đồng bộ hộp thư phản hồi IMAP")
        res = sync_imap_replies(limit=limit)
        return {**res, "imap": get_imap_status()}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ValueError, RuntimeError, Exception) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/scheduler/run-now")
def trigger_overdue_scan_now():
    scan_result = run_overdue_scan(trigger="manual")
    return {
        "scan": scan_result,
        "scheduler": get_scheduler_status(),
    }


@router.get("/mailpit/messages")
def get_mailpit_messages():
    mailpit_base = settings.mailpit_url.rstrip("/")
    try:
        r = requests.get(f"{mailpit_base}/api/v1/messages?limit=25", timeout=4)
        if r.status_code == 200:
            return r.json()
    except Exception:
        pass
    return {"total": 0, "messages": []}
