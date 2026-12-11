import requests
from fastapi import APIRouter

from ..config import settings
from ..erp_client import erp
from ..schemas import RuntimeConfigUpdate
from ..services.scheduler_service import (
    configure_auto_scan_scheduler,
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
        "demo_mode": settings.demo_mode,
        "api_auth_enabled": bool((settings.api_auth_token or "").strip()),
    }


@router.post("/config")
def update_runtime_config(req: RuntimeConfigUpdate):
    if req.gemini_api_key is not None:
        settings.gemini_api_key = req.gemini_api_key.strip()
    if req.gemini_model is not None and req.gemini_model.strip():
        settings.gemini_model = req.gemini_model.strip()
    if req.auto_scan_interval_minutes is not None:
        settings.auto_scan_interval_minutes = max(0, req.auto_scan_interval_minutes)
        configure_auto_scan_scheduler(settings.auto_scan_interval_minutes)
    return system_status()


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
