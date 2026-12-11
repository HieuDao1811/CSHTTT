from typing import Optional
from fastapi import APIRouter, Header, HTTPException

from ..erp_client import ERPNextError
from ..schemas import (
    ApproveAndSendRequest,
    DraftReminderRequest,
    RejectApprovalRequest,
    SubmitApprovalRequest,
    UpdateGuardrailRequest,
)
from ..services.ai_agent import (
    TONE_META,
    draft_reminder_for_invoice,
    sync_overdue_follow_ups,
    update_follow_up_guardrail,
)
from ..services.approval_workflow import (
    reject_draft_approval,
    resolve_authenticated_actor,
    submit_draft_for_approval,
)
from ..services.credit_scoring import compute_all_customer_credit_profiles
from ..services.email_dispatcher import approve_and_send_reminder
from ..services.policy_config import get_debt_policy

router = APIRouter(prefix="/api/debt-agent", tags=["AI Debt Collection Agent"])


@router.get("/follow-ups")
def api_list_follow_ups(sync: bool = True):
    try:
        items = sync_overdue_follow_ups(read_only=not sync)
        return {
            "tones": TONE_META,
            "summary": {
                "total": len(items),
                "active_overdue": sum(1 for i in items if i["status"] != "Resolved" and i["overdue_days"] > 0),
                "guarded_paused": sum(1 for i in items if i.get("guardrail")),
                "resolved": sum(1 for i in items if i["status"] == "Resolved"),
            },
            "items": items,
        }
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/credit-profiles")
def api_credit_profiles():
    try:
        profiles = compute_all_customer_credit_profiles()
        return {
            "profiles": sorted(profiles.values(), key=lambda x: x["credit_score"]),
        }
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/scan-and-draft-all")
def api_scan_and_draft_all():
    """Run an automated AI scan across all unguarded overdue invoices and generate drafts in ERPNext."""
    try:
        policy = get_debt_policy()
        items = sync_overdue_follow_ups()
        drafted = []
        paused = []
        for item in items:
            if item["status"] == "Resolved" or item["outstanding_amount"] <= 0:
                continue
            if item.get("guardrail"):
                paused.append({
                    "invoice_name": item["invoice_name"],
                    "customer": item["customer"],
                    "reason": item["guardrail"]["message"],
                })
                continue
            # Draft only if no existing Drafted/Sent event yet for this invoice
            if not item.get("reminder_events"):
                res = draft_reminder_for_invoice(
                    item["invoice_name"],
                    preloaded_items=items,
                    policy=policy,
                )
                drafted.append({
                    "invoice_name": item["invoice_name"],
                    "customer": item["customer"],
                    "tone_level": res.get("tone_level"),
                    "provider": res.get("provider"),
                })
        return {
            "scanned_count": len(items),
            "newly_drafted_count": len(drafted),
            "paused_by_guardrails_count": len(paused),
            "drafted": drafted,
            "paused": paused,
        }
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/draft")
def api_draft_reminder(req: DraftReminderRequest):
    try:
        return draft_reminder_for_invoice(
            invoice_name=req.invoice_name,
            tone_override=req.tone_override,
            custom_note=req.custom_note,
            bypass_guardrail=req.bypass_guardrail,
        )
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/guardrail")
def api_update_guardrail(req: UpdateGuardrailRequest):
    try:
        return update_follow_up_guardrail(
            invoice_name=req.invoice_name,
            status=req.status,
            promise_date=req.promise_date,
            dispute_reason=req.dispute_reason,
            assigned_to=req.assigned_to,
        )
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/submit-approval")
def api_submit_approval(
    req: SubmitApprovalRequest,
    authorization: Optional[str] = Header(default=None),
):
    try:
        actor_user, verified_roles = resolve_authenticated_actor(authorization, fallback_user=req.submitted_by)
        return submit_draft_for_approval(
            follow_up_name=req.follow_up_name,
            invoice_name=req.invoice_name,
            tone_level=req.tone_level,
            subject=req.subject,
            body=req.body,
            submitted_by=actor_user,
            verified_roles=verified_roles,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/reject-approval")
def api_reject_approval(
    req: RejectApprovalRequest,
    authorization: Optional[str] = Header(default=None),
):
    try:
        actor_user, verified_roles = resolve_authenticated_actor(authorization, fallback_user=req.rejected_by)
        return reject_draft_approval(
            follow_up_name=req.follow_up_name,
            invoice_name=req.invoice_name,
            reason=req.reason,
            rejected_by=actor_user,
            verified_roles=verified_roles,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/approve-and-send")
def api_approve_and_send(
    req: ApproveAndSendRequest,
    authorization: Optional[str] = Header(default=None),
):
    try:
        actor_user, verified_roles = resolve_authenticated_actor(authorization, fallback_user=req.approved_by)
        return approve_and_send_reminder(
            follow_up_name=req.follow_up_name,
            invoice_name=req.invoice_name,
            tone_level=req.tone_level,
            subject=req.subject,
            body=req.body,
            approved_by=actor_user,
            verified_roles=verified_roles,
            force_new_send_key=req.force_new_send_key,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ERPNextError, ValueError, RuntimeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
