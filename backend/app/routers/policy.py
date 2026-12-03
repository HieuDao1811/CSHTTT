from typing import Optional
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..erp_client import ERPNextError
from ..services.policy_config import (
    get_debt_policy,
    get_reconciliation_rules,
    update_debt_policy,
    upsert_reconciliation_rule,
)

router = APIRouter(prefix="/api/policy", tags=["Debt Policy & Reconciliation Rules"])


class DebtPolicyUpdate(BaseModel):
    aging_buckets: Optional[str] = None
    reminder_cooldown: Optional[int] = Field(default=None, ge=0, le=60)
    enable_ai_draft: Optional[int] = Field(default=None, ge=0, le=1)
    llm_model: Optional[str] = None
    soft_max_overdue_days: Optional[int] = Field(default=None, ge=1, le=90)
    firm_max_overdue_days: Optional[int] = Field(default=None, ge=1, le=120)
    warning_max_overdue_days: Optional[int] = Field(default=None, ge=1, le=180)
    auto_pause_on_dispute: Optional[int] = Field(default=None, ge=0, le=1)
    auto_pause_on_promise: Optional[int] = Field(default=None, ge=0, le=1)
    auto_pause_on_payment_claim: Optional[int] = Field(default=None, ge=0, le=1)


class ReconRulePayload(BaseModel):
    rule_name: str
    enabled: int = 1
    priority: int = 10
    direction: str = "BOTH"
    regex_pattern: str
    min_confidence: int = Field(default=80, ge=30, le=99)
    tolerance_amount: float = Field(default=1000.0, ge=0)
    auto_submit: int = 0
    description: str = ""


@router.get("/debt-policy")
def api_get_debt_policy():
    return get_debt_policy()


@router.put("/debt-policy")
def api_update_debt_policy(req: DebtPolicyUpdate):
    try:
        return update_debt_policy(req.model_dump(exclude_none=True))
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/reconciliation-rules")
def api_list_recon_rules():
    return {"rules": get_reconciliation_rules()}


@router.post("/reconciliation-rules")
def api_upsert_recon_rule(req: ReconRulePayload):
    try:
        doc = upsert_reconciliation_rule(req.model_dump())
        return {"rule": doc, "rules": get_reconciliation_rules()}
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
