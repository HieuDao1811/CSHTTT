from fastapi import APIRouter, HTTPException, Query

from ..erp_client import ERPNextError, erp
from ..schemas import CreatePaymentRequest, CreateSalesInvoiceRequest
from ..services.financials import (
    create_sales_invoice,
    get_ar_aging,
    get_purchase_invoices,
    get_sales_invoices,
    record_payment_entry,
)

router = APIRouter(prefix="/api/invoices", tags=["Invoices AR/AP"])


@router.get("/sales")
def list_sales_invoices(include_schedule: bool = Query(default=True)):
    try:
        invs = get_sales_invoices(include_schedule=include_schedule)
        return {"invoices": invs, "aging": get_ar_aging(invs)}
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/purchase")
def list_purchase_invoices():
    try:
        return {"invoices": get_purchase_invoices()}
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.get("/master-data")
def get_master_data():
    try:
        customers = erp.get_list("Customer", fields=["name", "customer_name", "payment_terms"], limit=100)
        suppliers = erp.get_list("Supplier", fields=["name", "supplier_name"], limit=100)
        items = erp.get_list("Item", fields=["name", "item_name", "standard_rate"], limit=100)
        projects = erp.get_list("Project", fields=["name", "project_name"], limit=100)
        return {
            "customers": customers,
            "suppliers": suppliers,
            "items": items,
            "projects": projects,
        }
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/sales")
def api_create_sales_invoice(req: CreateSalesInvoiceRequest):
    try:
        return create_sales_invoice(
            customer=req.customer,
            item_code=req.item_code,
            rate=req.rate,
            due_days=req.due_days,
            project=req.project,
            remarks=req.remarks,
            installment_50_50=req.installment_50_50,
        )
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/payment")
def api_create_payment(req: CreatePaymentRequest):
    try:
        return record_payment_entry(
            invoice_doctype=req.invoice_doctype,
            invoice_name=req.invoice_name,
            amount=req.amount,
            reference_no=req.reference_no,
        )
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
