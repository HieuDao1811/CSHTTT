"""
Expanded Automated Tests covering hardened business logic, security controls,
dynamic Debt Policy enforcement, batch reconciliation safety, and API middleware.
"""

from datetime import date, timedelta
from pathlib import Path
import sys
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import settings
from app.main import app
from app.routers.policy import DebtPolicyUpdate, ReconRulePayload
from app.security import generate_portal_token, sanitize_csv_cell, verify_portal_token
from app.services import ai_agent, bank_reconciliation, credit_scoring, email_dispatcher
from app.services.financials import (
    _effective_overdue_days,
    classify_aging_bucket_label,
    get_ar_aging,
)


def test_dynamic_debt_policy_tone_thresholds():
    custom_policy = {
        "soft_max_overdue_days": 7,
        "firm_max_overdue_days": 20,
        "warning_max_overdue_days": 45,
    }
    # 10 days overdue: SOFT under default (14), FIRM under custom policy (7)
    assert credit_scoring.recommended_tone_for_invoice(85.0, 10, 0, policy=None) == "SOFT"
    assert credit_scoring.recommended_tone_for_invoice(85.0, 10, 0, policy=custom_policy) == "FIRM"
    # 25 days overdue: FIRM under default (30), WARNING under custom policy (20)
    assert credit_scoring.recommended_tone_for_invoice(85.0, 25, 0, policy=custom_policy) == "WARNING"
    # 50 days overdue: WARNING under default (60), ESCALATED under custom policy (45)
    assert credit_scoring.recommended_tone_for_invoice(85.0, 50, 0, policy=custom_policy) == "ESCALATED"


def test_dynamic_aging_buckets_and_installment_overdue():
    invoices = [
        {"outstanding_amount": 10_000_000, "overdue_days": 0},
        {"outstanding_amount": 20_000_000, "overdue_days": 8},
        {"outstanding_amount": 30_000_000, "overdue_days": 35},
    ]
    buckets = get_ar_aging(invoices, aging_buckets_str="1-10,11-30,30+")
    by_key = {b["key"]: b for b in buckets}
    assert by_key["current"]["amount"] == 10_000_000
    assert by_key["1_10"]["amount"] == 20_000_000
    assert by_key["30_plus"]["amount"] == 30_000_000
    assert classify_aging_bucket_label(8, "1-10,11-30,30+") == "1 - 10 ngày"

    # Installment 1 overdue 12 days, installment 2 not due yet; partial payment < installment 1
    today = date(2026, 12, 10)
    sched = [
        {"due_date": "2026-11-28", "payment_amount": 40_000_000},
        {"due_date": "2026-12-25", "payment_amount": 40_000_000},
    ]
    assert _effective_overdue_days("2026-12-25", 60_000_000, 20_000_000, sched, today=today) == 12
    # Once installment 1 (40M) is fully paid, invoice is NOT overdue until installment 2
    assert _effective_overdue_days("2026-12-25", 40_000_000, 40_000_000, sched, today=today) == 0


def test_payment_claim_not_counted_as_active_dispute():
    fake_fups = [
        {
            "name": "DFU-1",
            "customer": "Cust A",
            "status": "Paused",
            "dispute_reason": "[KH BÁO ĐÃ CK] Mã VCB999",
            "promise_date": None,
        },
        {
            "name": "DFU-2",
            "customer": "Cust A",
            "status": "Disputed",
            "dispute_reason": "Sai số lượng nghiệm thu",
            "promise_date": None,
        },
    ]
    with patch.object(credit_scoring.erp, "get_all", return_value=fake_fups):
        sig = credit_scoring._get_follow_up_signals()
    assert sig["Cust A"]["payment_claims"] == 1
    assert sig["Cust A"]["active_disputes"] == 1


def test_hallucination_guard_and_guardrail_no_silent_bypass():
    ctx = {"invoice_name": "ACC-SINV-2026-00004", "outstanding_amount": 45_000_000}
    ok, _ = ai_agent._verify_llm_output_grounding(
        "Nhắc thanh toán ACC-SINV-2026-00004",
        "Số dư còn lại cần thanh toán là 45.000.000 VND.",
        ctx,
    )
    assert ok is True

    bad_amt, reason = ai_agent._verify_llm_output_grounding(
        "Nhắc thanh toán ACC-SINV-2026-00004",
        "Số dư còn lại là 99.000.000 VND.",
        ctx,
    )
    assert bad_amt is False and "45.000.000" in reason

    # Passing tone_override alone must still respect active guardrail
    fake_item = {
        "follow_up_name": "DFU-2026-0001",
        "invoice_name": "ACC-SINV-2026-00009",
        "customer": "Tam Duc",
        "outstanding_amount": 95_000_000,
        "recommended_tone": "FIRM",
        "guardrail": {"blocked": "true", "reason_code": "DISPUTED", "message": "Đang tranh chấp"},
    }
    res = ai_agent.draft_reminder_for_invoice(
        "ACC-SINV-2026-00009",
        tone_override="WARNING",
        preloaded_items=[fake_item],
        policy={"enable_ai_draft": 1},
    )
    assert res["blocked"] is True
    assert res["guardrail"]["reason_code"] == "DISPUTED"


def test_email_dispatcher_cooldown_and_pre_send_controls():
    today = date.today()
    yesterday = (today - timedelta(days=1)).isoformat() + " 10:00:00"
    events = [{"outcome": "Sent", "sent_at": yesterday, "send_key": "INV-1:SOFT:2026-01-01"}]
    hit = email_dispatcher._check_cooldown_violation(events, cooldown_days=3, today=today)
    assert hit is not None and hit["remaining_days"] == 2
    assert email_dispatcher._check_cooldown_violation(events, cooldown_days=1, today=today) is None

    # Pre-send live balance = 0 aborts and resolves follow-up
    with (
        patch.object(email_dispatcher, "get_debt_policy", return_value={"reminder_cooldown": 3}),
        patch.object(email_dispatcher.erp, "get_doc", side_effect=[
            {"customer": "An Phat", "outstanding_amount": 0},
            {"name": "DFU-1", "status": "Open", "reminder_events": []},
        ]),
        patch.object(email_dispatcher.erp, "update_doc") as mock_update,
    ):
        out = email_dispatcher.approve_and_send_reminder("DFU-1", "INV-1", "SOFT", "Sub", "Body")
    assert out["sent"] is False
    assert out["outcome"] == "Skipped - Paid"
    assert mock_update.called

    # Cooldown active prevents sending on next day without force_new_send_key
    with (
        patch.object(email_dispatcher, "get_debt_policy", return_value={"reminder_cooldown": 3}),
        patch.object(email_dispatcher.erp, "get_doc", side_effect=[
            {"customer": "An Phat", "outstanding_amount": 45_000_000},
            {"name": "DFU-1", "status": "Open", "reminder_events": events},
        ]),
    ):
        out_cd = email_dispatcher.approve_and_send_reminder("DFU-1", "INV-1", "FIRM", "Sub", "Body")
    assert out_cd["sent"] is False
    assert out_cd["outcome"] == "Cooldown Active"


def test_auto_reconcile_prevents_double_allocation_same_invoice():
    txs = [
        {
            "name": "BT-1",
            "reference_number": "REF1",
            "unallocated_amount": 45_000_000,
            "best_match": {
                "auto_submit_eligible": True,
                "invoice_doctype": "Sales Invoice",
                "invoice_name": "ACC-SINV-2026-00004",
                "outstanding_amount": 45_000_000,
                "allocated_amount": 45_000_000,
                "matched_rule": "VCB-Exact-AR-Invoice",
                "confidence": 95,
            },
        },
        {
            "name": "BT-2",
            "reference_number": "REF2",
            "unallocated_amount": 45_000_000,
            "best_match": {
                "auto_submit_eligible": True,
                "invoice_doctype": "Sales Invoice",
                "invoice_name": "ACC-SINV-2026-00004",
                "outstanding_amount": 45_000_000,
                "allocated_amount": 45_000_000,
                "matched_rule": "VCB-Exact-AR-Invoice",
                "confidence": 95,
            },
        },
    ]
    with (
        patch.object(bank_reconciliation, "list_bank_transactions_with_matches", return_value=txs),
        patch.object(
            bank_reconciliation,
            "confirm_reconciliation",
            return_value={
                "bank_transaction": "BT-1",
                "payment_entry": "PE-1",
                "remaining_invoice_outstanding": 0.0,
            },
        ) as mock_confirm,
    ):
        result = bank_reconciliation.auto_reconcile_by_rules()

    assert result["reconciled_count"] == 1
    assert result["held_for_review_count"] == 1
    assert mock_confirm.call_count == 1


def test_security_controls_hmac_csv_regex_and_auth_middleware():
    # 1. HMAC portal tokens
    tok = generate_portal_token("ACC-SINV-2026-00004", ttl_seconds=300)
    assert verify_portal_token("ACC-SINV-2026-00004", tok) is True
    assert verify_portal_token("ACC-SINV-2026-00005", tok) is False
    assert verify_portal_token("ACC-SINV-2026-00004", tok[:-2] + "ff") is False

    # 2. CSV Formula Injection neutralization
    assert sanitize_csv_cell("=CMD|' /C calc'!A0").startswith("'")
    assert sanitize_csv_cell("+SUM(A1:A2)").startswith("'")
    assert sanitize_csv_cell("Bình thường") == "Bình thường"

    # 3. Regex ReDoS & syntax validation + DebtPolicy threshold ordering
    with pytest.raises(ValidationError):
        ReconRulePayload(rule_name="BadRegex", regex_pattern="[unclosed")
    with pytest.raises(ValidationError):
        ReconRulePayload(rule_name="ReDoS", regex_pattern="(a+)+$")
    with pytest.raises(ValidationError):
        DebtPolicyUpdate(soft_max_overdue_days=30, firm_max_overdue_days=20)

    # 4. FastAPI auth middleware & DEMO_MODE=false portal protection
    client = TestClient(app)
    orig_token = settings.api_auth_token
    orig_demo = settings.demo_mode
    try:
        settings.api_auth_token = "secret-admin-token"
        settings.demo_mode = False
        r_unauth = client.get("/api/policy/debt-policy")
        assert r_unauth.status_code == 401

        r_portal_list = client.get("/api/portal/customers")
        assert r_portal_list.status_code == 403

        r_portal_no_tok = client.get("/api/portal/invoice/ACC-SINV-2026-00004")
        assert r_portal_no_tok.status_code == 401
    finally:
        settings.api_auth_token = orig_token
        settings.demo_mode = orig_demo
