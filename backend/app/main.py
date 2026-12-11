import hmac
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import settings
from .routers import auth, bank_recon, budgets, dashboard, debt_agent, invoices, policy, portal, reports, system
from .security import verify_session_token
from .services.scheduler_service import (
    configure_auto_scan_scheduler,
    scheduler,
    shutdown_scheduler,
    start_scheduler,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    start_scheduler()
    yield
    shutdown_scheduler()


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
    (excluding Auth login/me, public Customer Portal, Bank Webhook which uses its own secret, and system status).
    Accepts either static API_AUTH_TOKEN or a valid HMAC-SHA256 signed ERPNext User session Bearer token.
    """
    token = (settings.api_auth_token or "").strip()
    path = request.url.path
    if (
        token
        and request.method != "OPTIONS"
        and path.startswith("/api/")
        and not path.startswith("/api/auth/")
        and not path.startswith("/api/portal/")
        and path != "/api/bank-reconciliation/webhook"
        and path != "/api/system/status"
    ):
        auth_header = request.headers.get("Authorization", "")
        bearer = auth_header[7:].strip() if auth_header.lower().startswith("bearer ") else ""
        api_key = request.headers.get("X-API-Key", "").strip()
        provided = bearer or api_key
        valid_static = bool(provided) and hmac.compare_digest(provided, token)
        valid_session = bool(bearer) and verify_session_token(bearer) is not None
        if not (valid_static or valid_session):
            return JSONResponse(
                status_code=401,
                content={"detail": "Unauthorized: thiếu hoặc sai Bearer Token / X-API-Key."},
            )
    return await call_next(request)


app.include_router(auth.router)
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
