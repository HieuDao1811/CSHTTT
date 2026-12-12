"""
Real IMAP Inbound Email Reply Sync Service
Connects to a real IMAP mailbox (e.g. Gmail IMAP SSL `imap.gmail.com:993` or corporate mail server):
1. Fetches unread customer reply emails (`UNSEEN`) via Python stdlib `imaplib` + `email`.
2. Extracts the ERPNext `Sales Invoice` code (e.g. `ACC-SINV-2026-00004`) from subject/body.
3. Classifies customer intent (Dispute / Payment Claim / Promise-to-Pay / General Reply) & extracts dates/refs.
4. Logs the inbound message directly into Frappe Core DocType `Communication` linked to `Debt Follow Up`.
5. Updates `Debt Follow Up` + appends `Reminder Event` (`outcome='Replied'`, idempotent by `IMAP:<message_id>`)
   and activates AI Guardrails automatically so the customer is never spammed after replying!
"""

from __future__ import annotations

import email
from email.header import decode_header
import imaplib
import logging
import re
import threading
import unicodedata
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional

from ..config import settings
from ..erp_client import ERPNextError, erp

logger = logging.getLogger(__name__)

_INVOICE_CODE_RE = re.compile(r"\b(ACC-SINV-\d{4}-\d{4,6}|SINV-\d{4}-\d{4,6})\b", re.IGNORECASE)
_ISO_DATE_RE = re.compile(r"\b(20\d{2}-\d{2}-\d{2})\b")
_VN_DATE_RE = re.compile(r"\b(\d{1,2})/(\d{1,2})/(20\d{2})\b")
_TX_REF_RE = re.compile(r"\b(VCB[A-Z0-9]{5,20}|FT\d{8,18}|MB[A-Z0-9]{5,20}|GD[A-Z0-9]{4,16})\b", re.IGNORECASE)

_IMAP_STATE_LOCK = threading.Lock()
_IMAP_SYNC_LOCK = threading.Lock()
_IMAP_LAST_SYNC: Optional[Dict[str, Any]] = None


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFD", text or "")
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    text = text.replace("đ", "d").replace("Đ", "D")
    return re.sub(r"\s+", " ", text.lower()).strip()


def _decode_mime_header(raw: Optional[str]) -> str:
    if not raw:
        return ""
    parts = []
    for chunk, charset in decode_header(raw):
        if isinstance(chunk, bytes):
            enc = charset or "utf-8"
            try:
                parts.append(chunk.decode(enc, errors="replace"))
            except LookupError:
                parts.append(chunk.decode("utf-8", errors="replace"))
        else:
            parts.append(str(chunk))
    return "".join(parts).strip()


def _extract_email_body(msg: email.message.Message) -> str:
    if msg.is_multipart():
        plain_parts: List[str] = []
        html_parts: List[str] = []
        for part in msg.walk():
            ctype = (part.get_content_type() or "").lower()
            disp = str(part.get("Content-Disposition") or "").lower()
            if "attachment" in disp:
                continue
            payload = part.get_payload(decode=True)
            if not payload:
                continue
            charset = part.get_content_charset() or "utf-8"
            try:
                decoded = payload.decode(charset, errors="replace")
            except LookupError:
                decoded = payload.decode("utf-8", errors="replace")
            if ctype == "text/plain":
                plain_parts.append(decoded)
            elif ctype == "text/html":
                html_parts.append(re.sub(r"<[^>]+>", " ", decoded))
        return "\n".join(plain_parts or html_parts).strip()

    payload = msg.get_payload(decode=True)
    if not payload:
        return ""
    charset = msg.get_content_charset() or "utf-8"
    try:
        return payload.decode(charset, errors="replace").strip()
    except LookupError:
        return payload.decode("utf-8", errors="replace").strip()


def extract_invoice_name(subject: str, body: str) -> Optional[str]:
    m = _INVOICE_CODE_RE.search(f"{subject or ''}\n{body or ''}")
    return m.group(1).upper() if m else None


def extract_promise_date(text: str) -> Optional[str]:
    m_iso = _ISO_DATE_RE.search(text or "")
    if m_iso:
        try:
            return date.fromisoformat(m_iso.group(1)).isoformat()
        except ValueError:
            pass
    m_vn = _VN_DATE_RE.search(text or "")
    if m_vn:
        try:
            d, mo, y = int(m_vn.group(1)), int(m_vn.group(2)), int(m_vn.group(3))
            return date(y, mo, d).isoformat()
        except ValueError:
            pass
    return None


def classify_customer_reply(subject: str, body: str) -> Dict[str, Any]:
    """
    Classify a customer's email reply into structured debt collection actions:
    - `dispute`: Mentions dispute, wrong amount, acceptance/quality issue -> status `Disputed`
    - `claim_payment`: Claims transfer already made -> status `Paused` (awaits bank recon)
    - `promise`: Promises payment by a future date -> status `Promised` + `promise_date`
    - `general_reply`: Recorded in Communication & Reminder Event without overriding status
    """
    combined_raw = f"{subject or ''}\n{body or ''}"
    norm = _norm(combined_raw)
    invoice_name = extract_invoice_name(subject, body)
    promise_dt = extract_promise_date(combined_raw)
    tx_match = _TX_REF_RE.search(combined_raw)
    transfer_ref = tx_match.group(1).upper() if tx_match else None

    dispute_kws = (
        "tranh chap",
        "khieu nai",
        "sai so tien",
        "sai hoa don",
        "chua nghiem thu",
        "chua ban giao",
        "dispute",
        "incorrect invoice",
        "khong dong y",
    )
    payment_kws = (
        "da chuyen khoan",
        "vua chuyen khoan",
        "da thanh toan",
        "da ck",
        "vua ck",
        "uy nhiem chi",
        "bien lai",
        "already paid",
        "transferred",
    )
    promise_kws = (
        "hen thanh toan",
        "hen tra",
        "cam ket",
        "se thanh toan",
        "se chuyen",
        "promise to pay",
        "will pay",
    )

    if any(k in norm for k in dispute_kws):
        intent = "dispute"
    elif any(k in norm for k in payment_kws):
        intent = "claim_payment"
    elif any(k in norm for k in promise_kws) or promise_dt:
        intent = "promise"
    else:
        intent = "general_reply"

    return {
        "invoice_name": invoice_name,
        "intent": intent,
        "promise_date": promise_dt,
        "transfer_ref": transfer_ref,
    }


def process_inbound_email_message(
    message_id: str,
    sender: str,
    subject: str,
    body: str,
) -> Dict[str, Any]:
    """
    Match an inbound email to ERPNext `Debt Follow Up`, create Frappe `Communication`,
    append idempotent `Reminder Event` (`outcome='Replied'`), and trigger Guardrails.
    """
    parsed = classify_customer_reply(subject, body)
    invoice_name = parsed["invoice_name"]
    if not invoice_name:
        return {
            "processed": False,
            "skipped_reason": "no_invoice_code",
            "message_id": message_id,
            "subject": subject,
        }

    # Find or create Debt Follow Up for this Sales Invoice
    existing = erp.get_list("Debt Follow Up", filters={"invoice": invoice_name}, fields=["name"])
    if existing:
        fup_name = existing[0]["name"]
    else:
        inv_doc = erp.get_doc("Sales Invoice", invoice_name)
        created = erp.create_doc(
            "Debt Follow Up",
            {
                "customer": inv_doc["customer"],
                "invoice": invoice_name,
                "status": "Open",
                "outstanding_amount": float(inv_doc.get("outstanding_amount") or 0),
            },
        )
        fup_name = created["name"]

    fup_doc = erp.get_doc("Debt Follow Up", fup_name)
    events = list(fup_doc.get("reminder_events") or [])
    idem_key = f"IMAP:{(message_id or subject)[:90]}"

    if any(ev.get("send_key") == idem_key for ev in events):
        return {
            "processed": False,
            "skipped_reason": "duplicate_message_id",
            "invoice_name": invoice_name,
            "follow_up_name": fup_name,
            "message_id": message_id,
        }

    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    snippet = (body or "").strip()[:1200]
    intent = parsed["intent"]
    update_payload: Dict[str, Any] = {}

    if intent == "dispute":
        update_payload["status"] = "Disputed"
        update_payload["dispute_reason"] = f"[Email IMAP từ {sender}] {snippet[:400]}"
    elif intent == "claim_payment":
        ref_txt = parsed["transfer_ref"] or "Chờ đối chiếu"
        update_payload["status"] = "Paused"
        update_payload["dispute_reason"] = f"[KH BÁO ĐÃ CK qua Email IMAP] Mã GD: {ref_txt} | {snippet[:350]}"
    elif intent == "promise":
        update_payload["status"] = "Promised"
        if parsed["promise_date"]:
            update_payload["promise_date"] = parsed["promise_date"]

    # Attach inbound email directly to Frappe Core DocType `Communication` on ERPNext timeline
    communication_name = None
    try:
        comm = erp.create_doc(
            "Communication",
            {
                "communication_type": "Communication",
                "communication_medium": "Email",
                "sent_or_received": "Received",
                "subject": subject or f"Phản hồi công nợ {invoice_name}",
                "content": snippet or "(Không có nội dung)",
                "sender": sender,
                "reference_doctype": "Debt Follow Up",
                "reference_name": fup_name,
                "status": "Linked",
            },
        )
        communication_name = comm.get("name")
    except Exception as exc:
        logger.debug("Frappe Communication creation note for %s: %s", fup_name, exc)

    last_tone = (events[-1].get("tone_level") if events else None) or fup_doc.get("recommended_tone") or "SOFT"
    events.append(
        {
            "tone_level": last_tone,
            "subject": f"[IMAP Reply] {subject or invoice_name}"[:140],
            "draft_body": snippet,
            "ai_rationale": (
                f"[Phản hồi Email IMAP từ {sender}] Phân loại: {intent}"
                + (f" · Ngày hẹn: {parsed['promise_date']}" if parsed.get("promise_date") else "")
                + (f" · Communication: {communication_name}" if communication_name else "")
            ),
            "ai_provider": "IMAP Inbound Reply Sync",
            "checked_at": now_str,
            "sent_at": now_str,
            "send_key": idem_key,
            "balance_at_check": float(fup_doc.get("outstanding_amount") or 0),
            "outcome": "Replied",
        }
    )
    update_payload["reminder_events"] = events
    erp.update_doc("Debt Follow Up", fup_name, update_payload)

    return {
        "processed": True,
        "invoice_name": invoice_name,
        "follow_up_name": fup_name,
        "intent": intent,
        "promise_date": parsed.get("promise_date"),
        "transfer_ref": parsed.get("transfer_ref"),
        "sender": sender,
        "communication": communication_name,
        "message_id": message_id,
    }


def is_imap_configured() -> bool:
    return bool(
        (settings.imap_host or "").strip()
        and (settings.imap_user or "").strip()
        and (settings.imap_password or "").strip()
    )


def get_imap_status() -> Dict[str, Any]:
    with _IMAP_STATE_LOCK:
        last_copy = dict(_IMAP_LAST_SYNC) if _IMAP_LAST_SYNC else None
    return {
        "configured": is_imap_configured(),
        "host": (settings.imap_host or "").strip(),
        "port": int(settings.imap_port or 993),
        "user": (settings.imap_user or "").strip(),
        "use_ssl": bool(settings.imap_use_ssl),
        "folder": (settings.imap_folder or "INBOX").strip(),
        "poll_interval_minutes": int(settings.imap_poll_interval_minutes or 0),
        "last_sync": last_copy,
    }


def sync_imap_replies(limit: int = 20, trigger: str = "manual") -> Dict[str, Any]:
    """
    Connect to the configured real IMAP server, fetch unread emails (`UNSEEN`),
    and sync customer replies to ERPNext `Communication` + `Debt Follow Up`.
    Protected by `_IMAP_SYNC_LOCK` so background poll and manual sync never overlap.
    """
    if not is_imap_configured():
        raise ValueError(
            "Chưa cấu hình hộp thư IMAP thật (IMAP_HOST, IMAP_USER, IMAP_PASSWORD trong .env hoặc tab Hệ thống). "
            "Ví dụ Gmail: host=imap.gmail.com, port=993, user=email@gmail.com, password=<App Password 16 ký tự>."
        )

    if not _IMAP_SYNC_LOCK.acquire(blocking=False):
        return {
            "ran_at": datetime.now(timezone.utc).isoformat(),
            "trigger": trigger,
            "skipped_busy": True,
            "host": settings.imap_host.strip(),
            "folder": (settings.imap_folder or "INBOX").strip(),
            "scanned_count": 0,
            "processed_count": 0,
            "skipped_count": 0,
            "error_count": 0,
            "processed": [],
            "skipped": [],
            "errors": [],
        }

    host = settings.imap_host.strip()
    port = int(settings.imap_port or 993)
    user = settings.imap_user.strip()
    password = settings.imap_password.strip()
    folder = (settings.imap_folder or "INBOX").strip() or "INBOX"

    processed: List[Dict[str, Any]] = []
    skipped: List[Dict[str, Any]] = []
    errors: List[str] = []

    try:
        conn = imaplib.IMAP4_SSL(host, port, timeout=15) if settings.imap_use_ssl else imaplib.IMAP4(host, port, timeout=15)
        try:
            conn.login(user, password)
            status, _ = conn.select(folder)
            if status != "OK":
                raise RuntimeError(f"Không mở được thư mục IMAP '{folder}'.")

            typ, data = conn.search(None, "UNSEEN")
            if typ != "OK":
                raise RuntimeError("Không truy vấn được danh sách email UNSEEN từ IMAP.")

            msg_nums = (data[0] or b"").split()
            recent_nums = msg_nums[-max(1, min(limit, 50)):]

            for num in recent_nums:
                try:
                    f_typ, msg_data = conn.fetch(num, "(RFC822)")
                    if f_typ != "OK" or not msg_data or not isinstance(msg_data[0], tuple):
                        continue
                    raw_bytes = msg_data[0][1]
                    msg = email.message_from_bytes(raw_bytes)
                    msg_id = str(msg.get("Message-ID") or f"uid-{num.decode(errors='ignore')}").strip()
                    sender = _decode_mime_header(msg.get("From"))
                    subject = _decode_mime_header(msg.get("Subject"))
                    body = _extract_email_body(msg)

                    res = process_inbound_email_message(
                        message_id=msg_id,
                        sender=sender,
                        subject=subject,
                        body=body,
                    )
                    if res.get("processed"):
                        processed.append(res)
                    else:
                        skipped.append(res)
                except (ERPNextError, Exception) as exc:
                    errors.append(f"Email #{num.decode(errors='ignore')}: {exc}")
        finally:
            try:
                conn.logout()
            except Exception:
                pass
    finally:
        _IMAP_SYNC_LOCK.release()

    summary = {
        "ran_at": datetime.now(timezone.utc).isoformat(),
        "trigger": trigger,
        "host": host,
        "folder": folder,
        "scanned_count": len(processed) + len(skipped) + len(errors),
        "processed_count": len(processed),
        "skipped_count": len(skipped),
        "error_count": len(errors),
        "processed": processed,
        "skipped": skipped,
        "errors": errors,
    }
    with _IMAP_STATE_LOCK:
        global _IMAP_LAST_SYNC
        _IMAP_LAST_SYNC = {
            "ran_at": summary["ran_at"],
            "trigger": trigger,
            "processed_count": summary["processed_count"],
            "scanned_count": summary["scanned_count"],
            "error_count": summary["error_count"],
        }
    return summary


def test_imap_connection() -> Dict[str, Any]:
    """Read-only IMAP login & folder check (does not modify or mark any messages read)."""
    if not is_imap_configured():
        raise ValueError(
            "Chưa cấu hình hộp thư IMAP thật. Vui lòng nhập đủ IMAP Host (VD: imap.gmail.com), Email và App Password rồi Lưu trước khi kiểm tra."
        )
    host = settings.imap_host.strip()
    port = int(settings.imap_port or 993)
    user = settings.imap_user.strip()
    password = settings.imap_password.strip()
    folder = (settings.imap_folder or "INBOX").strip() or "INBOX"

    conn = imaplib.IMAP4_SSL(host, port, timeout=12) if settings.imap_use_ssl else imaplib.IMAP4(host, port, timeout=12)
    try:
        conn.login(user, password)
        status, count_data = conn.select(folder, readonly=True)
        if status != "OK":
            raise RuntimeError(f"Đăng nhập IMAP thành công nhưng không mở được thư mục '{folder}'.")
        total_messages = int((count_data[0] or b"0").decode(errors="ignore") or 0)
        typ, unseen_data = conn.search(None, "UNSEEN")
        unseen_count = len((unseen_data[0] or b"").split()) if typ == "OK" else 0
        return {
            "ok": True,
            "host": host,
            "port": port,
            "user": user,
            "folder": folder,
            "total_messages": total_messages,
            "unseen_count": unseen_count,
            "message": f"Kết nối IMAP thành công tới {host}:{port} ({user} · {folder}): tổng {total_messages} thư, {unseen_count} thư chưa đọc.",
        }
    finally:
        try:
            conn.logout()
        except Exception:
            pass
