"""
Live ERPNext Configuration Service for Single DocType `Debt Policy`
and Custom DocType `Reconciliation Rule` (matching the DocType Architecture Map).
"""

from __future__ import annotations

from typing import Any, Dict, List

from ..config import settings
from ..erp_client import erp

DEFAULT_DEBT_POLICY: Dict[str, Any] = {
    "aging_buckets": "1-15,16-30,31-60,60+",
    "reminder_cooldown": 3,
    "enable_ai_draft": 1,
    "llm_model": "gemini-4-hydrogen",
    "soft_max_overdue_days": 14,
    "firm_max_overdue_days": 30,
    "warning_max_overdue_days": 60,
    "auto_pause_on_dispute": 1,
    "auto_pause_on_promise": 1,
    "auto_pause_on_payment_claim": 1,
}

DEFAULT_RECON_RULES: List[Dict[str, Any]] = [
    {
        "rule_name": "VCB-Exact-AR-Invoice",
        "enabled": 1,
        "priority": 10,
        "direction": "IN",
        "regex_pattern": r"ACC-SINV-\d{4}-\d{5}",
        "min_confidence": 85,
        "tolerance_amount": 5000.0,
        "auto_submit": 1,
        "description": "Khớp tự động tiền vào có mã Sales Invoice ERPNext.",
    },
    {
        "rule_name": "VCB-Exact-AP-Supplier",
        "enabled": 1,
        "priority": 20,
        "direction": "OUT",
        "regex_pattern": r"ACC-PINV-\d{4}-\d{5}",
        "min_confidence": 85,
        "tolerance_amount": 5000.0,
        "auto_submit": 1,
        "description": "Khớp tự động tiền chi nhà cung cấp có mã Purchase Invoice ERPNext.",
    },
    {
        "rule_name": "VCB-Customer-Name-Amount",
        "enabled": 1,
        "priority": 30,
        "direction": "IN",
        "regex_pattern": r"(?:CTY|CONG\s*TY|TNHH|CP)\s+[A-Z0-9\s]{4,35}",
        "min_confidence": 60,
        "tolerance_amount": 1000.0,
        "auto_submit": 0,
        "description": "Gợi ý khớp theo tên khách hàng + đúng số tiền (cần kế toán duyệt).",
    },
]


def get_debt_policy() -> Dict[str, Any]:
    try:
        doc = erp.get_doc("Debt Policy", "Debt Policy")
        return {
            **DEFAULT_DEBT_POLICY,
            **{k: doc[k] for k in DEFAULT_DEBT_POLICY if k in doc and doc[k] is not None},
            "source": "ERPNext Single DocType (Debt Policy)",
            "erpnext_url": f"{settings.erpnext_url}/app/debt-policy",
        }
    except Exception:
        return {
            **DEFAULT_DEBT_POLICY,
            "source": "Default Policy (Fallback)",
            "erpnext_url": f"{settings.erpnext_url}/app/debt-policy",
        }


def update_debt_policy(payload: Dict[str, Any]) -> Dict[str, Any]:
    allowed = {k: v for k, v in payload.items() if k in DEFAULT_DEBT_POLICY and v is not None}
    erp.update_doc("Debt Policy", "Debt Policy", allowed)
    return get_debt_policy()


def get_reconciliation_rules() -> List[Dict[str, Any]]:
    try:
        rows = erp.get_list(
            "Reconciliation Rule",
            fields=[
                "name",
                "rule_name",
                "enabled",
                "priority",
                "direction",
                "regex_pattern",
                "min_confidence",
                "tolerance_amount",
                "auto_submit",
                "description",
            ],
            order_by="priority asc",
            limit=50,
        )
        if rows:
            for r in rows:
                r["tolerance_amount"] = float(r.get("tolerance_amount") or 0)
                r["min_confidence"] = int(r.get("min_confidence") or 80)
                r["priority"] = int(r.get("priority") or 10)
                r["enabled"] = int(r.get("enabled") or 0)
                r["auto_submit"] = int(r.get("auto_submit") or 0)
                r["erpnext_url"] = f"{settings.erpnext_url}/app/reconciliation-rule/{r['name']}"
            return rows
    except Exception:
        pass
    return DEFAULT_RECON_RULES


def upsert_reconciliation_rule(payload: Dict[str, Any]) -> Dict[str, Any]:
    rname = payload["rule_name"].strip()
    existing = erp.get_list("Reconciliation Rule", filters={"rule_name": rname}, fields=["name"])
    if existing:
        doc = erp.update_doc("Reconciliation Rule", existing[0]["name"], payload)
    else:
        doc = erp.create_doc("Reconciliation Rule", payload)
    return doc
