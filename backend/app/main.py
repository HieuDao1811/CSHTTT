from contextlib import asynccontextmanager

from apscheduler.schedulers.background import BackgroundScheduler
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import settings
from .routers import bank_recon, budgets, dashboard, debt_agent, invoices, policy, portal, reports, system
from .services.ai_agent import sync_overdue_follow_ups

scheduler = BackgroundScheduler()


def _scheduled_scan():
    try:
        sync_overdue_follow_ups()
    except Exception as exc:
        print(f"[Scheduler] Overdue sync skipped: {exc}")


@asynccontextmanager
async def lifespan(app: FastAPI):
    if settings.auto_scan_interval_minutes > 0:
        scheduler.add_job(
            _scheduled_scan,
            "interval",
            minutes=settings.auto_scan_interval_minutes,
            id="debt_overdue_scan",
            replace_existing=True,
        )
        scheduler.start()
    yield
    if scheduler.running:
        scheduler.shutdown(wait=False)


app = FastAPI(
    title="ERPNext Advanced Financials & AI Debt Collection Agent",
    description="Topic 5: Automated Bank Reconciliation, Project Budgets, AR/AP & AI Creditworthiness Debt Collection integrated with Frappe/ERPNext v15.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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
