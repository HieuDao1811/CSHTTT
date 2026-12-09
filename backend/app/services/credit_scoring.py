"""
Customer Creditworthiness & Reliability Scoring Engine (Risk & Scoring Module)
Computes an explainable 0-100 Credit Score and Risk Tier (A/B/C/D) directly from
verified ERPNext accounting history (Sales Invoices, Payment Entries, Debt Follow Up).
"""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from typing import Any, Dict, List, Optional

from ..erp_client import erp
from .financials import get_customer_emails, get_sales_invoices
from .policy_config import get_debt_policy

logger = logging.getLogger(__name__)


def _parse_date(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    try:
        return date.fromisoformat(str(val)[:10])
    except ValueError:
        return None


def _build_invoice_payment_dates() -> Dict[str, date]:
    """Map Sales Invoice name -> latest Payment Entry posting_date."""
    payment_dates: Dict[str, date] = {}
    entries = erp.get_all(
        "Payment Entry",
        filters={"docstatus": 1, "payment_type": "Receive"},
        fields=["name", "posting_date"],
    )
    if not entries:
        return payment_dates

    def _fetch_pe(pe: Dict[str, Any]):
        pdate = _parse_date(pe.get("posting_date"))
        if not pdate:
            return pdate, []
        try:
            full = erp.get_doc("Payment Entry", pe["name"])
            return pdate, full.get("references", [])
        except Exception as exc:
            logger.warning("Failed reading Payment Entry %s: %s", pe.get("name"), exc)
            return pdate, []

    with ThreadPoolExecutor(max_workers=min(6, len(entries))) as pool:
        for pdate, refs in pool.map(_fetch_pe, entries):
            if not pdate:
                continue
            for ref in refs:
                if ref.get("reference_doctype") == "Sales Invoice":
                    inv_name = ref.get("reference_name")
                    if inv_name and (inv_name not in payment_dates or pdate > payment_dates[inv_name]):
                        payment_dates[inv_name] = pdate
    return payment_dates


def _get_credit_limits() -> Dict[str, float]:
    limits: Dict[str, float] = {}
    customers = erp.get_all("Customer", fields=["name"])
    if not customers:
        return limits

    def _fetch_limit(c: Dict[str, Any]):
        try:
            full = erp.get_doc("Customer", c["name"])
            cl_rows = full.get("credit_limits") or []
            if cl_rows:
                return c["name"], float(cl_rows[0].get("credit_limit") or 0)
        except Exception as exc:
            logger.warning("Failed reading Customer credit limit %s: %s", c.get("name"), exc)
        return c["name"], None

    with ThreadPoolExecutor(max_workers=min(6, len(customers))) as pool:
        for cname, lim in pool.map(_fetch_limit, customers):
            if lim is not None:
                limits[cname] = lim
    return limits


def _is_payment_claim_record(follow_up: Dict[str, Any]) -> bool:
    dispute = (follow_up.get("dispute_reason") or "").strip()
    return follow_up.get("status") == "Paused" or dispute.startswith("[KH BÁO ĐÃ CK]")


def _get_follow_up_signals() -> Dict[str, Dict[str, Any]]:
    """Aggregate broken promises, payment claims and true disputes per customer from ERPNext Debt Follow Up."""
    today = date.today()
    signals: Dict[str, Dict[str, Any]] = {}
    try:
        fups = erp.get_all(
            "Debt Follow Up",
            fields=["name", "customer", "invoice", "status", "promise_date", "dispute_reason", "outstanding_amount"],
        )
    except Exception as exc:
        logger.warning("Could not load Debt Follow Up signals: %s", exc)
        return signals

    for f in fups:
        cust = f.get("customer")
        if not cust:
            continue
        sig = signals.setdefault(
            cust,
            {"broken_promises": 0, "active_disputes": 0, "active_promises": 0, "payment_claims": 0},
        )
        dispute_txt = (f.get("dispute_reason") or "").strip()
        if _is_payment_claim_record(f):
            if f.get("status") != "Resolved":
                sig["payment_claims"] += 1
        elif f.get("status") == "Disputed" or (dispute_txt and f.get("status") != "Resolved"):
            sig["active_disputes"] += 1
        pdate = _parse_date(f.get("promise_date"))
        if pdate and f.get("status") != "Resolved":
            if pdate < today:
                sig["broken_promises"] += 1
            else:
                sig["active_promises"] += 1
    return signals


def recommended_tone_for_invoice(
    credit_score: float,
    overdue_days: int,
    broken_promises: int = 0,
    policy: Optional[Dict[str, Any]] = None,
) -> str:
    """
    Determine reminder tone respecting ERPNext Single DocType `Debt Policy` thresholds:
      - 1 .. soft_max_overdue_days   -> SOFT (default 14)
      - .. firm_max_overdue_days     -> FIRM (default 30)
      - .. warning_max_overdue_days  -> WARNING (default 60)
      - >= warning_max_overdue_days  -> ESCALATED (or > warning_max_overdue_days when customized)
    """
    pol = policy or {}
    soft_max = max(1, int(pol.get("soft_max_overdue_days", 14)))
    firm_max = max(soft_max + 1, int(pol.get("firm_max_overdue_days", 30)))
    warn_max = max(firm_max + 1, int(pol.get("warning_max_overdue_days", 60)))

    if overdue_days >= warn_max or (credit_score < 38 and overdue_days >= firm_max) or (broken_promises > 0 and overdue_days >= max(firm_max + 15, warn_max - 15)):
        return "ESCALATED"
    if overdue_days > firm_max or credit_score < 50 or broken_promises > 0:
        return "WARNING"
    if overdue_days > soft_max or credit_score < 72:
        return "FIRM"
    return "SOFT"


def compute_all_customer_credit_profiles(
    sales_invoices: Optional[List[Dict[str, Any]]] = None,
    policy: Optional[Dict[str, Any]] = None,
) -> Dict[str, Dict[str, Any]]:
    today = date.today()
    if sales_invoices is None:
        sales_invoices = get_sales_invoices(include_schedule=False)
    active_policy = policy if policy is not None else get_debt_policy()

    payment_dates = _build_invoice_payment_dates()
    credit_limits = _get_credit_limits()
    emails = get_customer_emails()
    follow_up_signals = _get_follow_up_signals()

    by_customer: Dict[str, List[Dict[str, Any]]] = {}
    for inv in sales_invoices:
        by_customer.setdefault(inv["customer"], []).append(inv)

    profiles: Dict[str, Dict[str, Any]] = {}

    for customer, invs in by_customer.items():
        paid_invs = [i for i in invs if i["outstanding_amount"] <= 0]
        open_invs = [i for i in invs if i["outstanding_amount"] > 0]
        overdue_invs = [i for i in open_invs if i["overdue_days"] > 0]

        on_time_count = 0
        delay_samples: List[int] = []
        total_paid_volume = 0.0

        for inv in paid_invs:
            total_paid_volume += inv["grand_total"]
            due = _parse_date(inv.get("due_date"))
            paid_on = payment_dates.get(inv["name"])
            if due and paid_on:
                delay = (paid_on - due).days
                delay_samples.append(max(0, delay))
                if delay <= 2:  # 2-day bank clearing grace period
                    on_time_count += 1
            else:
                on_time_count += 1
                delay_samples.append(0)

        for inv in overdue_invs:
            delay_samples.append(inv["overdue_days"])

        total_evaluated = len(paid_invs) + len(overdue_invs)
        on_time_rate = round((on_time_count / total_evaluated) * 100, 1) if total_evaluated > 0 else 80.0
        avg_delay_days = round(sum(delay_samples) / len(delay_samples), 1) if delay_samples else 0.0
        max_overdue_days = max((i["overdue_days"] for i in overdue_invs), default=0)
        total_outstanding = sum(i["outstanding_amount"] for i in open_invs)
        overdue_outstanding = sum(i["outstanding_amount"] for i in overdue_invs)
        credit_limit = credit_limits.get(customer, 200_000_000.0)
        utilization_pct = round((total_outstanding / credit_limit) * 100, 1) if credit_limit > 0 else 0.0

        sig = follow_up_signals.get(customer, {"broken_promises": 0, "active_disputes": 0, "active_promises": 0})
        broken_promises = sig["broken_promises"]
        active_disputes = sig["active_disputes"]

        # Deterministic, explainable scoring model (0 - 100)
        score = 77.0
        factors: List[Dict[str, Any]] = []

        # 1. On-time rate impact (-14 to +16)
        ot_delta = round(((on_time_rate - 50.0) / 50.0) * 15.0, 1)
        score += ot_delta
        factors.append({
            "factor": "Tỷ lệ thanh toán đúng hạn",
            "value": f"{on_time_rate}% ({on_time_count}/{total_evaluated} hóa đơn)",
            "impact": ot_delta,
        })

        # 2. Average delay penalty (0 to -18)
        delay_pen = -min(18.0, round(avg_delay_days * 0.45, 1))
        score += delay_pen
        factors.append({
            "factor": "Số ngày trễ hạn trung bình",
            "value": f"{avg_delay_days} ngày",
            "impact": delay_pen,
        })

        # 3. Current worst overdue severity
        if max_overdue_days >= 60:
            sev_pen = -25.0
        elif max_overdue_days >= 31:
            sev_pen = -12.0
        elif max_overdue_days >= 15:
            sev_pen = -7.0
        elif max_overdue_days > 0:
            sev_pen = -3.0
        else:
            sev_pen = 5.0
        score += sev_pen
        factors.append({
            "factor": "Tuổi nợ quá hạn lớn nhất hiện tại",
            "value": f"{max_overdue_days} ngày",
            "impact": sev_pen,
        })

        # 4. Broken promises
        if broken_promises > 0:
            bp_pen = -15.0 * broken_promises
            score += bp_pen
            factors.append({
                "factor": "Thất hứa cam kết thanh toán",
                "value": f"{broken_promises} lần",
                "impact": bp_pen,
            })

        # 5. Credit limit utilization
        if utilization_pct >= 90:
            util_pen = -10.0
            score += util_pen
            factors.append({
                "factor": "Tỷ lệ sử dụng hạn mức tín dụng",
                "value": f"{utilization_pct}% (>= 90%)",
                "impact": util_pen,
            })
        elif utilization_pct > 0:
            factors.append({
                "factor": "Tỷ lệ sử dụng hạn mức tín dụng",
                "value": f"{utilization_pct}%",
                "impact": 0.0,
            })

        # 6. Historical paid volume loyalty bonus
        if total_paid_volume >= 100_000_000:
            score += 6.0
            factors.append({
                "factor": "Doanh số đã thanh toán tích lũy",
                "value": f"{total_paid_volume:,.0f} VND",
                "impact": 6.0,
            })

        score = max(5.0, min(98.0, round(score, 1)))

        if score >= 80:
            risk_tier = "A - Uy tin cao"
            tier_label = "Hạng A - Uy tín cao"
        elif score >= 62:
            risk_tier = "B - On dinh"
            tier_label = "Hạng B - Ổn định"
        elif score >= 42:
            risk_tier = "C - Can theo doi"
            tier_label = "Hạng C - Cần theo dõi"
        else:
            risk_tier = "D - Rui ro cao"
            tier_label = "Hạng D - Rủi ro cao"

        rec_tone = recommended_tone_for_invoice(score, max_overdue_days, broken_promises, policy=active_policy)

        profiles[customer] = {
            "customer": customer,
            "email": emails.get(customer, ""),
            "credit_score": score,
            "risk_tier": risk_tier,
            "tier_label": tier_label,
            "recommended_tone": rec_tone,
            "on_time_rate": on_time_rate,
            "avg_delay_days": avg_delay_days,
            "max_overdue_days": max_overdue_days,
            "paid_invoices_count": len(paid_invs),
            "overdue_invoices_count": len(overdue_invs),
            "total_paid_volume": total_paid_volume,
            "total_outstanding": total_outstanding,
            "overdue_outstanding": overdue_outstanding,
            "credit_limit": credit_limit,
            "credit_utilization_pct": utilization_pct,
            "broken_promises": broken_promises,
            "active_disputes": active_disputes,
            "payment_claims": sig.get("payment_claims", 0),
            "factors": factors,
            "evaluated_at": today.isoformat(),
        }

    return profiles
