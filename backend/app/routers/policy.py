import re
from typing import Literal, Optional
from fastapi import APIRouter, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field, field_validator, model_validator

from ..erp_client import ERPNextError
from ..services.approval_workflow import enforce_manager_rbac
from ..services.policy_config import (
    delete_reconciliation_rule,
    get_debt_policy,
    get_reconciliation_rules,
    update_debt_policy,
    upsert_reconciliation_rule,
)
from ..services.policy_rag import (
    delete_policy_document,
    import_policy_document_from_file,
    list_policy_documents,
    upsert_policy_document,
)
from ..services.scheduler_service import (
    parse_scan_time,
    resolve_timezone,
    sync_scheduler_from_policy,
)

router = APIRouter(prefix="/api/policy", tags=["Debt Policy & Reconciliation Rules"])

_NESTED_QUANTIFIER_RE = re.compile(r"\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*?{]")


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
    enable_daily_cron: Optional[int] = Field(default=None, ge=0, le=1)
    daily_scan_time: Optional[str] = None
    scan_timezone: Optional[str] = None

    @field_validator("daily_scan_time")
    @classmethod
    def validate_daily_scan_time(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        hour, minute = parse_scan_time(value)
        return f"{hour:02d}:{minute:02d}"

    @field_validator("scan_timezone")
    @classmethod
    def validate_scan_timezone(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        resolve_timezone(cleaned)
        return cleaned

    @model_validator(mode="after")
    def validate_thresholds(self) -> "DebtPolicyUpdate":
        if (
            self.soft_max_overdue_days is not None
            and self.firm_max_overdue_days is not None
            and self.soft_max_overdue_days >= self.firm_max_overdue_days
        ):
            raise ValueError("Ngưỡng SOFT phải nhỏ hơn ngưỡng FIRM.")
        if (
            self.firm_max_overdue_days is not None
            and self.warning_max_overdue_days is not None
            and self.firm_max_overdue_days >= self.warning_max_overdue_days
        ):
            raise ValueError("Ngưỡng FIRM phải nhỏ hơn ngưỡng WARNING.")
        return self


class ReconRulePayload(BaseModel):
    rule_name: str = Field(min_length=2, max_length=120)
    enabled: int = Field(default=1, ge=0, le=1)
    priority: int = Field(default=10, ge=1, le=999)
    direction: Literal["BOTH", "IN", "OUT"] = "BOTH"
    regex_pattern: str = Field(min_length=1, max_length=200)
    min_confidence: int = Field(default=80, ge=30, le=99)
    tolerance_amount: float = Field(default=1000.0, ge=0)
    auto_submit: int = Field(default=0, ge=0, le=1)
    description: str = ""

    @field_validator("regex_pattern")
    @classmethod
    def validate_regex(cls, value: str) -> str:
        if _NESTED_QUANTIFIER_RE.search(value):
            raise ValueError("Regex pattern có dấu hiệu lồng lặp (nguy cơ ReDoS), vui lòng đơn giản hóa biểu thức.")
        try:
            re.compile(value)
        except re.error as exc:
            raise ValueError(f"Regex pattern không hợp lệ: {exc}") from exc
        return value


@router.get("/debt-policy")
def api_get_debt_policy():
    return get_debt_policy()


@router.put("/debt-policy")
def api_update_debt_policy(
    req: DebtPolicyUpdate,
    authorization: Optional[str] = Header(default=None),
):
    try:
        enforce_manager_rbac(authorization, "chỉnh sửa Chính sách Công nợ (Debt Policy)")
        updated = update_debt_policy(req.model_dump(exclude_none=True))
        updated["scheduler"] = sync_scheduler_from_policy(updated)
        return updated
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ERPNextError, ValueError) as exc:
        status_code = exc.status_code if isinstance(exc, ERPNextError) else 400
        detail = exc.message if isinstance(exc, ERPNextError) else str(exc)
        raise HTTPException(status_code=status_code, detail=detail)


class PolicyDocumentPayload(BaseModel):
    doc_code: str = Field(min_length=2, max_length=80)
    title: str = Field(min_length=3, max_length=240)
    category: Literal["policy", "contract", "guardrail"] = "policy"
    enabled: int = Field(default=1, ge=0, le=1)
    customer: str = ""
    tones: str = "SOFT,FIRM,WARNING,ESCALATED"
    keywords: str = ""
    excerpt: str = Field(min_length=10, max_length=6000)


@router.get("/reconciliation-rules")
def api_list_recon_rules():
    return {"rules": get_reconciliation_rules()}


@router.post("/reconciliation-rules")
def api_upsert_recon_rule(
    req: ReconRulePayload,
    authorization: Optional[str] = Header(default=None),
):
    try:
        enforce_manager_rbac(authorization, "tạo hoặc chỉnh sửa Quy tắc Đối soát (Reconciliation Rule)")
        doc = upsert_reconciliation_rule(req.model_dump())
        return {"rule": doc, "rules": get_reconciliation_rules()}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.delete("/reconciliation-rules/{rule_name}")
def api_delete_recon_rule(
    rule_name: str,
    authorization: Optional[str] = Header(default=None),
):
    try:
        enforce_manager_rbac(authorization, "xóa Quy tắc Đối soát (Reconciliation Rule)")
        res = delete_reconciliation_rule(rule_name)
        return {**res, "rules": get_reconciliation_rules()}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ERPNextError, ValueError) as exc:
        status_code = exc.status_code if isinstance(exc, ERPNextError) else 400
        detail = exc.message if isinstance(exc, ERPNextError) else str(exc)
        raise HTTPException(status_code=status_code, detail=detail)


@router.get("/documents")
def api_list_policy_documents(include_disabled: bool = True):
    return {"documents": list_policy_documents(include_disabled=include_disabled)}


@router.post("/documents")
def api_upsert_policy_document(
    req: PolicyDocumentPayload,
    authorization: Optional[str] = Header(default=None),
):
    try:
        enforce_manager_rbac(authorization, "thêm hoặc chỉnh sửa Tài liệu RAG (Debt Policy Document)")
        doc = upsert_policy_document(req.model_dump())
        return {"document": doc, "documents": list_policy_documents(include_disabled=True)}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ERPNextError, ValueError) as exc:
        status_code = exc.status_code if isinstance(exc, ERPNextError) else 400
        detail = exc.message if isinstance(exc, ERPNextError) else str(exc)
        raise HTTPException(status_code=status_code, detail=detail)


@router.post("/documents/upload")
async def api_upload_policy_document(
    file: UploadFile = File(...),
    doc_code: str = Form(...),
    title: str = Form(...),
    category: str = Form(default="policy"),
    tones: str = Form(default="SOFT,FIRM,WARNING,ESCALATED"),
    keywords: str = Form(default=""),
    customer: str = Form(default=""),
    authorization: Optional[str] = Header(default=None),
):
    try:
        enforce_manager_rbac(authorization, "tải lên Tài liệu RAG (Debt Policy Document)")
        raw = await file.read()
        doc = import_policy_document_from_file(
            filename=file.filename or "policy.txt",
            raw_bytes=raw,
            doc_code=doc_code,
            title=title,
            category=category,
            tones=tones,
            keywords=keywords,
            customer=customer,
        )
        return {"document": doc, "documents": list_policy_documents(include_disabled=True)}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ERPNextError, UnicodeDecodeError, ValueError) as exc:
        status_code = exc.status_code if isinstance(exc, ERPNextError) else 400
        detail = exc.message if isinstance(exc, ERPNextError) else str(exc)
        raise HTTPException(status_code=status_code, detail=detail)


@router.delete("/documents/{doc_code}")
def api_delete_policy_document(
    doc_code: str,
    authorization: Optional[str] = Header(default=None),
):
    try:
        enforce_manager_rbac(authorization, "xóa Tài liệu RAG (Debt Policy Document)")
        res = delete_policy_document(doc_code)
        return {**res, "documents": list_policy_documents(include_disabled=True)}
    except PermissionError as exc:
        raise HTTPException(status_code=403, detail=str(exc))
    except (ERPNextError, ValueError) as exc:
        status_code = exc.status_code if isinstance(exc, ERPNextError) else 400
        detail = exc.message if isinstance(exc, ERPNextError) else str(exc)
        raise HTTPException(status_code=status_code, detail=detail)
