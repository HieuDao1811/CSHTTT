from fastapi import APIRouter, File, HTTPException, UploadFile

from ..erp_client import ERPNextError
from ..schemas import ReconcileConfirmRequest
from ..services.bank_reconciliation import (
    auto_reconcile_by_rules,
    confirm_reconciliation,
    import_bank_statement_csv,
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
def api_load_sample_statement():
    try:
        return load_sample_bank_statement()
    except (ERPNextError, FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/upload-csv")
async def api_upload_csv(file: UploadFile = File(...)):
    try:
        raw = await file.read()
        content = raw.decode("utf-8-sig")
        return import_bank_statement_csv(content)
    except (ERPNextError, UnicodeDecodeError, ValueError) as exc:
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
