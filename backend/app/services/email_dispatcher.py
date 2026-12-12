"""
Human-in-the-Loop Email Approval, Pre-Send Live Balance Check & SMTP Dispatcher
Implements every control from 01-frappe-framework.svg & 02-doctype.svg:
1. Pre-send live ERPNext balance check (`checked_at`, `balance_at_check`) -> aborts if already paid!
2. Dispute & Promise-to-Pay guardrail check -> aborts if disputed or promised!
3. Idempotency check (`send_key`) -> prevents duplicate emails!
4. Real SMTP delivery to Mailpit (viewable live at http://localhost:8025)!
5. Full audit trail persisted to ERPNext `Debt Follow Up` -> `Reminder Event` child table!
"""

from __future__ import annotations

import html
import logging
import smtplib
import threading
import urllib.parse
from datetime import date, datetime, timezone
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Dict, List, Optional

from ..config import settings
from ..erp_client import ERPNextError, erp
from ..security import generate_portal_token
from .ai_agent import _check_guardrail
from .approval_workflow import assert_can_approve, resolve_erpnext_user_link
from .financials import get_customer_emails
from .policy_config import get_debt_policy

logger = logging.getLogger(__name__)

# Per-invoice lock prevents concurrent double-send race conditions
_SEND_LOCKS_GUARD = threading.Lock()
_INVOICE_SEND_LOCKS: Dict[str, threading.Lock] = {}


def _get_invoice_lock(invoice_name: str) -> threading.Lock:
    with _SEND_LOCKS_GUARD:
        lock = _INVOICE_SEND_LOCKS.get(invoice_name)
        if lock is None:
            lock = threading.Lock()
            _INVOICE_SEND_LOCKS[invoice_name] = lock
        return lock


def _now_erp() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _parse_event_date(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    try:
        return date.fromisoformat(str(val)[:10])
    except ValueError:
        return None


def _check_cooldown_violation(
    events: List[Dict[str, Any]],
    cooldown_days: int,
    today: Optional[date] = None,
) -> Optional[Dict[str, Any]]:
    """Enforce `reminder_cooldown` from ERPNext Debt Policy across sent events."""
    if cooldown_days <= 0:
        return None
    ref_today = today or date.today()
    latest_sent: Optional[date] = None
    for ev in events:
        if ev.get("outcome") != "Sent":
            continue
        sdate = _parse_event_date(ev.get("sent_at") or ev.get("checked_at"))
        if sdate and (latest_sent is None or sdate > latest_sent):
            latest_sent = sdate
    if latest_sent is None:
        return None
    days_elapsed = (ref_today - latest_sent).days
    if 0 <= days_elapsed < cooldown_days:
        return {
            "last_sent_date": latest_sent.isoformat(),
            "days_elapsed": days_elapsed,
            "cooldown_days": cooldown_days,
            "remaining_days": cooldown_days - days_elapsed,
        }
    return None


def _persist_events_safely(follow_up_name: str, payload: Dict[str, Any]) -> None:
    """Persist Reminder Event audit trail; falls back cleanly if ERPNext schema lacks new Select option."""
    try:
        erp.update_doc("Debt Follow Up", follow_up_name, payload)
    except ERPNextError as exc:
        if "Skipped - Payment Claimed" in str(exc) and "reminder_events" in payload:
            fallback_events = []
            for ev in payload["reminder_events"]:
                ev_copy = dict(ev)
                if ev_copy.get("outcome") == "Skipped - Payment Claimed":
                    ev_copy["outcome"] = "Skipped - Disputed"
                fallback_events.append(ev_copy)
            erp.update_doc("Debt Follow Up", follow_up_name, {**payload, "reminder_events": fallback_events})
        else:
            raise


def get_smtp_status() -> Dict[str, Any]:
    host = (settings.smtp_host or "localhost").strip()
    port = int(settings.smtp_port or 1025)
    is_mailpit = host in ("localhost", "127.0.0.1", "mailpit") and port == 1025
    return {
        "host": host,
        "port": port,
        "user": (settings.smtp_user or "").strip(),
        "password_configured": bool((settings.smtp_password or "").strip()),
        "use_tls": bool(settings.smtp_use_tls),
        "use_ssl": bool(settings.smtp_use_ssl),
        "from_email": (settings.smtp_from_email or "").strip(),
        "from_name": (settings.smtp_from_name or "").strip(),
        "reply_to": (settings.imap_user or "").strip() or (settings.smtp_from_email or "").strip(),
        "mode": "Mailpit Sandbox" if is_mailpit else "Real SMTP Server",
        "is_mailpit": is_mailpit,
    }


def _open_smtp_connection(timeout: int = 10):
    host = (settings.smtp_host or "localhost").strip()
    port = int(settings.smtp_port or 1025)
    if settings.smtp_use_ssl or port == 465:
        server = smtplib.SMTP_SSL(host, port, timeout=timeout)
    else:
        server = smtplib.SMTP(host, port, timeout=timeout)
        if settings.smtp_use_tls:
            server.starttls()
    if settings.smtp_user and settings.smtp_password:
        server.login(settings.smtp_user.strip(), settings.smtp_password.strip())
    return server


def test_smtp_connection() -> Dict[str, Any]:
    """Verify SMTP connectivity and credentials without sending any email."""
    st = get_smtp_status()
    with _open_smtp_connection(timeout=12) as server:
        server.noop()
    return {
        "ok": True,
        "host": st["host"],
        "port": st["port"],
        "mode": st["mode"],
        "message": f"Kết nối SMTP thành công tới {st['host']}:{st['port']} ({st['mode']}).",
    }


def _build_html_email(subject: str, body_text: str, invoice_name: str, tone_level: str, balance_vnd: float) -> str:
    tone_colors = {
        "SOFT": ("#0ea5e9", "#f0f9ff", "Nhắc nhẹ & Thiện chí"),
        "FIRM": ("#2563eb", "#eff6ff", "Đề nghị Thanh toán"),
        "WARNING": ("#d97706", "#fffbeb", "Cảnh báo Công nợ"),
        "ESCALATED": ("#dc2626", "#fef2f2", "Cảnh báo Cuối & Pháp chế"),
    }
    accent, bg, badge = tone_colors.get(tone_level, ("#2563eb", "#eff6ff", "Thông báo Công nợ"))
    paragraphs = "".join(
        f"<p style='margin:0 0 12px 0;line-height:1.65;color:#1e293b;'>{html.escape(line)}</p>"
        if line.strip()
        else "<div style='height:6px'></div>"
        for line in body_text.splitlines()
    )
    balance_fmt = f"{balance_vnd:,.0f} VND".replace(",", ".")
    token = generate_portal_token(invoice_name)
    portal_base = settings.portal_base_url.rstrip("/")
    portal_url = f"{portal_base}/?portal={urllib.parse.quote(invoice_name, safe='')}&token={urllib.parse.quote(token, safe='')}"
    return f"""
    <!DOCTYPE html>
    <html>
      <body style="font-family:'Segoe UI',Arial,sans-serif;background:#f8fafc;padding:24px;margin:0;">
        <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
          <div style="background:{accent};padding:20px 28px;color:#ffffff;">
            <div style="font-size:12px;letter-spacing:0.8px;text-transform:uppercase;opacity:0.9;">{html.escape(settings.company_name)} · ERPNext Automated AR</div>
            <h2 style="margin:6px 0 0 0;font-size:19px;font-weight:700;">{html.escape(subject)}</h2>
          </div>
          <div style="background:{bg};padding:12px 28px;border-bottom:1px solid #e2e8f0;font-size:13px;color:#334155;">
            <strong>Cấp độ:</strong> {badge} &nbsp;|&nbsp; <strong>Hóa đơn:</strong> {html.escape(invoice_name)} &nbsp;|&nbsp; <strong>Số dư xác minh ERPNext:</strong> {balance_fmt}
          </div>
          <div style="padding:26px 28px;font-size:14.5px;">
            {paragraphs}
            <div style="margin-top:22px;padding:16px;background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;text-align:center;">
              <div style="font-size:13px;color:#334155;margin-bottom:10px;">
                Quý khách đã chuyển khoản, cần hẹn ngày thanh toán hoặc cần đối chiếu hóa đơn?
              </div>
              <a href="{portal_url}" style="display:inline-block;background:{accent};color:#ffffff;text-decoration:none;font-weight:700;font-size:13.5px;padding:10px 22px;border-radius:8px;">
                Phản hồi / Xác nhận Thanh toán Online →
              </a>
            </div>
          </div>
          <div style="background:#f1f5f9;padding:14px 28px;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;">
            Email này được đối chiếu số dư trực tiếp từ ERPNext trước khi gửi và đã được phê duyệt bởi Phòng Kế toán.
          </div>
        </div>
      </body>
    </html>
    """


def approve_and_send_reminder(
    follow_up_name: str,
    invoice_name: str,
    tone_level: str,
    subject: str,
    body: str,
    approved_by: str = "Administrator",
    verified_roles: Optional[set] = None,
    force_new_send_key: bool = False,
) -> Dict[str, Any]:
    # Enforce Level-2 Checker authority (Accounts Manager / System Manager) strictly from verified ERPNext roles
    assert_can_approve(approved_by, verified_roles)
    safe_approver = resolve_erpnext_user_link(approved_by)
    with _get_invoice_lock(invoice_name):
        return _approve_and_send_locked(
            follow_up_name=follow_up_name,
            invoice_name=invoice_name,
            tone_level=tone_level,
            subject=subject,
            body=body,
            approved_by=safe_approver,
            force_new_send_key=force_new_send_key,
        )


def _approve_and_send_locked(
    follow_up_name: str,
    invoice_name: str,
    tone_level: str,
    subject: str,
    body: str,
    approved_by: str,
    force_new_send_key: bool,
) -> Dict[str, Any]:
    checked_at = _now_erp()
    approved_at = checked_at
    today = date.today()
    policy = get_debt_policy()

    # 1. LIVE PRE-SEND BALANCE CHECK against ERPNext Sales Invoice!
    live_invoice = erp.get_doc("Sales Invoice", invoice_name)
    live_balance = float(live_invoice.get("outstanding_amount") or 0)
    customer = live_invoice.get("customer")

    fup_doc = erp.get_doc("Debt Follow Up", follow_up_name)
    events = list(fup_doc.get("reminder_events") or [])

    # Abort if already paid (e.g., reconciled via Bank Reconciliation seconds before send!)
    if live_balance <= 0:
        events.append(
            {
                "tone_level": tone_level,
                "subject": subject,
                "draft_body": body,
                "approved_by": approved_by,
                "approved_at": approved_at,
                "checked_at": checked_at,
                "balance_at_check": 0,
                "outcome": "Skipped - Paid",
                "ai_rationale": "Hệ thống tự động HỦY GỬI vì kiểm tra số dư trực tiếp trên ERPNext = 0 VND (đã thanh toán/đối soát).",
            }
        )
        _persist_events_safely(
            follow_up_name,
            {
                "status": "Resolved",
                "outstanding_amount": 0,
                "overdue_days": 0,
                "reminder_events": events,
            },
        )
        return {
            "sent": False,
            "outcome": "Skipped - Paid",
            "balance_at_check": 0,
            "checked_at": checked_at,
            "message": f"ĐÃ CHẶN GỬI AN TOÀN! Hóa đơn {invoice_name} vừa được thanh toán đủ (số dư ERPNext = 0 VND). Hồ sơ đã tự động chuyển sang Resolved.",
        }

    # 2. GUARDRAIL RE-CHECK respecting live ERPNext `Debt Policy` toggles
    guardrail = _check_guardrail(fup_doc, policy)
    if guardrail:
        reason_code = guardrail["reason_code"]
        outcome_map = {
            "PAYMENT_CLAIMED": "Skipped - Payment Claimed",
            "DISPUTED": "Skipped - Disputed",
            "PROMISED": "Skipped - Promised",
        }
        outcome = outcome_map.get(reason_code, "Skipped - Disputed")
        events.append(
            {
                "tone_level": tone_level,
                "subject": subject,
                "approved_by": approved_by,
                "approved_at": approved_at,
                "checked_at": checked_at,
                "balance_at_check": live_balance,
                "outcome": outcome,
                "ai_rationale": guardrail["message"],
            }
        )
        _persist_events_safely(follow_up_name, {"reminder_events": events})
        return {
            "sent": False,
            "outcome": outcome,
            "balance_at_check": live_balance,
            "checked_at": checked_at,
            "message": f"Chặn gửi an toàn! {guardrail['message']}",
        }

    # 3. IDEMPOTENCY KEY CHECK (`send_key`) & `reminder_cooldown` FROM DEBT POLICY
    base_send_key = f"{invoice_name}:{tone_level}:{today.isoformat()}"
    send_key = f"{base_send_key}:{int(datetime.now().timestamp())}" if force_new_send_key else base_send_key
    if not force_new_send_key:
        for ev in events:
            if ev.get("send_key") == send_key and ev.get("outcome") == "Sent":
                return {
                    "sent": False,
                    "outcome": "Duplicate Prevented",
                    "send_key": send_key,
                    "balance_at_check": live_balance,
                    "checked_at": checked_at,
                    "message": f"Idempotency Guard: Thư nhắc nợ ({send_key}) đã được gửi hôm nay. Bật 'Gửi lại' nếu muốn tạo send_key mới.",
                }
        cooldown_days = int(policy.get("reminder_cooldown") or 0)
        cooldown_hit = _check_cooldown_violation(events, cooldown_days, today=today)
        if cooldown_hit:
            return {
                "sent": False,
                "outcome": "Cooldown Active",
                "send_key": send_key,
                "balance_at_check": live_balance,
                "checked_at": checked_at,
                "cooldown": cooldown_hit,
                "message": (
                    f"Debt Policy Cooldown ({cooldown_hit['cooldown_days']} ngày): Hóa đơn {invoice_name} đã được nhắc vào "
                    f"{cooldown_hit['last_sent_date']} (còn {cooldown_hit['remaining_days']} ngày nghỉ). Bật 'Gửi lại' để bỏ qua cooldown."
                ),
            }

    # 4. DATA QUALITY GATE + RESOLVE CUSTOMER EMAIL & DISPATCH VIA SMTP (MAILPIT / TLS SMTP)
    emails_map = get_customer_emails()
    recipient = emails_map.get(customer, "")
    if not recipient or "@" not in recipient or recipient.endswith("@example.vn"):
        return {
            "sent": False,
            "outcome": "Blocked - Data Quality Gate",
            "balance_at_check": live_balance,
            "checked_at": checked_at,
            "message": f"Cổng chất lượng dữ liệu chặn gửi: khách hàng {customer} chưa có email đầu mối hợp lệ trên ERPNext Contact (không tự suy đoán).",
        }

    msg = MIMEMultipart("mixed")
    msg["Subject"] = subject
    msg["From"] = f"{settings.smtp_from_name} <{settings.smtp_from_email}>"
    msg["To"] = recipient
    if (settings.imap_user or "").strip():
        msg["Reply-To"] = settings.imap_user.strip()
    msg["X-ERPNext-Invoice"] = invoice_name
    msg["X-Debt-Send-Key"] = send_key
    msg["X-Tone-Level"] = tone_level

    alt_part = MIMEMultipart("alternative")
    alt_part.attach(MIMEText(body, "plain", "utf-8"))
    alt_part.attach(MIMEText(_build_html_email(subject, body, invoice_name, tone_level, live_balance), "html", "utf-8"))
    msg.attach(alt_part)

    pdf_attached = False
    try:
        download_pdf = getattr(erp, "download_pdf", None)
        if callable(download_pdf):
            pdf_bytes = download_pdf("Sales Invoice", invoice_name)
            if pdf_bytes and pdf_bytes.startswith(b"%PDF"):
                pdf_part = MIMEApplication(pdf_bytes, _subtype="pdf")
                pdf_part.add_header("Content-Disposition", "attachment", filename=f"{invoice_name}.pdf")
                msg.attach(pdf_part)
                pdf_attached = True
    except Exception as pdf_exc:
        logger.debug("Optional ERPNext PDF attachment skipped for %s: %s", invoice_name, pdf_exc)

    sent_at = _now_erp()
    try:
        with _open_smtp_connection(timeout=12) as server:
            server.sendmail(settings.smtp_from_email, [recipient], msg.as_string())
    except Exception as exc:
        logger.error("SMTP delivery failed for %s: %s", invoice_name, exc)
        events.append(
            {
                "tone_level": tone_level,
                "subject": subject,
                "draft_body": body,
                "approved_by": approved_by,
                "approved_at": approved_at,
                "checked_at": checked_at,
                "balance_at_check": live_balance,
                "send_key": send_key,
                "outcome": "Failed",
                "ai_rationale": f"Lỗi SMTP: {exc}",
            }
        )
        _persist_events_safely(follow_up_name, {"reminder_events": events})
        raise RuntimeError(f"Gửi SMTP tới {settings.smtp_host}:{settings.smtp_port} thất bại: {exc}") from exc

    # 5. WRITE AUDIT RECORD BACK TO ERPNEXT `Reminder Event`
    events.append(
        {
            "tone_level": tone_level,
            "subject": subject,
            "draft_body": body,
            "approved_by": approved_by,
            "approved_at": approved_at,
            "checked_at": checked_at,
            "balance_at_check": live_balance,
            "send_key": send_key,
            "sent_at": sent_at,
            "outcome": "Sent",
        }
    )
    new_status = "Escalated" if tone_level == "ESCALATED" else "Approved"
    _persist_events_safely(
        follow_up_name,
        {
            "status": new_status,
            "outstanding_amount": live_balance,
            "reminder_events": events,
        },
    )

    mailpit_url = settings.mailpit_url.rstrip("/")
    smtp_info = get_smtp_status()
    delivery_note = (
        f"Xem tại Mailpit ({mailpit_url})."
        if smtp_info["is_mailpit"]
        else f"Đã gửi qua SMTP thật ({smtp_info['host']}:{smtp_info['port']})."
    )
    pdf_note = " (kèm file PDF hóa đơn ERPNext)" if pdf_attached else ""
    return {
        "sent": True,
        "outcome": "Sent",
        "recipient": recipient,
        "send_key": send_key,
        "approved_by": approved_by,
        "approved_at": approved_at,
        "checked_at": checked_at,
        "balance_at_check": live_balance,
        "sent_at": sent_at,
        "pdf_attached": pdf_attached,
        "mailpit_url": mailpit_url,
        "message": f"Đã xác minh số dư trực tiếp ({live_balance:,.0f} VND) và gửi email thành công tới {recipient}{pdf_note}! {delivery_note}",
    }
