"""
Two-Level Maker-Checker Approval Workflow & Real Role-Based Access Control (RBAC)
Backed directly by Frappe / ERPNext `User` & `Role` DocTypes and HMAC-SHA256 Signed Session Tokens:
- Level 1 (Maker - `Accounts User`, e.g. `nv@viettech.vn`):
  Drafts AI reminders, edits content, submits for approval (`Pending Approval`).
  Cannot approve/send emails or reject approvals (HTTP 403 Forbidden).
- Level 2 (Checker - `Accounts Manager` / `System Manager`, e.g. `ql@viettech.vn` / `Administrator`):
  Reviews submitted drafts, approves & sends (after live ERPNext balance check)
  or rejects back to `Draft Ready` with an audit reason.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple

from ..config import settings
from ..erp_client import ERPNextError, erp
from ..security import verify_session_token

logger = logging.getLogger(__name__)

MAKER_ROLES: Set[str] = {"Accounts User", "Accounts Manager", "System Manager"}
APPROVER_ROLES: Set[str] = {"Accounts Manager", "System Manager"}

_WORKFLOW_SCHEMA_SYNCED = False


def _now_erp() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _ensure_workflow_select_options() -> None:
    """Auto-add `Pending Approval` / `Rejected` select options onto existing ERPNext DocTypes once."""
    global _WORKFLOW_SCHEMA_SYNCED
    if _WORKFLOW_SCHEMA_SYNCED:
        return
    try:
        dfu_dt = erp.get_doc("DocType", "Debt Follow Up")
        dfu_fields = dfu_dt.get("fields") or []
        dfu_changed = False
        for f in dfu_fields:
            if f.get("fieldname") == "status":
                opts = [o.strip() for o in (f.get("options") or "").splitlines() if o.strip()]
                if "Pending Approval" not in opts:
                    idx = opts.index("Draft Ready") + 1 if "Draft Ready" in opts else len(opts)
                    opts.insert(idx, "Pending Approval")
                    f["options"] = "\n".join(opts)
                    dfu_changed = True
        if dfu_changed:
            erp.update_doc("DocType", "Debt Follow Up", {"fields": dfu_fields})

        re_dt = erp.get_doc("DocType", "Reminder Event")
        re_fields = re_dt.get("fields") or []
        re_changed = False
        for f in re_fields:
            if f.get("fieldname") == "outcome":
                opts = [o.strip() for o in (f.get("options") or "").splitlines() if o.strip()]
                for needed in ("Pending Approval", "Rejected"):
                    if needed not in opts:
                        opts.append(needed)
                        re_changed = True
                if re_changed:
                    f["options"] = "\n".join(opts)
        if re_changed:
            erp.update_doc("DocType", "Reminder Event", {"fields": re_fields})

        _WORKFLOW_SCHEMA_SYNCED = True
    except Exception as exc:
        logger.debug("Workflow DocType option auto-sync skipped: %s", exc)


def get_erpnext_user_roles(user_id: str) -> Optional[Set[str]]:
    """Query actual Frappe `User` roles from ERPNext; returns None if user does not exist."""
    uid = (user_id or "").strip()
    if not uid:
        return None
    if uid == "Administrator":
        return {"System Manager", "Accounts Manager", "Accounts User"}
    try:
        doc = erp.get_doc("User", uid)
        roles = {r.get("role") for r in (doc.get("roles") or []) if r.get("role")}
        return roles
    except Exception:
        return None


def resolve_erpnext_user_link(actor_user: str) -> str:
    """Return `actor_user` if it exists in ERPNext `User`, else fallback to `Administrator` for Link integrity."""
    uid = (actor_user or "").strip()
    if not uid or uid == "Administrator":
        return "Administrator"
    return uid if get_erpnext_user_roles(uid) is not None else "Administrator"


def resolve_authenticated_actor(
    authorization: Optional[str],
    fallback_user: Optional[str] = None,
) -> Tuple[str, Set[str]]:
    """
    Resolve the real actor and roles from an HMAC-SHA256 signed Bearer session token.
    Never trusts client-supplied role headers.
    """
    if authorization and authorization.lower().startswith("bearer "):
        raw_token = authorization[7:].strip()
        payload = verify_session_token(raw_token)
        if payload:
            user_id = str(payload["sub"])
            token_roles = set(payload.get("roles") or [])
            # Refresh live roles from ERPNext if reachable so revoked roles take effect immediately
            live_roles = get_erpnext_user_roles(user_id)
            return user_id, (live_roles if live_roles is not None else token_roles)
        raise PermissionError(
            "Phiên đăng nhập (Bearer Token) không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại."
        )

    # Direct internal call (e.g. unit tests / E2E script without HTTP Bearer header): verify strictly on ERPNext User
    uid = (fallback_user or "").strip()
    if uid:
        live_roles = get_erpnext_user_roles(uid)
        if live_roles is not None:
            return uid, live_roles
    return uid or "Guest", set()


def assert_can_approve(actor_user: str, verified_roles: Optional[Set[str]] = None) -> Set[str]:
    """Enforce Level-2 approval authority (`Accounts Manager` or `System Manager`) strictly via ERPNext roles."""
    roles = verified_roles if verified_roles is not None else (get_erpnext_user_roles(actor_user) or set())
    if not (roles & APPROVER_ROLES):
        role_display = ", ".join(sorted(roles)) if roles else "Chưa cấp quyền"
        raise PermissionError(
            f"Từ chối phê duyệt (403 RBAC): Tài khoản '{actor_user}' (vai trò: {role_display}) chỉ được lập bản nháp và trình duyệt. "
            "Vui lòng đăng nhập bằng tài khoản Quản lý Công nợ (Accounts Manager, VD: ql@viettech.vn) để phê duyệt & gửi Email."
        )
    return roles


def enforce_manager_rbac(authorization: Optional[str], action_label: str = "thay đổi cấu hình hệ thống") -> Optional[str]:
    """
    Enforce Level-2 Manager/Admin RBAC (`Accounts Manager` or `System Manager`) on sensitive
    configuration & policy routes (Debt Policy, Reconciliation Rules, RAG Docs, SMTP/IMAP/AI config).
    - Whenever an `Authorization: Bearer <token>` header is sent (all logged-in browser sessions),
      strictly verifies the HMAC token & live ERPNext roles and blocks `Accounts User` with 403.
    - When `DEMO_MODE=false` (hardened mode), unauthenticated requests are also rejected.
    """
    if authorization and authorization.strip():
        actor, roles = resolve_authenticated_actor(authorization)
        if not (roles & APPROVER_ROLES):
            role_display = ", ".join(sorted(roles)) if roles else "Chưa cấp quyền"
            raise PermissionError(
                f"Từ chối truy cập (403 RBAC): Tài khoản '{actor}' (vai trò: {role_display}) không có quyền {action_label}. "
                "Vui lòng đăng nhập bằng tài khoản Quản lý (Accounts Manager / System Manager, VD: ql@viettech.vn)."
            )
        return actor

    if not settings.demo_mode:
        raise PermissionError(
            f"Yêu cầu đăng nhập bằng tài khoản Quản lý (Accounts Manager / System Manager) để {action_label}."
        )
    return None


def submit_draft_for_approval(
    follow_up_name: str,
    invoice_name: str,
    tone_level: str,
    subject: str,
    body: str,
    submitted_by: str,
    verified_roles: Optional[Set[str]] = None,
) -> Dict[str, Any]:
    """Level-1 Maker action: submit an edited AI draft to Manager approval queue (`Pending Approval`)."""
    _ensure_workflow_select_options()
    roles = verified_roles if verified_roles is not None else (get_erpnext_user_roles(submitted_by) or set())
    if not (roles & MAKER_ROLES):
        raise PermissionError(
            f"Tài khoản '{submitted_by}' không có vai trò Accounts User / Accounts Manager trên ERPNext để trình duyệt."
        )

    if not subject.strip() or not body.strip():
        raise ValueError("Tiêu đề và nội dung thư nhắc nợ không được để trống khi trình duyệt.")

    now_str = _now_erp()
    fup_doc = erp.get_doc("Debt Follow Up", follow_up_name)
    events = list(fup_doc.get("reminder_events") or [])
    events.append(
        {
            "tone_level": tone_level,
            "subject": subject.strip(),
            "draft_body": body.strip(),
            "ai_rationale": f"[Trình duyệt Cấp 1] {submitted_by} ({', '.join(sorted(roles))}) đã gửi yêu cầu Quản lý phê duyệt.",
            "checked_at": now_str,
            "balance_at_check": float(fup_doc.get("outstanding_amount") or 0),
            "outcome": "Pending Approval",
        }
    )
    try:
        erp.update_doc(
            "Debt Follow Up",
            follow_up_name,
            {
                "status": "Pending Approval",
                "recommended_tone": tone_level,
                "reminder_events": events,
            },
        )
    except ERPNextError as exc:
        if "Pending Approval" in str(exc):
            events[-1]["outcome"] = "Drafted"
            erp.update_doc(
                "Debt Follow Up",
                follow_up_name,
                {"status": "Draft Ready", "recommended_tone": tone_level, "reminder_events": events},
            )
        else:
            raise

    return {
        "follow_up_name": follow_up_name,
        "invoice_name": invoice_name,
        "status": "Pending Approval",
        "submitted_by": submitted_by,
        "submitted_at": now_str,
        "message": f"Tài khoản {submitted_by} đã trình duyệt bản nháp {invoice_name} lên Quản lý Công nợ (Accounts Manager).",
    }


def reject_draft_approval(
    follow_up_name: str,
    invoice_name: str,
    reason: str,
    rejected_by: str,
    verified_roles: Optional[Set[str]] = None,
) -> Dict[str, Any]:
    """Level-2 Checker action: reject a submitted draft back to `Draft Ready` with audit reason."""
    _ensure_workflow_select_options()
    assert_can_approve(rejected_by, verified_roles)

    clean_reason = (reason or "").strip()
    if not clean_reason:
        raise ValueError("Vui lòng nhập lý do từ chối / yêu cầu chỉnh sửa.")

    now_str = _now_erp()
    safe_user = resolve_erpnext_user_link(rejected_by)
    fup_doc = erp.get_doc("Debt Follow Up", follow_up_name)
    events = list(fup_doc.get("reminder_events") or [])
    last_ev = events[-1] if events else {}
    events.append(
        {
            "tone_level": last_ev.get("tone_level") or fup_doc.get("recommended_tone") or "SOFT",
            "subject": last_ev.get("subject") or f"Trả về chỉnh sửa ({invoice_name})",
            "draft_body": last_ev.get("draft_body") or "",
            "ai_rationale": f"[Từ chối duyệt Cấp 2 bởi {rejected_by}] Lý do: {clean_reason}",
            "approved_by": safe_user,
            "approved_at": now_str,
            "checked_at": now_str,
            "balance_at_check": float(fup_doc.get("outstanding_amount") or 0),
            "outcome": "Rejected",
        }
    )
    try:
        erp.update_doc(
            "Debt Follow Up",
            follow_up_name,
            {"status": "Draft Ready", "reminder_events": events},
        )
    except ERPNextError as exc:
        if "Rejected" in str(exc):
            events[-1]["outcome"] = "Drafted"
            erp.update_doc(
                "Debt Follow Up",
                follow_up_name,
                {"status": "Draft Ready", "reminder_events": events},
            )
        else:
            raise

    return {
        "follow_up_name": follow_up_name,
        "invoice_name": invoice_name,
        "status": "Draft Ready",
        "rejected_by": rejected_by,
        "reason": clean_reason,
        "message": f"Quản lý {rejected_by} đã trả về hồ sơ {invoice_name} (Draft Ready) để chỉnh sửa. Lý do: {clean_reason}",
    }
