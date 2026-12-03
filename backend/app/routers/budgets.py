from fastapi import APIRouter, HTTPException

from ..erp_client import ERPNextError
from ..schemas import CreateProjectBudgetRequest, CreateProjectExpenseRequest
from ..services.project_budgets import (
    book_project_expense,
    create_project_with_budget,
    get_project_budgets,
)

router = APIRouter(prefix="/api/budgets", tags=["Project Budgets"])


@router.get("")
def api_get_project_budgets():
    try:
        return get_project_budgets()
    except ERPNextError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message)


@router.post("/allocate")
def api_allocate_project_budget(req: CreateProjectBudgetRequest):
    try:
        return create_project_with_budget(
            project_name=req.project_name,
            cloud_budget=req.cloud_budget,
            consulting_budget=req.consulting_budget,
            action_if_exceeded=req.action_if_exceeded,
        )
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/expense")
def api_book_project_expense(req: CreateProjectExpenseRequest):
    try:
        return book_project_expense(
            project=req.project,
            supplier=req.supplier,
            item_code=req.item_code,
            amount=req.amount,
            remarks=req.remarks,
        )
    except (ERPNextError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))
