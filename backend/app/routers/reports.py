"""
Management Reports CSV Export Router (Slide 14: Báo cáo phục vụ quản lý)
Exports UTF-8 with BOM CSV files that open cleanly with Vietnamese accents in Microsoft Excel.
"""

from __future__ import annotations

import csv
import io

from fastapi import APIRouter
from fastapi.responses import StreamingResponse

from ..security import sanitize_csv_cell
from ..services.ai_agent import sync_overdue_follow_ups
from ..services.financials import classify_aging_bucket_label, get_sales_invoices
from ..services.policy_config import get_debt_policy
from ..services.project_budgets import get_project_budgets

router = APIRouter(prefix="/api/reports", tags=["Management Reports Export"])


def _csv_response(filename: str, headers: list[str], rows: list[list]):
    buf = io.StringIO()
    buf.write("\ufeff")  # UTF-8 BOM for Microsoft Excel Vietnamese support
    writer = csv.writer(buf)
    writer.writerow(headers)
    for row in rows:
        writer.writerow([sanitize_csv_cell(cell) for cell in row])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/ar-aging.csv")
def export_ar_aging_csv():
    policy = get_debt_policy()
    aging_spec = policy.get("aging_buckets")
    invoices = get_sales_invoices(include_schedule=False)
    rows = []
    for inv in invoices:
        d = inv["overdue_days"]
        bucket = classify_aging_bucket_label(d, aging_spec)
        rows.append([
            inv["name"],
            inv["customer"],
            inv["posting_date"],
            inv["due_date"],
            int(inv["grand_total"]),
            int(inv["paid_amount"]),
            int(inv["outstanding_amount"]),
            d,
            bucket,
            inv["status"],
        ])
    return _csv_response(
        "Bao-cao-Tuoi-no-AR-Aging.csv",
        ["Mã Hóa đơn", "Khách hàng", "Ngày xuất", "Ngày đến hạn", "Tổng tiền (VND)", "Đã thu (VND)", "Còn lại (VND)", "Số ngày quá hạn", "Nhóm tuổi nợ", "Trạng thái ERPNext"],
        rows,
    )


@router.get("/debt-collection.csv")
def export_debt_collection_csv():
    items = sync_overdue_follow_ups(read_only=True)
    rows = []
    for it in items:
        sent_cnt = sum(1 for e in (it.get("reminder_events") or []) if e.get("outcome") == "Sent")
        rows.append([
            it["follow_up_name"],
            it["invoice_name"],
            it["customer"],
            it["customer_email"],
            int(it["outstanding_amount"]),
            it["overdue_days"],
            it["credit_score"],
            it["risk_tier"],
            it["recommended_tone"],
            it["status"],
            it.get("promise_date") or "",
            it.get("dispute_reason") or "",
            sent_cnt,
            it.get("assigned_to") or "",
        ])
    return _csv_response(
        "Bao-cao-Thu-hoi-Cong-no-AI.csv",
        ["Hồ sơ Debt Follow Up", "Hóa đơn", "Khách hàng", "Email", "Dư nợ (VND)", "Quá hạn (ngày)", "Điểm uy tín", "Hạng rủi ro", "Giọng AI", "Trạng thái", "Cam kết trả", "Tranh chấp/Ghi chú", "Số thư đã gửi", "Người phụ trách"],
        rows,
    )


@router.get("/project-budgets.csv")
def export_project_budgets_csv():
    data = get_project_budgets()
    rows = []
    for p in data["projects"]:
        rows.append([
            p["project"],
            p["project_name"],
            p.get("cost_center") or "",
            p["fiscal_year"],
            int(p["total_budget"]),
            int(p["total_actual"]),
            int(p["remaining_budget"]),
            f"{p['utilization_pct']}%",
            p["health_label"],
            p["action_if_exceeded"],
        ])
    return _csv_response(
        "Bao-cao-Ngan-sach-Du-an.csv",
        ["Mã Dự án", "Tên Dự án", "Cost Center", "Năm tài chính", "Ngân sách (VND)", "Thực chi (VND)", "Còn lại (VND)", "Tỷ lệ sử dụng", "Cảnh báo", "Chính sách ERPNext"],
        rows,
    )
