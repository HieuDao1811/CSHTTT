"""
Customer Self-Service Portal API (Closes the two-way Customer Feedback Loop from Slide 8 & 11)
Customers open the magic link inside their Mailpit reminder email (or pick their company in Portal)
to view live ERPNext invoices, bank transfer details, and submit:
  1. Promise-to-Pay (Hẹn ngày thanh toán)
  2. Payment Claim (Báo đã chuyển khoản kèm mã giao dịch)
  3. Invoice Dispute (Khiếu nại / Tranh chấp)
Every response writes directly to ERPNext `Debt Follow Up` + `Reminder Event` (outcome='Replied')
and triggers AI Guardrails automatically!
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from ..config import settings
from ..erp_client import ERPNextError, erp
from ..security import generate_portal_token, verify_portal_token
from ..services.ai_agent import sync_overdue_follow_ups
from ..services.financials import get_company_bank_info, get_customer_emails, get_sales_invoices

router = APIRouter(prefix="/api/portal", tags=["Customer Self-Service Portal"])


class CustomerPortalResponse(BaseModel):
    invoice_name: str
    action: Literal["promise", "claim_payment", "dispute"]
    promise_date: Optional[str] = None
    transfer_ref: Optional[str] = None
    transfer_amount: Optional[float] = None
    note: str = ""
    token: Optional[str] = None


def _ensure_portal_access(invoice_name: str, token: Optional[str]) -> None:
    """
    Enforce signed HMAC token in production (`DEMO_MODE=false`).
    When a token IS provided in demo mode, still verify it to catch tampered links.
    """
    if token:
        if not verify_portal_token(invoice_name, token):
            raise HTTPException(status_code=403, detail="Liên kết Cổng Khách hàng không hợp lệ hoặc đã hết hạn.")
        return
    if not settings.demo_mode:
        raise HTTPException(
            status_code=401,
            detail="Vui lòng mở liên kết bảo mật (có mã xác thực) từ email nhắc nợ để truy cập hóa đơn.",
        )


@router.get("/customers")
def portal_list_customers():
    if not settings.demo_mode:
        raise HTTPException(status_code=403, detail="Danh sách khách hàng chỉ khả dụng trong chế độ Demo.")
    try:
        invs = get_sales_invoices(include_schedule=False)
        emails = get_customer_emails()
        by_cust = {}
        for inv in invs:
            c = inv["customer"]
            entry = by_cust.setdefault(
                c,
                {
                    "customer": c,
                    "email": emails.get(c, ""),
                    "open_invoices": 0,
                    "total_outstanding": 0.0,
                    "overdue_outstanding": 0.0,
                },
            )
            if inv["outstanding_amount"] > 0:
                entry["open_invoices"] += 1
                entry["total_outstanding"] += inv["outstanding_amount"]
                if inv["overdue_days"] > 0:
                    entry["overdue_outstanding"] += inv["outstanding_amount"]
        return {"customers": sorted(by_cust.values(), key=lambda x: -x["overdue_outstanding"])}
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


def _build_customer_portal_payload(customer_name: str, scoped_invoice: Optional[str] = None):
    invs = [i for i in get_sales_invoices(include_schedule=True) if i["customer"] == customer_name]
    if scoped_invoice and not settings.demo_mode:
        invs = [i for i in invs if i["name"] == scoped_invoice]
    fups = erp.get_all(
        "Debt Follow Up",
        filters={"customer": customer_name},
        fields=["name", "invoice", "status", "promise_date", "dispute_reason"],
    )
    fup_map = {f["invoice"]: f for f in fups}
    for inv in invs:
        f = fup_map.get(inv["name"])
        inv["follow_up"] = f
        inv["transfer_memo"] = f"TT HOA DON {inv['name']}"
        inv["portal_token"] = generate_portal_token(inv["name"])
    bank = get_company_bank_info()
    return {
        "customer": customer_name,
        "email": get_customer_emails().get(customer_name, ""),
        "bank_info": {
            "bank_name": bank["bank_name"],
            "account_no": bank["account_no"],
            "account_holder": bank["account_holder"],
            "swift": bank["swift"],
        },
        "summary": {
            "total_outstanding": sum(i["outstanding_amount"] for i in invs),
            "overdue_outstanding": sum(i["outstanding_amount"] for i in invs if i["overdue_days"] > 0),
            "paid_total": sum(i["paid_amount"] for i in invs),
        },
        "invoices": invs,
    }


@router.get("/customer/{customer_name}")
def portal_customer_invoices(customer_name: str):
    if not settings.demo_mode:
        raise HTTPException(status_code=403, detail="Tra cứu tự do theo tên khách hàng đã tắt (DEMO_MODE=false).")
    try:
        return _build_customer_portal_payload(customer_name)
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/invoice/{invoice_name}")
def portal_invoice_lookup(invoice_name: str, token: Optional[str] = Query(default=None)):
    _ensure_portal_access(invoice_name, token)
    try:
        inv = erp.get_doc("Sales Invoice", invoice_name)
        return _build_customer_portal_payload(inv["customer"], scoped_invoice=invoice_name)
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/respond")
def portal_customer_respond(req: CustomerPortalResponse):
    _ensure_portal_access(req.invoice_name, req.token)
    try:
        # Ensure Debt Follow Up exists on ERPNext
        existing = erp.get_list("Debt Follow Up", filters={"invoice": req.invoice_name}, fields=["name"])
        if not existing:
            sync_overdue_follow_ups()
            existing = erp.get_list("Debt Follow Up", filters={"invoice": req.invoice_name}, fields=["name"])
        if not existing:
            inv = erp.get_doc("Sales Invoice", req.invoice_name)
            created = erp.create_doc(
                "Debt Follow Up",
                {
                    "customer": inv["customer"],
                    "invoice": req.invoice_name,
                    "status": "Open",
                    "outstanding_amount": float(inv.get("outstanding_amount") or 0),
                },
            )
            fup_name = created["name"]
        else:
            fup_name = existing[0]["name"]

        fup_doc = erp.get_doc("Debt Follow Up", fup_name)
        inv_doc = erp.get_doc("Sales Invoice", req.invoice_name)
        live_balance = float(inv_doc.get("outstanding_amount") or 0)
        events = fup_doc.get("reminder_events") or []
        now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")

        update_payload = {}
        if req.action == "promise":
            if not req.promise_date:
                raise HTTPException(status_code=400, detail="Vui lòng chọn ngày cam kết thanh toán.")
            update_payload["status"] = "Promised"
            update_payload["promise_date"] = req.promise_date
            summary_msg = f"[Customer Portal] Khách hàng cam kết thanh toán vào ngày {req.promise_date}. Ghi chú: {req.note or 'Không có'}"
            subject_ev = f"Khách hàng cam kết thanh toán ({req.promise_date})"
        elif req.action == "claim_payment":
            ref = (req.transfer_ref or "CHUA-NHAP-MA").strip()
            amt = req.transfer_amount or live_balance
            claim_txt = f"[KH BÁO ĐÃ CK] Mã GD: {ref} | Số tiền: {amt:,.0f} VND | {req.note or 'Chờ kế toán đối soát sao kê'}"
            update_payload["status"] = "Paused"
            update_payload["dispute_reason"] = claim_txt
            summary_msg = f"[Customer Portal] {claim_txt}"
            subject_ev = f"Khách báo đã chuyển khoản ({ref})"
        else:
            if not req.note.strip():
                raise HTTPException(status_code=400, detail="Vui lòng nhập lý do khiếu nại / tranh chấp.")
            update_payload["status"] = "Disputed"
            update_payload["dispute_reason"] = req.note.strip()
            summary_msg = f"[Customer Portal] Khách hàng gửi tranh chấp: {req.note.strip()}"
            subject_ev = "Khách hàng gửi khiếu nại / tranh chấp hóa đơn"

        events.append(
            {
                "tone_level": fup_doc.get("recommended_tone") or "SOFT",
                "subject": subject_ev,
                "draft_body": summary_msg,
                "ai_rationale": "Phản hồi trực tiếp từ Cổng Khách hàng — Guardrail AI tự động kích hoạt tạm dừng nhắc nợ.",
                "ai_provider": "Customer Self-Service Portal",
                "checked_at": now_str,
                "balance_at_check": live_balance,
                "sent_at": now_str,
                "outcome": "Replied",
            }
        )
        update_payload["reminder_events"] = events
        update_payload["last_ai_analysis"] = summary_msg

        erp.update_doc("Debt Follow Up", fup_name, update_payload)
        return {
            "ok": True,
            "follow_up_name": fup_name,
            "invoice_name": req.invoice_name,
            "new_status": update_payload["status"],
            "message": f"Đã ghi nhận phản hồi trực tiếp lên ERPNext ({fup_name})! Hệ thống AI đã tự động tạm dừng nhắc nợ cho hóa đơn {req.invoice_name}.",
        }
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
