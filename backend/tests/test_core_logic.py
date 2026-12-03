"""
Automated Unit Tests for Core Business Logic:
- Credit Scoring & Tone Escalation Matrix
- Bank Reconciliation Fuzzy Matching, Tolerance & Regex Rules
- Policy & Contract RAG Evidence Retrieval
- Guardrails (Disputed / Promised / Payment Claimed) & Data Quality Gate
- Vietnamese Financial NLG Drafting (4 Tone Levels + Partial Payment Recognition)
"""

from datetime import date, timedelta
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.services.ai_agent import _check_guardrail, _evaluate_data_quality, _generate_vietnamese_nlg_fallback
from app.services.bank_reconciliation import _find_matching_rule, _normalize, _score_candidate
from app.services.credit_scoring import recommended_tone_for_invoice
from app.services.policy_config import DEFAULT_RECON_RULES
from app.services.policy_rag import retrieve_policy_citations


def test_tone_escalation_matrix():
    assert recommended_tone_for_invoice(credit_score=86.8, overdue_days=6, broken_promises=0) == "SOFT"
    assert recommended_tone_for_invoice(credit_score=78.2, overdue_days=19, broken_promises=0) == "FIRM"
    assert recommended_tone_for_invoice(credit_score=42.5, overdue_days=38, broken_promises=0) == "WARNING"
    assert recommended_tone_for_invoice(credit_score=10.0, overdue_days=68, broken_promises=1) == "ESCALATED"
    assert recommended_tone_for_invoice(credit_score=75.0, overdue_days=10, broken_promises=1) == "WARNING"


def test_bank_reconciliation_rule_and_scoring():
    desc = "CTY CP CONG NGHE AN PHAT TT HOA DON ACC-SINV-2026-00004 BAN QUYEN Q4"
    rule = _find_matching_rule(DEFAULT_RECON_RULES, "IN", desc)
    assert rule is not None and rule["rule_name"] == "VCB-Exact-AR-Invoice"

    scored = _score_candidate(
        tx_desc_raw=desc,
        tx_desc_norm=_normalize(desc),
        tx_amount=45_000_000,
        inv_name="ACC-SINV-2026-00004",
        party_name="Cty CP Cong nghe An Phat",
        outstanding=45_000_000,
        tolerance=5000,
        matched_rule_name=rule["rule_name"],
        rule_min_conf=rule["min_confidence"],
        rule_auto_submit=bool(rule["auto_submit"]),
    )
    assert scored is not None
    assert scored["confidence"] >= 95
    assert scored["match_type"] == "EXACT"
    assert scored["auto_submit_eligible"] is True

    # Partial payment should NOT auto-submit even with invoice ref
    partial = _score_candidate(
        tx_desc_raw="MINH PHAT CK MOT PHAN ACC-SINV-2026-00007",
        tx_desc_norm=_normalize("MINH PHAT CK MOT PHAN ACC-SINV-2026-00007"),
        tx_amount=30_000_000,
        inv_name="ACC-SINV-2026-00007",
        party_name="Cty TNHH Logistics Minh Phat",
        outstanding=60_000_000,
        tolerance=5000,
        matched_rule_name=rule["rule_name"],
        rule_min_conf=85,
        rule_auto_submit=True,
    )
    assert partial is not None
    assert partial["match_type"] == "PARTIAL"
    assert partial["auto_submit_eligible"] is False


def test_guardrails_and_data_quality_gate():
    future_date = (date.today() + timedelta(days=5)).isoformat()
    g_dispute = _check_guardrail({"status": "Disputed", "dispute_reason": "Sai biên bản"})
    assert g_dispute is not None and g_dispute["reason_code"] == "DISPUTED"

    g_promise = _check_guardrail({"status": "Promised", "promise_date": future_date})
    assert g_promise is not None and g_promise["reason_code"] == "PROMISED"

    g_claim = _check_guardrail({"status": "Paused", "dispute_reason": "[KH BÁO ĐÃ CK] Mã VCB123"})
    assert g_claim is not None and g_claim["reason_code"] == "PAYMENT_CLAIMED"

    assert _check_guardrail({"status": "Open", "promise_date": None, "dispute_reason": ""}) is None

    # Data quality gate must fail on missing/invalid email
    dq_bad = _evaluate_data_quality({"due_date": "2026-11-20", "outstanding_amount": 50_000_000}, "")
    assert dq_bad["passed"] is False and len(dq_bad["issues"]) >= 1

    dq_ok = _evaluate_data_quality({"due_date": "2026-11-20", "outstanding_amount": 50_000_000}, "ketoan@anphat-tech.vn")
    assert dq_ok["passed"] is True


def test_policy_rag_and_vietnamese_nlg_drafting():
    cites = retrieve_policy_citations("Cty TNHH Logistics Minh Phat", "FIRM", 19, is_partial=True)
    doc_ids = [c["doc_id"] for c in cites]
    assert "HD-MP-2026-PL2" in doc_ids or "CS-TD-2026-D3.2" in doc_ids

    for tone in ("SOFT", "FIRM", "WARNING", "ESCALATED"):
        draft = _generate_vietnamese_nlg_fallback({
            "tone_level": tone,
            "customer": "Cty TNHH Logistics Minh Phat",
            "invoice_name": "ACC-SINV-2026-00007",
            "due_date": "2026-11-12",
            "overdue_days": 19,
            "grand_total": 80_000_000,
            "paid_amount": 20_000_000,
            "outstanding_amount": 60_000_000,
            "is_partial": True,
            "credit_score": 78.2,
            "risk_tier": "B - On dinh",
            "on_time_rate": 66.7,
            "broken_promises": 0,
        })
        assert "ACC-SINV-2026-00007" in draft["subject"] or "ACC-SINV-2026-00007" in draft["body"]
        assert "20.000.000 VND" in draft["body"]
        assert "60.000.000 VND" in draft["body"]
