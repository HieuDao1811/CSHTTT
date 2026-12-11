"""
Unit & API tests for Feature 1:
- Excel (.xlsx) bank statement parsing (English & Vietnamese headers, Excel date/number formats)
- Unified importer (.csv & .xlsx) + error handling for unsupported/corrupt files
- Automatic reconciliation immediately after upload (`auto_reconcile=True`)
- Sample .xlsx template download endpoint
"""

from datetime import date, datetime
import io
from pathlib import Path
import sys
from unittest.mock import patch

from fastapi.testclient import TestClient
from openpyxl import Workbook
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import app
from app.services import bank_reconciliation


def _make_xlsx_bytes(headers, rows) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.append(headers)
    for r in rows:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()
    return buf.getvalue()


def test_parse_xlsx_supports_vietnamese_headers_and_excel_types():
    xlsx_bytes = _make_xlsx_bytes(
        ["Ngày giao dịch", "Mã giao dịch", "Nội dung CK", "Ghi có", "Ghi nợ", "Loại tiền"],
        [
            [datetime(2026, 12, 1, 9, 30), "VCB-XLSX-001", "AN PHAT TT ACC-SINV-2026-00001", 45000000, 0, "VND"],
            ["02/12/2026", "VCB-XLSX-002", "MINH PHAT TT ACC-SINV-2026-00002", "30,000,000", "", "VND"],
            [None, None, None, None, None, None],  # Blank trailing row should be ignored
        ],
    )
    parsed = bank_reconciliation.parse_bank_statement_xlsx(xlsx_bytes)
    assert len(parsed) == 2
    assert parsed[0]["reference_number"] == "VCB-XLSX-001"
    assert parsed[0]["deposit"] == 45000000
    assert bank_reconciliation._coerce_date_str(parsed[0]["date"]) == "2026-12-01"
    assert bank_reconciliation._coerce_date_str(parsed[1]["date"]) == "2026-12-02"
    assert bank_reconciliation._coerce_amount(parsed[1]["deposit"]) == 30000000.0


def test_import_xlsx_with_auto_reconcile_triggers_rules():
    xlsx_bytes = _make_xlsx_bytes(
        ["date", "reference_number", "description", "deposit", "withdrawal", "currency"],
        [
            [date(2026, 12, 5), "VCB-AUTO-001", "AN PHAT TT ACC-SINV-2026-00004", 45000000, 0, "VND"],
            [date(2026, 12, 5), "VCB-DUP-001", "DUPLICATE REF", 10000000, 0, "VND"],
        ],
    )
    created_payloads = []

    def fake_create_doc(doctype, payload, submit=False):
        created_payloads.append((doctype, payload, submit))
        return {"name": f"ACC-BTN-{len(created_payloads):04d}"}

    fake_auto_result = {
        "reconciled_count": 1,
        "held_for_review_count": 0,
        "reconciled": [{"bank_transaction": "ACC-BTN-0001", "invoice_name": "ACC-SINV-2026-00004"}],
        "held_for_review": [],
    }

    with (
        patch.object(bank_reconciliation, "_get_default_bank_account", return_value="Vietcombank VND - VTS"),
        patch.object(bank_reconciliation.erp, "get_all", return_value=[{"name": "OLD-1", "reference_number": "VCB-DUP-001"}]),
        patch.object(bank_reconciliation.erp, "create_doc", side_effect=fake_create_doc),
        patch.object(bank_reconciliation, "auto_reconcile_by_rules", return_value=fake_auto_result) as mock_auto,
    ):
        res = bank_reconciliation.import_bank_statement_file(
            filename="sao_ke_vcb.xlsx",
            raw_bytes=xlsx_bytes,
            auto_reconcile=True,
        )

    assert res["file_type"] == "xlsx"
    assert res["created_count"] == 1
    assert res["skipped_count"] == 1
    assert res["error_count"] == 0
    assert created_payloads[0][0] == "Bank Transaction"
    assert created_payloads[0][1]["date"] == "2026-12-05"
    assert created_payloads[0][1]["deposit"] == 45000000.0
    assert created_payloads[0][2] is True
    mock_auto.assert_called_once()
    assert res["auto_reconcile"]["reconciled_count"] == 1


def test_import_rejects_unsupported_extension_and_corrupt_xlsx():
    with pytest.raises(ValueError, match="Định dạng file không hỗ trợ"):
        bank_reconciliation.import_bank_statement_file("statement.pdf", b"%PDF-1.4")

    with pytest.raises(ValueError, match="Không thể đọc file Excel"):
        bank_reconciliation.import_bank_statement_file("broken.xlsx", b"not-a-valid-zip-xlsx")


def test_upload_statement_api_and_sample_template_endpoint():
    client = TestClient(app)

    # 1. Sample Excel template download works and is a valid .xlsx
    tpl_res = client.get("/api/bank-reconciliation/sample-template.xlsx")
    assert tpl_res.status_code == 200
    assert "spreadsheetml" in tpl_res.headers["content-type"]
    parsed_sample = bank_reconciliation.parse_bank_statement_xlsx(tpl_res.content)
    assert len(parsed_sample) >= 1

    # 2. Upload .xlsx with auto_reconcile=true through FastAPI endpoint
    with patch("app.routers.bank_recon.import_bank_statement_file") as mock_import:
        mock_import.return_value = {
            "source_file": "vcb.xlsx",
            "file_type": "xlsx",
            "created_count": 2,
            "skipped_count": 0,
            "error_count": 0,
            "auto_reconcile": {"reconciled_count": 1, "held_for_review_count": 1},
        }
        up_res = client.post(
            "/api/bank-reconciliation/upload-statement?auto_reconcile=true",
            files={"file": ("vcb.xlsx", tpl_res.content, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
    assert up_res.status_code == 200
    body = up_res.json()
    assert body["file_type"] == "xlsx"
    assert body["auto_reconcile"]["reconciled_count"] == 1
    mock_import.assert_called_once()
    assert mock_import.call_args.kwargs["auto_reconcile"] is True


def test_parse_xlsx_auto_detects_header_after_bank_banner_rows_and_vn_amounts():
    wb = Workbook()
    ws = wb.active
    ws.append(["NGAN HANG TMCP NGOAI THUONG VIET NAM - VIETCOMBANK"])
    ws.append(["SAO KE TAI KHOAN DOANH NGHIEP"])
    ws.append(["So tai khoan:", "0011004567890"])
    ws.append([None, None])
    ws.append(["Ngày GD", "Số tham chiếu", "Diễn giải", "Phát sinh có", "Phát sinh nợ", "Loại tiền"])
    ws.append(["09/12/2026", "VCB-BANNER-001", "AN PHAT TT ACC-SINV-2026-00004", "45.000.000,50 VND", "", "VND"])
    ws.append(["10/12/2026", "VCB-BANNER-002", "VIETCLOUD ACC-PINV-2026-00001", "", "28.000.000 đ", "VND"])
    buf = io.BytesIO()
    wb.save(buf)
    wb.close()

    parsed = bank_reconciliation.parse_bank_statement_xlsx(buf.getvalue())
    assert len(parsed) == 2
    assert parsed[0]["reference_number"] == "VCB-BANNER-001"
    assert bank_reconciliation._coerce_amount(parsed[0]["deposit"]) == 45_000_000.5
    assert bank_reconciliation._coerce_amount(parsed[1]["withdrawal"]) == 28_000_000.0


def test_upload_statement_rejects_oversized_file():
    client = TestClient(app)
    oversized = b"x" * (bank_reconciliation.MAX_STATEMENT_FILE_BYTES + 10)
    res = client.post(
        "/api/bank-reconciliation/upload-statement",
        files={"file": ("huge.csv", oversized, "text/csv")},
    )
    assert res.status_code == 413


def test_scoped_auto_reconcile_only_processes_newly_imported_txs():
    txs = [
        {
            "name": "BT-OLD",
            "reference_number": "OLD-1",
            "unallocated_amount": 10_000_000,
            "best_match": {
                "auto_submit_eligible": True,
                "invoice_doctype": "Sales Invoice",
                "invoice_name": "INV-OLD",
                "outstanding_amount": 10_000_000,
                "allocated_amount": 10_000_000,
                "matched_rule": "VCB-Exact-AR-Invoice",
                "confidence": 95,
            },
        },
        {
            "name": "BT-NEW",
            "reference_number": "NEW-1",
            "unallocated_amount": 45_000_000,
            "best_match": {
                "auto_submit_eligible": True,
                "invoice_doctype": "Sales Invoice",
                "invoice_name": "INV-NEW",
                "outstanding_amount": 45_000_000,
                "allocated_amount": 45_000_000,
                "matched_rule": "VCB-Exact-AR-Invoice",
                "confidence": 95,
            },
        },
    ]
    with (
        patch.object(bank_reconciliation, "list_bank_transactions_with_matches", return_value=txs),
        patch.object(
            bank_reconciliation,
            "confirm_reconciliation",
            return_value={"bank_transaction": "BT-NEW", "payment_entry": "PE-NEW", "remaining_invoice_outstanding": 0.0},
        ) as mock_confirm,
    ):
        res = bank_reconciliation.auto_reconcile_by_rules(only_tx_names={"BT-NEW"})

    assert res["reconciled_count"] == 1
    assert mock_confirm.call_count == 1
    assert mock_confirm.call_args.kwargs["bank_transaction_name"] == "BT-NEW"
