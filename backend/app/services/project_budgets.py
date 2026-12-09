"""
Project Budget Allocation & Variance Service (ERPNext Budget Control Module)
Reads live ERPNext Project, Cost Center, Budget (Budget Account child table),
and actual expenses from Purchase Invoices booked to each project.
"""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from typing import Any, Dict, List, Optional

from ..config import settings
from ..erp_client import erp

logger = logging.getLogger(__name__)


def get_project_budgets(
    sales_invoices: Optional[List[Dict[str, Any]]] = None,
    purchase_invoices: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    projects = erp.get_all(
        "Project",
        fields=["name", "project_name", "status", "cost_center", "estimated_costing", "expected_start_date", "expected_end_date"],
    )
    budgets = erp.get_all(
        "Budget",
        filters={"docstatus": 1, "budget_against": "Project"},
        fields=["name", "project", "fiscal_year", "action_if_annual_budget_exceeded"],
    )

    # Fetch full budget child accounts per budget in parallel
    budget_by_project: Dict[str, Dict[str, Any]] = {}
    if budgets:
        def _fetch_budget(b: Dict[str, Any]):
            try:
                return erp.get_doc("Budget", b["name"])
            except Exception as exc:
                logger.warning("Failed loading Budget %s: %s", b.get("name"), exc)
                return None

        with ThreadPoolExecutor(max_workers=min(6, len(budgets))) as pool:
            for full in pool.map(_fetch_budget, budgets):
                if not full or not full.get("project"):
                    continue
                proj = full["project"]
                acc_map: Dict[str, float] = {}
                for row in full.get("accounts", []):
                    acc_map[row["account"]] = acc_map.get(row["account"], 0.0) + float(row.get("budget_amount") or 0)
                budget_by_project[proj] = {
                    "budget_name": full["name"],
                    "fiscal_year": full.get("fiscal_year"),
                    "action_if_exceeded": full.get("action_if_annual_budget_exceeded", "Warn"),
                    "accounts": acc_map,
                }

    # Gather actual project expenses from submitted Purchase Invoices (items carry project & expense_account)
    pinvs = purchase_invoices if purchase_invoices is not None else erp.get_all(
        "Purchase Invoice",
        filters={"docstatus": 1},
        fields=["name", "project", "grand_total", "posting_date", "supplier"],
    )
    actual_by_project_acc: Dict[str, Dict[str, float]] = {}
    actual_total_by_project: Dict[str, float] = {}
    if pinvs:
        def _fetch_pi(p: Dict[str, Any]):
            try:
                return erp.get_doc("Purchase Invoice", p["name"])
            except Exception as exc:
                logger.warning("Failed loading Purchase Invoice %s: %s", p.get("name"), exc)
                return None

        with ThreadPoolExecutor(max_workers=min(6, len(pinvs))) as pool:
            for full_pi in pool.map(_fetch_pi, pinvs):
                if not full_pi:
                    continue
                for item in full_pi.get("items", []):
                    proj = item.get("project") or full_pi.get("project")
                    if not proj:
                        continue
                    acc = item.get("expense_account") or "Other Expense"
                    amt = float(item.get("base_net_amount") or item.get("amount") or 0)
                    actual_by_project_acc.setdefault(proj, {})
                    actual_by_project_acc[proj][acc] = actual_by_project_acc[proj].get(acc, 0.0) + amt
                    actual_total_by_project[proj] = actual_total_by_project.get(proj, 0.0) + amt

    # Also gather revenue per project from submitted Sales Invoices
    sinvs = sales_invoices if sales_invoices is not None else erp.get_all(
        "Sales Invoice",
        filters={"docstatus": 1},
        fields=["name", "project", "grand_total", "outstanding_amount"],
    )
    revenue_by_project: Dict[str, float] = {}
    for s in sinvs:
        proj = s.get("project")
        if proj:
            revenue_by_project[proj] = revenue_by_project.get(proj, 0.0) + float(s.get("grand_total") or 0)

    items_out: List[Dict[str, Any]] = []
    total_allocated = 0.0
    total_actual = 0.0

    for proj in projects:
        pid = proj["name"]
        binfo = budget_by_project.get(pid, {})
        acc_budgets: Dict[str, float] = binfo.get("accounts", {})
        acc_actuals: Dict[str, float] = actual_by_project_acc.get(pid, {})

        all_accounts = sorted(set(list(acc_budgets.keys()) + list(acc_actuals.keys())))
        account_breakdown = []
        proj_budget_total = 0.0
        proj_actual_total = 0.0

        for acc in all_accounts:
            b_amt = acc_budgets.get(acc, 0.0)
            a_amt = acc_actuals.get(acc, 0.0)
            proj_budget_total += b_amt
            proj_actual_total += a_amt
            util = round((a_amt / b_amt) * 100, 1) if b_amt > 0 else 0.0
            account_breakdown.append(
                {
                    "account": acc,
                    "budget_amount": b_amt,
                    "actual_amount": a_amt,
                    "remaining_amount": b_amt - a_amt,
                    "utilization_pct": util,
                }
            )

        util_pct = round((proj_actual_total / proj_budget_total) * 100, 1) if proj_budget_total > 0 else 0.0
        if util_pct > 100:
            health = "EXCEEDED"
            health_label = "Vượt ngân sách"
        elif util_pct >= 80:
            health = "WARNING"
            health_label = "Cảnh báo (>= 80%)"
        else:
            health = "HEALTHY"
            health_label = "Trong hạn mức"

        total_allocated += proj_budget_total
        total_actual += proj_actual_total

        items_out.append(
            {
                "project": pid,
                "project_name": proj.get("project_name") or pid,
                "status": proj.get("status", "Open"),
                "cost_center": proj.get("cost_center"),
                "budget_name": binfo.get("budget_name"),
                "fiscal_year": binfo.get("fiscal_year") or str(date.today().year),
                "action_if_exceeded": binfo.get("action_if_exceeded", "Warn"),
                "total_budget": proj_budget_total,
                "total_actual": proj_actual_total,
                "remaining_budget": proj_budget_total - proj_actual_total,
                "utilization_pct": util_pct,
                "revenue_billed": revenue_by_project.get(pid, 0.0),
                "health": health,
                "health_label": health_label,
                "accounts": account_breakdown,
                "erpnext_project_url": f"{settings.erpnext_url}/app/project/{pid}",
                "erpnext_budget_url": f"{settings.erpnext_url}/app/budget/{binfo['budget_name']}" if binfo.get("budget_name") else None,
            }
        )

    return {
        "summary": {
            "total_projects": len(items_out),
            "total_allocated": total_allocated,
            "total_actual": total_actual,
            "total_remaining": total_allocated - total_actual,
            "overall_utilization_pct": round((total_actual / total_allocated) * 100, 1) if total_allocated > 0 else 0.0,
        },
        "projects": items_out,
    }


def create_project_with_budget(
    project_name: str,
    cloud_budget: float,
    consulting_budget: float,
    action_if_exceeded: str = "Warn",
) -> Dict[str, Any]:
    today = date.today()
    root_cc = f"{settings.company_name} - {settings.company_abbr}"
    cc_label = f"CC {project_name[:32]}"
    cc_full = f"{cc_label} - {settings.company_abbr}"
    try:
        erp.create_doc(
            "Cost Center",
            {
                "cost_center_name": cc_label,
                "parent_cost_center": root_cc,
                "company": settings.company_name,
                "is_group": 0,
            },
        )
    except Exception:
        pass

    proj = erp.create_doc(
        "Project",
        {
            "project_name": project_name,
            "company": settings.company_name,
            "cost_center": cc_full,
            "status": "Open",
            "expected_start_date": today.isoformat(),
            "expected_end_date": f"{today.year}-12-31",
            "estimated_costing": cloud_budget + consulting_budget,
        },
    )
    cloud_acc = f"Cloud Infrastructure Expense - {settings.company_abbr}"
    consult_acc = f"Consulting & Outsourcing Expense - {settings.company_abbr}"
    budget = erp.create_doc(
        "Budget",
        {
            "budget_against": "Project",
            "company": settings.company_name,
            "project": proj["name"],
            "fiscal_year": str(today.year),
            "applicable_on_booking_actual_expenses": 1,
            "action_if_annual_budget_exceeded": action_if_exceeded,
            "action_if_accumulated_monthly_budget_exceeded": "Ignore",
            "accounts": [
                {"account": cloud_acc, "budget_amount": cloud_budget},
                {"account": consult_acc, "budget_amount": consulting_budget},
            ],
        },
        submit=True,
    )
    return {
        "project": proj["name"],
        "project_name": project_name,
        "budget": budget["name"],
        "total_budget": cloud_budget + consulting_budget,
    }


def book_project_expense(
    project: str,
    supplier: str,
    item_code: str,
    amount: float,
    remarks: str = "",
) -> Dict[str, Any]:
    today = date.today()
    proj_doc = erp.get_doc("Project", project)
    cc = proj_doc.get("cost_center") or f"Main - {settings.company_abbr}"
    exp_acc = (
        f"Cloud Infrastructure Expense - {settings.company_abbr}"
        if item_code == "INFRA-SRV"
        else f"Consulting & Outsourcing Expense - {settings.company_abbr}"
    )
    pinv = erp.create_doc(
        "Purchase Invoice",
        {
            "supplier": supplier,
            "company": settings.company_name,
            "currency": settings.default_currency,
            "set_posting_time": 1,
            "posting_date": today.isoformat(),
            "due_date": (today + timedelta(days=15)).isoformat(),
            "project": project,
            "cost_center": cc,
            "remarks": remarks or f"Chi phi phan bo cho du an {project}",
            "items": [
                {
                    "item_code": item_code,
                    "qty": 1,
                    "rate": amount,
                    "expense_account": exp_acc,
                    "project": project,
                    "cost_center": cc,
                }
            ],
        },
        submit=True,
    )
    return {
        "purchase_invoice": pinv["name"],
        "project": project,
        "amount": amount,
        "expense_account": exp_acc,
        "erpnext_url": f"{settings.erpnext_url}/app/purchase-invoice/{pinv['name']}",
    }
