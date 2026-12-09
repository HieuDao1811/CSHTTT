from concurrent.futures import ThreadPoolExecutor
import logging

from fastapi import APIRouter, HTTPException

from ..erp_client import ERPNextError, erp
from ..services.bank_reconciliation import list_bank_transactions_with_matches
from ..services.credit_scoring import compute_all_customer_credit_profiles
from ..services.financials import get_ar_aging, get_purchase_invoices, get_sales_invoices
from ..services.policy_config import get_debt_policy
from ..services.project_budgets import get_project_budgets

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get("")
def get_dashboard_overview():
    try:
        # Fetch base datasets once and reuse across modules (eliminates redundant ERPNext round-trips)
        policy = get_debt_policy()
        ar_invoices = get_sales_invoices(include_schedule=False)
        ap_invoices = get_purchase_invoices()
        aging = get_ar_aging(ar_invoices, aging_buckets_str=policy.get("aging_buckets"))

        with ThreadPoolExecutor(max_workers=3) as pool:
            f_profiles = pool.submit(compute_all_customer_credit_profiles, ar_invoices, policy)
            f_bank = pool.submit(list_bank_transactions_with_matches, ar_invoices, ap_invoices)
            f_budgets = pool.submit(get_project_budgets, ar_invoices, ap_invoices)
            profiles = f_profiles.result()
            bank_txs = f_bank.result()
            budgets = f_budgets.result()

        total_ar = sum(i["outstanding_amount"] for i in ar_invoices)
        overdue_ar = sum(i["outstanding_amount"] for i in ar_invoices if i["overdue_days"] > 0)
        overdue_count = sum(1 for i in ar_invoices if i["outstanding_amount"] > 0 and i["overdue_days"] > 0)
        total_ap = sum(i["outstanding_amount"] for i in ap_invoices)
        overdue_ap = sum(i["outstanding_amount"] for i in ap_invoices if i["overdue_days"] > 0)

        unreconciled_txs = [t for t in bank_txs if t["unallocated_amount"] > 0]
        unreconciled_amount = sum(t["unallocated_amount"] for t in unreconciled_txs)

        risk_distribution = {"A": 0, "B": 0, "C": 0, "D": 0}
        for p in profiles.values():
            letter = (p["risk_tier"] or "B")[0]
            if letter in risk_distribution:
                risk_distribution[letter] += 1

        total_ar_billed = sum(i["grand_total"] for i in ar_invoices)
        total_ar_collected = sum(i["paid_amount"] for i in ar_invoices)
        collection_rate_pct = round((total_ar_collected / total_ar_billed) * 100, 1) if total_ar_billed > 0 else 0.0
        total_ap_paid = sum(i["paid_amount"] for i in ap_invoices)

        try:
            fups = erp.get_all(
                "Debt Follow Up",
                fields=["name", "customer", "invoice", "status", "assigned_to", "promise_date", "dispute_reason", "outstanding_amount"],
            )
        except Exception as exc:
            logger.warning("Could not fetch Debt Follow Up list for dashboard: %s", exc)
            fups = []

        reminders_sent = 0
        if fups:
            def _count_sent(fup_name: str) -> int:
                try:
                    full = erp.get_doc("Debt Follow Up", fup_name)
                    return sum(1 for e in (full.get("reminder_events") or []) if e.get("outcome") == "Sent")
                except Exception:
                    return 0

            with ThreadPoolExecutor(max_workers=min(6, len(fups))) as pool:
                reminders_sent = sum(pool.map(_count_sent, [f["name"] for f in fups]))

        return {
            "kpis": {
                "total_ar_outstanding": total_ar,
                "overdue_ar_outstanding": overdue_ar,
                "overdue_invoices_count": overdue_count,
                "total_ap_outstanding": total_ap,
                "overdue_ap_outstanding": overdue_ap,
                "unreconciled_bank_count": len(unreconciled_txs),
                "unreconciled_bank_amount": unreconciled_amount,
                "total_project_budget": budgets["summary"]["total_allocated"],
                "total_project_actual": budgets["summary"]["total_actual"],
                "project_budget_utilization_pct": budgets["summary"]["overall_utilization_pct"],
                "active_follow_ups": sum(1 for f in fups if f.get("status") != "Resolved"),
            },
            "management_reports": {
                "cashflow_in": total_ar_collected,
                "cashflow_out": total_ap_paid,
                "net_cashflow": total_ar_collected - total_ap_paid,
                "collection_rate_pct": collection_rate_pct,
                "reminders_sent_count": reminders_sent,
                "promises_count": sum(1 for f in fups if f.get("promise_date") and f.get("status") != "Resolved"),
                "disputes_count": sum(1 for f in fups if f.get("status") in ("Disputed", "Paused")),
                "follow_up_summary": fups[:8],
            },
            "ar_aging": aging,
            "risk_distribution": [
                {"tier": "Hạng A (Uy tín cao)", "key": "A", "count": risk_distribution["A"]},
                {"tier": "Hạng B (Ổn định)", "key": "B", "count": risk_distribution["B"]},
                {"tier": "Hạng C (Cần theo dõi)", "key": "C", "count": risk_distribution["C"]},
                {"tier": "Hạng D (Rủi ro cao)", "key": "D", "count": risk_distribution["D"]},
            ],
            "projects": budgets["projects"],
            "top_debtors": sorted(
                [p for p in profiles.values() if p["total_outstanding"] > 0],
                key=lambda x: (-x["overdue_outstanding"], x["credit_score"]),
            )[:6],
        }
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
