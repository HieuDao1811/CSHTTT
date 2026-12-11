import hmac
from typing import Any, Dict, Optional

from fastapi import APIRouter, Body, File, Header, HTTPException, Query, UploadFile
from fastapi.responses import Response

from ..config import settings
from ..erp_client import ERPNextError
from ..schemas import ReconcileConfirmRequest
from ..services.bank_reconciliation import (
    MAX_STATEMENT_FILE_BYTES,
    auto_reconcile_by_rules,
    build_sample_statement_xlsx,
    confirm_reconciliation,
    import_bank_statement_file,
    ingest_bank_webhook_payload,
    list_bank_transactions_with_matches,
    load_sample_bank_statement,
)
from ..services.financials import get_purchase_invoices, get_sales_invoices

router = APIRouter(prefix="/api/bank-reconciliation", tags=["Bank Reconciliation"])


@router.get("/transactions")
def api_list_transactions():
    try:
        txs = list_bank_transactions_with_matches()
        unmatched = [t for t in txs if t["unallocated_amount"] > 0]
        return {
            "summary": {
                "total": len(txs),
                "unreconciled": len(unmatched),
                "reconciled": len(txs) - len(unmatched),
                "auto_match_ready": sum(1 for t in unmatched if t["best_match"] and t["best_match"]["confidence"] >= 70),
            },
            "transactions": txs,
        }
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/load-sample")
def api_load_sample_statement(auto_reconcile: bool = Query(default=False)):
    try:
        return load_sample_bank_statement(auto_reconcile=auto_reconcile)
    except (ERPNextError, FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/upload-statement")
@router.post("/upload-csv")
async def api_upload_statement(
    file: UploadFile = File(...),
    auto_reconcile: bool = Query(default=False),
):
    try:
        raw = await file.read(MAX_STATEMENT_FILE_BYTES + 1)
        if len(raw) > MAX_STATEMENT_FILE_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"File sao kê vượt quá giới hạn tối đa {MAX_STATEMENT_FILE_BYTES // (1024 * 1024)} MB.",
            )
        return import_bank_statement_file(
            filename=file.filename or "statement.csv",
            raw_bytes=raw,
            auto_reconcile=auto_reconcile,
        )
    except HTTPException:
        raise
    except (ERPNextError, UnicodeDecodeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/sample-template.xlsx")
def api_download_sample_xlsx():
    try:
        data = build_sample_statement_xlsx()
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": 'attachment; filename="vietcombank_statement_sample.xlsx"'},
        )
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/webhook")
def api_bank_webhook(
    payload: Dict[str, Any] = Body(...),
    auto_reconcile: Optional[bool] = Query(default=None),
    x_webhook_secret: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None),
):
    """
    Real-time Bank Transaction Webhook (supports Standard JSON, SePay, and Casso formats).
    If `BANK_WEBHOOK_SECRET` is set in `.env`, requires matching `X-Webhook-Secret`
    or `Authorization: Apikey <secret>` header.
    """
    expected = (settings.bank_webhook_secret or "").strip()
    if not expected and (not settings.demo_mode or bool((settings.api_auth_token or "").strip())):
        raise HTTPException(
            status_code=401,
            detail="Webhook bị khóa bảo mật: cần cấu hình BANK_WEBHOOK_SECRET trong .env khi tắt DEMO_MODE hoặc bật API_AUTH_TOKEN.",
        )
    if expected:
        provided = (x_webhook_secret or "").strip()
        if not provided and authorization:
            parts = authorization.strip().split(" ", 1)
            if len(parts) == 2 and parts[0].lower() in ("apikey", "bearer"):
                provided = parts[1].strip()
        if not provided or not hmac.compare_digest(provided, expected):
            raise HTTPException(
                status_code=401,
                detail="Unauthorized Webhook: thiếu hoặc sai X-Webhook-Secret / Apikey.",
            )
    try:
        return ingest_bank_webhook_payload(payload, auto_reconcile=auto_reconcile)
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/confirm")
def api_confirm_reconciliation(req: ReconcileConfirmRequest):
    try:
        return confirm_reconciliation(
            bank_transaction_name=req.bank_transaction_name,
            invoice_doctype=req.invoice_doctype,
            invoice_name=req.invoice_name,
            allocated_amount=req.allocated_amount,
        )
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/auto-reconcile")
def api_auto_reconcile_by_rules():
    try:
        return auto_reconcile_by_rules()
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/open-invoices")
def api_open_invoices_for_manual_match():
    try:
        ar = [
            {
                "doctype": "Sales Invoice",
                "name": i["name"],
                "party": i["customer"],
                "outstanding_amount": i["outstanding_amount"],
                "due_date": i["due_date"],
            }
            for i in get_sales_invoices(False)
            if i["outstanding_amount"] > 0
        ]
        ap = [
            {
                "doctype": "Purchase Invoice",
                "name": i["name"],
                "party": i["supplier"],
                "outstanding_amount": i["outstanding_amount"],
                "due_date": i["due_date"],
            }
            for i in get_purchase_invoices()
            if i["outstanding_amount"] > 0
        ]
        return {"ar": ar, "ap": ap}
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)
