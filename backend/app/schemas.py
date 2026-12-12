from __future__ import annotations

from typing import List, Optional
from pydantic import BaseModel, Field


class CreateSalesInvoiceRequest(BaseModel):
    customer: str
    item_code: str = "CLOUD-LIC"
    rate: float = Field(gt=0)
    due_days: int = Field(default=15, ge=-90, le=180)
    project: Optional[str] = None
    remarks: str = ""
    installment_50_50: bool = False


class CreatePurchaseInvoiceRequest(BaseModel):
    supplier: str
    item_code: str = "INFRA-SRV"
    rate: float = Field(gt=0)
    due_days: int = Field(default=15, ge=-90, le=180)
    project: Optional[str] = None
    remarks: str = ""


class CreatePaymentRequest(BaseModel):
    invoice_doctype: str = "Sales Invoice"  # "Sales Invoice" or "Purchase Invoice"
    invoice_name: str
    amount: float = Field(gt=0)
    reference_no: str = "MANUAL-CK"


class ReconcileConfirmRequest(BaseModel):
    bank_transaction_name: str
    invoice_doctype: str  # "Sales Invoice" or "Purchase Invoice"
    invoice_name: str
    allocated_amount: float = Field(gt=0)


class CreateProjectExpenseRequest(BaseModel):
    project: str
    supplier: str = "VietCloud Infrastructure JSC"
    item_code: str = "INFRA-SRV"
    amount: float = Field(gt=0)
    remarks: str = ""


class CreateProjectBudgetRequest(BaseModel):
    project_name: str
    cloud_budget: float = Field(gt=0)
    consulting_budget: float = Field(gt=0)
    action_if_exceeded: str = "Warn"


class DraftReminderRequest(BaseModel):
    invoice_name: str
    tone_override: Optional[str] = None  # SOFT, FIRM, WARNING, ESCALATED
    custom_note: str = ""
    bypass_guardrail: bool = False


class UpdateGuardrailRequest(BaseModel):
    invoice_name: str
    status: Optional[str] = None
    promise_date: Optional[str] = None
    dispute_reason: Optional[str] = None
    assigned_to: Optional[str] = None


class ApproveAndSendRequest(BaseModel):
    follow_up_name: str
    invoice_name: str
    tone_level: str
    subject: str
    body: str
    approved_by: str = "Administrator"
    actor_role: Optional[str] = None
    force_new_send_key: bool = False


class SubmitApprovalRequest(BaseModel):
    follow_up_name: str
    invoice_name: str
    tone_level: str
    subject: str
    body: str
    submitted_by: str = "ketoan.congno@viettech.vn"
    actor_role: Optional[str] = None


class RejectApprovalRequest(BaseModel):
    follow_up_name: str
    invoice_name: str
    reason: str = Field(min_length=2, max_length=500)
    rejected_by: str = "truongphong.ketoan@viettech.vn"
    actor_role: Optional[str] = None


class RuntimeConfigUpdate(BaseModel):
    gemini_api_key: Optional[str] = None
    gemini_model: Optional[str] = None
    auto_scan_interval_minutes: Optional[int] = None
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = Field(default=None, ge=1, le=65535)
    smtp_user: Optional[str] = None
    smtp_password: Optional[str] = None
    smtp_use_tls: Optional[bool] = None
    smtp_use_ssl: Optional[bool] = None
    smtp_from_email: Optional[str] = None
    smtp_from_name: Optional[str] = None
    imap_host: Optional[str] = None
    imap_port: Optional[int] = Field(default=None, ge=1, le=65535)
    imap_user: Optional[str] = None
    imap_password: Optional[str] = None
    imap_use_ssl: Optional[bool] = None
    imap_folder: Optional[str] = None
    imap_poll_interval_minutes: Optional[int] = Field(default=None, ge=0, le=1440)
