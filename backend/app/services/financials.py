"""
Financials Service (Mid-term Module: Invoices, AR/AP, Payment Schedules, Aging)
All numbers are computed directly from live ERPNext documents.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Dict, List, Optional

from ..config import settings
from ..erp_client import erp


def _parse_date(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    try:
        return date.fromisoformat(str(val)[:10])
    except ValueError:
        return None


def get_customer_emails() -> Dict[str, str]:
    """Fetch primary email per Customer from ERPNext Contact links."""
    emails: Dict[str, str] = {}
    customers = erp.get_list("Customer", fields=["name", "customer_primary_contact", "email_id"], limit=200)
    for c in customers:
        if c.get("email_id"):
            emails[c["name"]] = c["email_id"]
    contacts = erp.get_list("Contact", fields=["name", "email_id"], limit=300)
    contact_email = {ct["name"]: ct.get("email_id", "") for ct in contacts if ct.get("email_id")}
    for c in customers:
        if c["name"] not in emails and c.get("customer_primary_contact") in contact_email:
            emails[c["name"]] = contact_email[c["customer_primary_contact"]]
    return emails


def get_sales_invoices(include_schedule: bool = False) -> List[Dict[str, Any]]:
    today = date.today()
    invoices = erp.get_list(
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
        limit=200,
    )
    results: List[Dict[str, Any]] = []
    for inv in invoices:
        due = _parse_date(inv.get("due_date"))
        outstanding = float(inv.get("outstanding_amount") or 0)
        grand_total = float(inv.get("grand_total") or 0)
        paid_amount = max(0.0, grand_total - outstanding)
        overdue_days = (today - due).days if (due and outstanding > 0 and today > due) else 0
        row = {
            **inv,
            "grand_total": grand_total,
            "outstanding_amount": outstanding,
            "paid_amount": paid_amount,
            "is_partial": outstanding > 0 and paid_amount > 0,
            "overdue_days": overdue_days,
            "erpnext_url": f"{settings.erpnext_url}/app/sales-invoice/{inv['name']}",
        }
        if include_schedule and outstanding > 0:
            try:
                full = erp.get_doc("Sales Invoice", inv["name"])
                row["payment_schedule"] = full.get("payment_schedule", [])
            except Exception:
                row["payment_schedule"] = []
        results.append(row)
    return results


def get_purchase_invoices() -> List[Dict[str, Any]]:
    today = date.today()
    invoices = erp.get_list(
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
        limit=200,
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


def get_ar_aging(sales_invoices: Optional[List[Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
    if sales_invoices is None:
        sales_invoices = get_sales_invoices(include_schedule=False)
    buckets = [
        {"label": "Chưa đến hạn", "key": "current", "amount": 0.0, "count": 0},
        {"label": "1 - 15 ngày", "key": "1_15", "amount": 0.0, "count": 0},
        {"label": "16 - 30 ngày", "key": "16_30", "amount": 0.0, "count": 0},
        {"label": "31 - 60 ngày", "key": "31_60", "amount": 0.0, "count": 0},
        {"label": "Trên 60 ngày", "key": "60_plus", "amount": 0.0, "count": 0},
    ]
    for inv in sales_invoices:
        out = float(inv["outstanding_amount"])
        if out <= 0:
            continue
        d = int(inv["overdue_days"])
        if d <= 0:
            idx = 0
        elif d <= 15:
            idx = 1
        elif d <= 30:
            idx = 2
        elif d <= 60:
            idx = 3
        else:
            idx = 4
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


def record_payment_entry(
    invoice_doctype: str,
    invoice_name: str,
    amount: float,
    reference_no: str = "MANUAL-CK",
    posting_date: Optional[str] = None,
) -> Dict[str, Any]:
    inv = erp.get_doc(invoice_doctype, invoice_name)
    outstanding = float(inv.get("outstanding_amount") or 0)
    if outstanding <= 0:
        raise ValueError(f"Chứng từ {invoice_name} đã được thanh toán đủ (dư nợ = 0).")
    alloc = min(float(amount), outstanding)
    pdate = posting_date or date.today().isoformat()
    bank_gl = f"Vietcombank VND - {settings.company_abbr}"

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
