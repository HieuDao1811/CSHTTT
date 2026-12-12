"""
Financials Service (ERPNext Core: Invoices, AR/AP, Payment Schedules, Aging)
All numbers are computed directly from live ERPNext documents.
"""

from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from typing import Any, Dict, List, Optional, Tuple

from ..config import settings
from ..erp_client import erp
from ..security import generate_portal_token
from .policy_config import get_debt_policy

logger = logging.getLogger(__name__)


def _parse_date(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    try:
        return date.fromisoformat(str(val)[:10])
    except ValueError:
        return None


def get_company_bank_info(bank_account_name: Optional[str] = None) -> Dict[str, str]:
    """Read company bank details and GL Account live from ERPNext Bank Account (with safe fallback)."""
    default_info = {
        "bank_account_name": "VCB Corporate VND - Vietcombank",
        "bank_name": "Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)",
        "account_no": "0011004567890",
        "account_holder": settings.company_name,
        "bank_gl": f"Vietcombank VND - {settings.company_abbr}",
        "swift": "BFTVVNVX",
    }
    try:
        target_doc: Optional[Dict[str, Any]] = None
        if bank_account_name:
            target_doc = erp.get_doc("Bank Account", bank_account_name)
        else:
            accounts = erp.get_list(
                "Bank Account",
                filters={"is_company_account": 1},
                fields=["name", "account_name", "bank", "account", "bank_account_no", "is_default"],
                limit=20,
            )
            for a in accounts:
                if a.get("is_default"):
                    target_doc = a
                    break
            if not target_doc and accounts:
                target_doc = accounts[0]
        if target_doc:
            bank_label = target_doc.get("bank") or "Vietcombank"
            swift = default_info["swift"]
            try:
                bank_doc = erp.get_doc("Bank", bank_label)
                if bank_doc.get("swift_number"):
                    swift = bank_doc["swift_number"]
            except Exception:
                pass
            return {
                "bank_account_name": target_doc.get("name") or default_info["bank_account_name"],
                "bank_name": bank_label,
                "account_no": target_doc.get("bank_account_no") or default_info["account_no"],
                "account_holder": settings.company_name,
                "bank_gl": target_doc.get("account") or default_info["bank_gl"],
                "swift": swift,
            }
    except Exception as exc:
        logger.debug("Fallback to default bank info: %s", exc)
    return default_info


def parse_aging_buckets(aging_buckets_str: Optional[str]) -> List[Tuple[str, str, int, Optional[int]]]:
    """
    Parse ERPNext Debt Policy `aging_buckets` (e.g. '1-15,16-30,31-60,60+')
    into structured (label, key, min_days, max_days) tuples after the 'Chưa đến hạn' bucket.
    """
    default_specs: List[Tuple[str, str, int, Optional[int]]] = [
        ("1 - 15 ngày", "1_15", 1, 15),
        ("16 - 30 ngày", "16_30", 16, 30),
        ("31 - 60 ngày", "31_60", 31, 60),
        ("Trên 60 ngày", "60_plus", 61, None),
    ]
    if not aging_buckets_str or not aging_buckets_str.strip():
        return default_specs
    parsed: List[Tuple[str, str, int, Optional[int]]] = []
    for raw in aging_buckets_str.split(","):
        tok = raw.strip()
        if not tok:
            continue
        m_range = re.match(r"^(\d+)\s*-\s*(\d+)$", tok)
        m_plus = re.match(r"^(\d+)\s*\+$", tok)
        if m_range:
            lo, hi = int(m_range.group(1)), int(m_range.group(2))
            if hi >= lo:
                parsed.append((f"{lo} - {hi} ngày", f"{lo}_{hi}", lo, hi))
        elif m_plus:
            lo = int(m_plus.group(1))
            parsed.append((f"Trên {lo} ngày", f"{lo}_plus", lo + 1, None))
    return parsed if parsed else default_specs


def classify_aging_bucket_label(overdue_days: int, aging_buckets_str: Optional[str] = None) -> str:
    if overdue_days <= 0:
        return "Chưa đến hạn"
    specs = parse_aging_buckets(aging_buckets_str)
    for label, _key, lo, hi in specs:
        if hi is None and overdue_days >= lo:
            return label
        if hi is not None and lo <= overdue_days <= hi:
            return label
    return specs[-1][0]


def _effective_overdue_days(
    due_date_str: Optional[str],
    outstanding: float,
    paid_amount: float,
    payment_schedule: Optional[List[Dict[str, Any]]] = None,
    today: Optional[date] = None,
) -> int:
    """
    Compute overdue days respecting Payment Schedule installments when present:
    if an earlier installment is past due and cumulative paid_amount has not covered it,
    overdue days start from that earliest unpaid installment's due_date.
    """
    if outstanding <= 0:
        return 0
    ref_today = today or date.today()
    if payment_schedule:
        sorted_sched = sorted(
            [row for row in payment_schedule if _parse_date(row.get("due_date"))],
            key=lambda r: _parse_date(r.get("due_date")) or ref_today,
        )
        remaining_paid = max(0.0, paid_amount)
        for row in sorted_sched:
            inst_amt = float(row.get("payment_amount") or 0)
            row_paid = float(row.get("paid_amount") or 0)
            if row_paid > 0:
                unpaid_inst = max(0.0, inst_amt - row_paid)
            else:
                covered = min(remaining_paid, inst_amt)
                remaining_paid = max(0.0, remaining_paid - covered)
                unpaid_inst = max(0.0, inst_amt - covered)
            if unpaid_inst > 1.0:
                inst_due = _parse_date(row.get("due_date"))
                if inst_due and ref_today > inst_due:
                    return (ref_today - inst_due).days
                return 0
    due = _parse_date(due_date_str)
    return (ref_today - due).days if (due and ref_today > due) else 0


def get_customer_emails() -> Dict[str, str]:
    """Fetch primary email per Customer from ERPNext Contact links."""
    emails: Dict[str, str] = {}
    customers = erp.get_all("Customer", fields=["name", "customer_primary_contact", "email_id"])
    for c in customers:
        if c.get("email_id"):
            emails[c["name"]] = c["email_id"]
    contacts = erp.get_all("Contact", fields=["name", "email_id"])
    contact_email = {ct["name"]: ct.get("email_id", "") for ct in contacts if ct.get("email_id")}
    for c in customers:
        if c["name"] not in emails and c.get("customer_primary_contact") in contact_email:
            emails[c["name"]] = contact_email[c["customer_primary_contact"]]
    return emails


def get_sales_invoices(include_schedule: bool = False) -> List[Dict[str, Any]]:
    today = date.today()
    invoices = erp.get_all(
        "Sales Invoice",
        filters={"docstatus": 1},
        fields=[
            "name",
            "customer",
            "posting_date",
            "due_date",
            "grand_total",
            "outstanding_amount",
            "status",
            "currency",
            "project",
            "cost_center",
            "remarks",
        ],
        order_by="due_date asc",
    )

    schedules_map: Dict[str, List[Dict[str, Any]]] = {}
    if include_schedule:
        open_names = [inv["name"] for inv in invoices if float(inv.get("outstanding_amount") or 0) > 0]
        if open_names:
            def _fetch_sched(inv_name: str) -> Tuple[str, List[Dict[str, Any]]]:
                try:
                    full = erp.get_doc("Sales Invoice", inv_name)
                    return inv_name, full.get("payment_schedule") or []
                except Exception as exc:
                    logger.warning("Failed to fetch payment_schedule for %s: %s", inv_name, exc)
                    return inv_name, []

            with ThreadPoolExecutor(max_workers=min(6, len(open_names))) as pool:
                for inv_name, sched in pool.map(_fetch_sched, open_names):
                    schedules_map[inv_name] = sched

    results: List[Dict[str, Any]] = []
    for inv in invoices:
        outstanding = float(inv.get("outstanding_amount") or 0)
        grand_total = float(inv.get("grand_total") or 0)
        paid_amount = max(0.0, grand_total - outstanding)
        sched = schedules_map.get(inv["name"]) if include_schedule else None
        overdue_days = _effective_overdue_days(
            inv.get("due_date"), outstanding, paid_amount, payment_schedule=sched, today=today
        )
        row = {
            **inv,
            "grand_total": grand_total,
            "outstanding_amount": outstanding,
            "paid_amount": paid_amount,
            "is_partial": outstanding > 0 and paid_amount > 0,
            "overdue_days": overdue_days,
            "portal_token": generate_portal_token(inv["name"]),
            "erpnext_url": f"{settings.erpnext_url}/app/sales-invoice/{inv['name']}",
        }
        if include_schedule:
            row["payment_schedule"] = sched or []
        results.append(row)
    return results


def get_purchase_invoices() -> List[Dict[str, Any]]:
    today = date.today()
    invoices = erp.get_all(
        "Purchase Invoice",
        filters={"docstatus": 1},
        fields=[
            "name",
            "supplier",
            "posting_date",
            "due_date",
            "grand_total",
            "outstanding_amount",
            "status",
            "currency",
            "project",
            "cost_center",
            "remarks",
        ],
        order_by="due_date asc",
    )
    results: List[Dict[str, Any]] = []
    for inv in invoices:
        due = _parse_date(inv.get("due_date"))
        outstanding = float(inv.get("outstanding_amount") or 0)
        grand_total = float(inv.get("grand_total") or 0)
        overdue_days = (today - due).days if (due and outstanding > 0 and today > due) else 0
        results.append(
            {
                **inv,
                "grand_total": grand_total,
                "outstanding_amount": outstanding,
                "paid_amount": max(0.0, grand_total - outstanding),
                "overdue_days": overdue_days,
                "erpnext_url": f"{settings.erpnext_url}/app/purchase-invoice/{inv['name']}",
            }
        )
    return results


def get_ar_aging(
    sales_invoices: Optional[List[Dict[str, Any]]] = None,
    aging_buckets_str: Optional[str] = None,
) -> List[Dict[str, Any]]:
    if sales_invoices is None:
        sales_invoices = get_sales_invoices(include_schedule=False)
    if aging_buckets_str is None:
        policy = get_debt_policy()
        aging_buckets_str = policy.get("aging_buckets")
    specs = parse_aging_buckets(aging_buckets_str)
    buckets = [{"label": "Chưa đến hạn", "key": "current", "amount": 0.0, "count": 0}] + [
        {"label": label, "key": key, "amount": 0.0, "count": 0}
        for label, key, _lo, _hi in specs
    ]
    for inv in sales_invoices:
        out = float(inv["outstanding_amount"])
        if out <= 0:
            continue
        d = int(inv["overdue_days"])
        if d <= 0:
            idx = 0
        else:
            idx = len(buckets) - 1
            for s_idx, (_label, _key, lo, hi) in enumerate(specs, start=1):
                if (hi is None and d >= lo) or (hi is not None and lo <= d <= hi):
                    idx = s_idx
                    break
        buckets[idx]["amount"] += out
        buckets[idx]["count"] += 1
    return buckets


def create_sales_invoice(
    customer: str,
    item_code: str,
    rate: float,
    due_days: int,
    project: Optional[str] = None,
    remarks: str = "",
    installment_50_50: bool = False,
) -> Dict[str, Any]:
    today = date.today()
    if due_days < 0:
        # Demo convenience: allow creating an already-overdue invoice
        due_date = today + timedelta(days=due_days)
        posting_date = due_date - timedelta(days=15)
    else:
        posting_date = today
        due_date = today + timedelta(days=due_days)

    payload: Dict[str, Any] = {
        "customer": customer,
        "company": settings.company_name,
        "currency": settings.default_currency,
        "set_posting_time": 1,
        "posting_date": posting_date.isoformat(),
        "due_date": due_date.isoformat(),
        "remarks": remarks,
        "items": [{"item_code": item_code, "qty": 1, "rate": rate}],
    }
    if project:
        payload["project"] = project
    if installment_50_50:
        half = round(rate / 2, 0)
        mid_due = posting_date + timedelta(days=max(5, abs(due_days) // 2))
        payload["payment_schedule"] = [
            {"due_date": mid_due.isoformat(), "invoice_portion": 50, "payment_amount": half, "description": "Đợt 1 (50%)"},
            {"due_date": due_date.isoformat(), "invoice_portion": 50, "payment_amount": rate - half, "description": "Đợt 2 (50%)"},
        ]
    doc = erp.create_doc("Sales Invoice", payload, submit=True)
    return {
        "name": doc["name"],
        "customer": doc["customer"],
        "grand_total": doc["grand_total"],
        "outstanding_amount": doc["outstanding_amount"],
        "due_date": doc["due_date"],
        "erpnext_url": f"{settings.erpnext_url}/app/sales-invoice/{doc['name']}",
    }


def create_purchase_invoice(
    supplier: str,
    item_code: str,
    rate: float,
    due_days: int,
    project: Optional[str] = None,
    remarks: str = "",
) -> Dict[str, Any]:
    today = date.today()
    if due_days < 0:
        due_date = today + timedelta(days=due_days)
        posting_date = due_date - timedelta(days=15)
    else:
        posting_date = today
        due_date = today + timedelta(days=due_days)

    payload: Dict[str, Any] = {
        "supplier": supplier,
        "company": settings.company_name,
        "currency": settings.default_currency,
        "set_posting_time": 1,
        "posting_date": posting_date.isoformat(),
        "due_date": due_date.isoformat(),
        "remarks": remarks,
        "items": [{"item_code": item_code, "qty": 1, "rate": rate}],
    }
    if project:
        payload["project"] = project
    doc = erp.create_doc("Purchase Invoice", payload, submit=True)
    return {
        "name": doc["name"],
        "supplier": doc["supplier"],
        "grand_total": doc["grand_total"],
        "outstanding_amount": doc["outstanding_amount"],
        "due_date": doc["due_date"],
        "erpnext_url": f"{settings.erpnext_url}/app/purchase-invoice/{doc['name']}",
    }


def record_payment_entry(
    invoice_doctype: str,
    invoice_name: str,
    amount: float,
    reference_no: str = "MANUAL-CK",
    posting_date: Optional[str] = None,
    bank_account_name: Optional[str] = None,
) -> Dict[str, Any]:
    inv = erp.get_doc(invoice_doctype, invoice_name)
    outstanding = float(inv.get("outstanding_amount") or 0)
    if outstanding <= 0:
        raise ValueError(f"Chứng từ {invoice_name} đã được thanh toán đủ (dư nợ = 0).")
    alloc = min(float(amount), outstanding)
    pdate = posting_date or date.today().isoformat()
    bank_gl = get_company_bank_info(bank_account_name)["bank_gl"]

    if invoice_doctype == "Sales Invoice":
        payload = {
            "payment_type": "Receive",
            "company": settings.company_name,
            "posting_date": pdate,
            "party_type": "Customer",
            "party": inv["customer"],
            "paid_to": bank_gl,
            "paid_amount": alloc,
            "received_amount": alloc,
            "reference_no": reference_no,
            "reference_date": pdate,
            "references": [
                {
                    "reference_doctype": "Sales Invoice",
                    "reference_name": invoice_name,
                    "allocated_amount": alloc,
                }
            ],
        }
    else:
        payload = {
            "payment_type": "Pay",
            "company": settings.company_name,
            "posting_date": pdate,
            "party_type": "Supplier",
            "party": inv["supplier"],
            "paid_from": bank_gl,
            "paid_amount": alloc,
            "received_amount": alloc,
            "reference_no": reference_no,
            "reference_date": pdate,
            "references": [
                {
                    "reference_doctype": "Purchase Invoice",
                    "reference_name": invoice_name,
                    "allocated_amount": alloc,
                }
            ],
        }
    pe = erp.create_doc("Payment Entry", payload, submit=True)
    return {
        "payment_entry": pe["name"],
        "allocated_amount": alloc,
        "invoice_name": invoice_name,
        "remaining_outstanding": max(0.0, outstanding - alloc),
        "erpnext_url": f"{settings.erpnext_url}/app/payment-entry/{pe['name']}",
    }
