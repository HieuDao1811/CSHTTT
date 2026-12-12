"""
Live ERPNext Configuration Service for Single DocType `Debt Policy`
and Custom DocType `Reconciliation Rule` (matching the DocType Architecture Map).
"""

from __future__ import annotations

import json
import logging
import urllib.parse
from typing import Any, Dict, List

from ..config import ROOT_DIR, settings
from ..erp_client import erp

logger = logging.getLogger(__name__)
_DEBT_POLICY_SCHEMA_CHECKED = False

DEFAULT_DEBT_POLICY: Dict[str, Any] = {
    "aging_buckets": "1-15,16-30,31-60,60+",
    "reminder_cooldown": 3,
    "enable_ai_draft": 1,
    "llm_model": "gemini-2.5-flash",
    "soft_max_overdue_days": 14,
    "firm_max_overdue_days": 30,
    "warning_max_overdue_days": 60,
    "auto_pause_on_dispute": 1,
    "auto_pause_on_promise": 1,
    "auto_pause_on_payment_claim": 1,
    "enable_daily_cron": 1,
    "daily_scan_time": "07:00",
    "scan_timezone": "Asia/Ho_Chi_Minh",
    "last_auto_scan_at": "",
    "last_auto_scan_summary": "",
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


def _ensure_debt_policy_schema() -> None:
    """Auto-sync newly added Cron fields onto an existing ERPNext `Debt Policy` DocType once."""
    global _DEBT_POLICY_SCHEMA_CHECKED
    if _DEBT_POLICY_SCHEMA_CHECKED:
        return
    schema_path = (
        ROOT_DIR
        / "frappe_app"
        / "debt_collection"
        / "debt_collection"
        / "doctype"
        / "debt_policy"
        / "debt_policy.json"
    )
    if not schema_path.exists():
        _DEBT_POLICY_SCHEMA_CHECKED = True
        return
    try:
        desired = json.loads(schema_path.read_text(encoding="utf-8"))
        existing = erp.get_doc("DocType", "Debt Policy")
        fields = existing.get("fields") or []
        existing_names = {f.get("fieldname") for f in fields}
        missing = [f for f in desired.get("fields", []) if f.get("fieldname") not in existing_names]
        if missing:
            fields.extend(missing)
            erp.update_doc("DocType", "Debt Policy", {"fields": fields})
            logger.info("Auto-synced %d new Cron fields onto ERPNext DocType 'Debt Policy'.", len(missing))
        _DEBT_POLICY_SCHEMA_CHECKED = True
    except Exception as exc:
        logger.debug("Debt Policy schema auto-sync skipped: %s", exc)


def update_debt_policy(payload: Dict[str, Any]) -> Dict[str, Any]:
    _ensure_debt_policy_schema()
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


def delete_reconciliation_rule(rule_name: str) -> Dict[str, Any]:
    rname = (rule_name or "").strip()
    if not rname:
        raise ValueError("Tên quy tắc đối soát không được để trống.")
    existing = erp.get_list("Reconciliation Rule", filters={"rule_name": rname}, fields=["name"])
    target_name = existing[0]["name"] if existing else rname
    erp.delete_doc("Reconciliation Rule", target_name)
    return {"deleted": True, "rule_name": rname}
