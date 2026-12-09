import hmac
import logging
from contextlib import asynccontextmanager

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import settings
from .routers import bank_recon, budgets, dashboard, debt_agent, invoices, policy, portal, reports, system
from .services.ai_agent import sync_overdue_follow_ups

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)

scheduler = BackgroundScheduler()


def _scheduled_scan():
    try:
        sync_overdue_follow_ups()
    except Exception as exc:
        logger.warning("[Scheduler] Overdue sync skipped: %s", exc)


def configure_auto_scan_scheduler(interval_minutes: int) -> None:
    """Dynamically start, reschedule, or remove the periodic overdue scan job."""
    interval = max(0, int(interval_minutes))
    if interval > 0:
        scheduler.add_job(
            _scheduled_scan,
            "interval",
            minutes=interval,
            id="debt_overdue_scan",
            replace_existing=True,
        )
        if not scheduler.running:
            scheduler.start()
        logger.info("[Scheduler] Periodic overdue scan enabled every %d minutes", interval)
    else:
        if scheduler.get_job("debt_overdue_scan"):
            scheduler.remove_job("debt_overdue_scan")
            logger.info("[Scheduler] Periodic overdue scan disabled")


@asynccontextmanager
async def lifespan(app: FastAPI):
    configure_auto_scan_scheduler(settings.auto_scan_interval_minutes)
    yield
    if scheduler.running:
        scheduler.shutdown(wait=False)


app = FastAPI(
    title="ERPNext Advanced Financials & AI Debt Collection Agent",
    description="Automated Bank Reconciliation, Project Budgets, AR/AP & AI Creditworthiness Debt Collection integrated with Frappe/ERPNext v15.",
    version="1.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-API-Key", "X-Webhook-Secret"],
)


@app.middleware("http")
async def optional_api_auth_middleware(request: Request, call_next):
    """
    When API_AUTH_TOKEN is configured in .env, protect all admin /api/* endpoints
    (excluding public Customer Self-Service Portal, Bank Webhook which uses its own secret, and health/docs routes).
    """
    token = (settings.api_auth_token or "").strip()
    path = request.url.path
    if (
        token
        and request.method != "OPTIONS"
        and path.startswith("/api/")
        and not path.startswith("/api/portal/")
        and path != "/api/bank-reconciliation/webhook"
        and path != "/api/system/status"
    ):
        auth_header = request.headers.get("Authorization", "")
        bearer = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
        api_key = request.headers.get("X-API-Key", "").strip()
        provided = bearer or api_key
        if not provided or not hmac.compare_digest(provided, token):
            return JSONResponse(
                status_code=401,
                content={"detail": "Unauthorized: thiếu hoặc sai Bearer Token / X-API-Key."},
            )
    return await call_next(request)


app.include_router(dashboard.router)
app.include_router(invoices.router)
app.include_router(bank_recon.router)
app.include_router(budgets.router)
app.include_router(debt_agent.router)
app.include_router(policy.router)
app.include_router(portal.router)
app.include_router(reports.router)
app.include_router(system.router)


@app.get("/")
def root():
    return {
        "service": "ERPNext Advanced Financials & AI Debt Collection Agent",
        "erpnext_url": settings.erpnext_url,
        "docs": "/docs",
    }
