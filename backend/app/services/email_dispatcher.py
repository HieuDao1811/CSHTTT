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
import smtplib
from datetime import date, datetime, timezone
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import Any, Dict

from ..config import settings
from ..erp_client import erp
from .financials import get_customer_emails


def _now_erp() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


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
    portal_url = f"http://localhost:5173/?portal={invoice_name}"
    return f"""
    <!DOCTYPE html>
    <html>
      <body style="font-family:'Segoe UI',Arial,sans-serif;background:#f8fafc;padding:24px;margin:0;">
        <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
          <div style="background:{accent};padding:20px 28px;color:#ffffff;">
            <div style="font-size:12px;letter-spacing:0.8px;text-transform:uppercase;opacity:0.9;">VietTech Solutions Co., Ltd · ERPNext Automated AR</div>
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
    force_new_send_key: bool = False,
) -> Dict[str, Any]:
    checked_at = _now_erp()
    approved_at = checked_at
    today = date.today()

    # 1. LIVE PRE-SEND BALANCE CHECK against ERPNext Sales Invoice!
    live_invoice = erp.get_doc("Sales Invoice", invoice_name)
    live_balance = float(live_invoice.get("outstanding_amount") or 0)
    customer = live_invoice.get("customer")

    fup_doc = erp.get_doc("Debt Follow Up", follow_up_name)
    events = fup_doc.get("reminder_events") or []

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
        erp.update_doc(
            "Debt Follow Up",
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

    # 2. GUARDRAIL RE-CHECK (Payment Claimed / Dispute / Active Promise / Data Quality Gate)
    dispute_txt = (fup_doc.get("dispute_reason") or "").strip()
    if fup_doc.get("status") == "Paused" or dispute_txt.startswith("[KH BÁO ĐÃ CK]"):
        events.append(
            {
                "tone_level": tone_level,
                "subject": subject,
                "approved_by": approved_by,
                "approved_at": approved_at,
                "checked_at": checked_at,
                "balance_at_check": live_balance,
                "outcome": "Skipped - Disputed",
                "ai_rationale": f"Chặn gửi vì khách báo đã chuyển tiền đang chờ kế toán xác minh: {dispute_txt}",
            }
        )
        erp.update_doc("Debt Follow Up", follow_up_name, {"reminder_events": events})
        return {
            "sent": False,
            "outcome": "Skipped - Payment Claimed",
            "balance_at_check": live_balance,
            "checked_at": checked_at,
            "message": f"Chặn gửi an toàn! Khách hàng báo đã chuyển tiền cho {invoice_name} — cần đối soát sao kê trước khi nhắc tiếp.",
        }

    if fup_doc.get("status") == "Disputed" or dispute_txt:
        events.append(
            {
                "tone_level": tone_level,
                "subject": subject,
                "approved_by": approved_by,
                "approved_at": approved_at,
                "checked_at": checked_at,
                "balance_at_check": live_balance,
                "outcome": "Skipped - Disputed",
                "ai_rationale": f"Chặn gửi vì hóa đơn đang ở trạng thái tranh chấp: {fup_doc.get('dispute_reason')}",
            }
        )
        erp.update_doc("Debt Follow Up", follow_up_name, {"reminder_events": events})
        return {
            "sent": False,
            "outcome": "Skipped - Disputed",
            "balance_at_check": live_balance,
            "checked_at": checked_at,
            "message": f"Chặn gửi vì hóa đơn {invoice_name} đang có tranh chấp chưa xử lý.",
        }

    pdate_raw = fup_doc.get("promise_date")
    if pdate_raw:
        try:
            pdate = date.fromisoformat(str(pdate_raw)[:10])
            if pdate >= today:
                events.append(
                    {
                        "tone_level": tone_level,
                        "subject": subject,
                        "approved_by": approved_by,
                        "approved_at": approved_at,
                        "checked_at": checked_at,
                        "balance_at_check": live_balance,
                        "outcome": "Skipped - Promised",
                        "ai_rationale": f"Chặn gửi vì khách hàng có cam kết thanh toán đến {pdate.isoformat()}",
                    }
                )
                erp.update_doc("Debt Follow Up", follow_up_name, {"reminder_events": events})
                return {
                    "sent": False,
                    "outcome": "Skipped - Promised",
                    "balance_at_check": live_balance,
                    "checked_at": checked_at,
                    "message": f"Chặn gửi vì khách hàng còn hạn cam kết thanh toán ({pdate.isoformat()}).",
                }
        except ValueError:
            pass

    # 3. IDEMPOTENCY KEY CHECK (`send_key`)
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

    # 4. DATA QUALITY GATE + RESOLVE CUSTOMER EMAIL & DISPATCH VIA SMTP (MAILPIT)
    emails_map = get_customer_emails()
    recipient = emails_map.get(customer, "")
    if not recipient or "@" not in recipient:
        return {
            "sent": False,
            "outcome": "Blocked - Data Quality Gate",
            "balance_at_check": live_balance,
            "checked_at": checked_at,
            "message": f"Cổng chất lượng dữ liệu chặn gửi: khách hàng {customer} chưa có email đầu mối hợp lệ trên ERPNext Contact (không tự suy đoán).",
        }

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = f"{settings.smtp_from_name} <{settings.smtp_from_email}>"
    msg["To"] = recipient
    msg["X-ERPNext-Invoice"] = invoice_name
    msg["X-Debt-Send-Key"] = send_key
    msg["X-Tone-Level"] = tone_level

    msg.attach(MIMEText(body, "plain", "utf-8"))
    msg.attach(MIMEText(_build_html_email(subject, body, invoice_name, tone_level, live_balance), "html", "utf-8"))

    sent_at = _now_erp()
    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
            if settings.smtp_user and settings.smtp_password:
                server.login(settings.smtp_user, settings.smtp_password)
            server.sendmail(settings.smtp_from_email, [recipient], msg.as_string())
    except Exception as exc:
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
        erp.update_doc("Debt Follow Up", follow_up_name, {"reminder_events": events})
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
    erp.update_doc(
        "Debt Follow Up",
        follow_up_name,
        {
            "status": new_status,
            "outstanding_amount": live_balance,
            "reminder_events": events,
        },
    )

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
        "mailpit_url": "http://localhost:8025",
        "message": f"Đã xác minh số dư trực tiếp ({live_balance:,.0f} VND) và gửi email thành công tới {recipient}! Xem tại Mailpit (http://localhost:8025).",
    }
