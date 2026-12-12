"""
Unit & API tests for localhost completeness & security hardening (Plan 2):
- Manager RBAC enforcement on Policy & System config routes (403 for Accounts User, 200 for Accounts Manager)
- `.env` runtime configuration persistence helper (`persist_env_updates`)
- Outbound SMTP `Reply-To` routing to IMAP mailbox + ERPNext Sales Invoice PDF attachment
- Bank statement archival into Frappe `Private Files` (`is_private=1`)
- Sales Invoice PDF download endpoint & Purchase Invoice (AP) creation endpoint
- Reconciliation Rule deletion endpoint
"""

from pathlib import Path
import sys
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import persist_env_updates, settings
from app.main import app
from app.security import create_session_token
from app.services import bank_reconciliation, email_dispatcher


def test_rbac_blocks_accounts_user_and_allows_accounts_manager_on_policy_and_system_routes():
    client = TestClient(app)
    nv_token = create_session_token("nv@viettech.vn", "Nhân viên Công nợ", ["Accounts User"])
    ql_token = create_session_token("ql@viettech.vn", "Quản lý Công nợ", ["Accounts Manager"])

    def fake_roles(uid: str):
        if uid == "nv@viettech.vn":
            return {"Accounts User"}
        if uid == "ql@viettech.vn":
            return {"Accounts Manager"}
        return set()

    with patch("app.services.approval_workflow.get_erpnext_user_roles", side_effect=fake_roles):
        # Accounts User (Level 1) must be blocked (403) from changing policy/rules/docs/system config
        r1 = client.put(
            "/api/policy/debt-policy",
            json={"reminder_cooldown": 5},
            headers={"Authorization": f"Bearer {nv_token}"},
        )
        assert r1.status_code == 403
        assert "403 RBAC" in r1.json()["detail"]

        r2 = client.delete(
            "/api/policy/reconciliation-rules/VCB-Exact-AR-Invoice",
            headers={"Authorization": f"Bearer {nv_token}"},
        )
        assert r2.status_code == 403

        r3 = client.post(
            "/api/system/config",
            json={"gemini_model": "gemini-4-hydrogen"},
            headers={"Authorization": f"Bearer {nv_token}"},
        )
        assert r3.status_code == 403

        # Accounts Manager (Level 2) is allowed
        with (
            patch("app.routers.policy.delete_reconciliation_rule", return_value={"deleted": True, "rule_name": "TEST-RULE"}),
            patch("app.routers.policy.get_reconciliation_rules", return_value=[]),
        ):
            r4 = client.delete(
                "/api/policy/reconciliation-rules/TEST-RULE",
                headers={"Authorization": f"Bearer {ql_token}"},
            )
            assert r4.status_code == 200
            assert r4.json()["deleted"] is True


def test_persist_env_updates_preserves_comments_and_updates_keys_cleanly(tmp_path: Path):
    env_file = tmp_path / ".env"
    env_file.write_text(
        "# VietTech config\n"
        "SMTP_HOST=localhost\n"
        "SMTP_PORT=1025\n"
        "COMPANY_NAME=VietTech\n",
        encoding="utf-8",
    )
    ok = persist_env_updates(
        {
            "SMTP_HOST": "smtp.gmail.com",
            "SMTP_PORT": 587,
            "SMTP_USE_TLS": True,
            "IMAP_USER": "congno.viettech@gmail.com",
            "SMTP_FROM_NAME": "Phòng Kế toán VietTech",
        },
        env_path=env_file,
    )
    assert ok is True
    written = env_file.read_text(encoding="utf-8")
    assert "# VietTech config" in written
    assert "COMPANY_NAME=VietTech" in written
    assert "SMTP_HOST=smtp.gmail.com" in written
    assert "SMTP_PORT=587" in written
    assert "SMTP_USE_TLS=true" in written
    assert "IMAP_USER=congno.viettech@gmail.com" in written
    assert 'SMTP_FROM_NAME="Phòng Kế toán VietTech"' in written


def test_email_dispatcher_sets_reply_to_and_attaches_erpnext_invoice_pdf():
    orig_imap_user = settings.imap_user
    captured_raw = []

    class DummySMTP:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def sendmail(self, sender, recipients, msg_str):
            captured_raw.append(msg_str)

    fake_inv = {"name": "ACC-SINV-2026-00004", "customer": "Cty An Phát", "outstanding_amount": 35000000}
    fake_fup = {"name": "DFU-2026-0004", "status": "Pending Approval", "reminder_events": []}
    fake_pdf = b"%PDF-1.4\n%ERPNext Sample Invoice PDF\n%%EOF"

    def fake_get_doc(dt: str, name: str):
        if dt == "User":
            return {"name": name, "roles": [{"role": "Accounts Manager"}]}
        if dt == "Sales Invoice":
            return fake_inv
        return fake_fup

    try:
        settings.imap_user = "congno.viettech@gmail.com"
        with (
            patch.object(email_dispatcher.erp, "get_doc", side_effect=fake_get_doc),
            patch.object(email_dispatcher.erp, "download_pdf", return_value=fake_pdf),
            patch.object(email_dispatcher, "get_debt_policy", return_value={"reminder_cooldown": 0}),
            patch.object(email_dispatcher, "get_customer_emails", return_value={"Cty An Phát": "ketoan@anphat.vn"}),
            patch.object(email_dispatcher, "_open_smtp_connection", return_value=DummySMTP()),
            patch.object(email_dispatcher, "_persist_events_safely"),
        ):
            res = email_dispatcher.approve_and_send_reminder(
                follow_up_name="DFU-2026-0004",
                invoice_name="ACC-SINV-2026-00004",
                tone_level="SOFT",
                subject="Nhắc thanh toán ACC-SINV-2026-00004",
                body="Kính gửi Quý khách hàng...",
                approved_by="ql@viettech.vn",
                verified_roles={"Accounts Manager"},
                force_new_send_key=True,
            )
        assert res["sent"] is True
        assert res["pdf_attached"] is True
        assert len(captured_raw) == 1
        assert "Reply-To: congno.viettech@gmail.com" in captured_raw[0]
        assert 'filename="ACC-SINV-2026-00004.pdf"' in captured_raw[0]
    finally:
        settings.imap_user = orig_imap_user


def test_bank_statement_upload_archives_original_file_to_frappe_private_files():
    csv_bytes = (
        "date,reference_number,description,deposit,withdrawal,currency\n"
        "2026-12-12,VCB-PRIV-001,AN PHAT TT ACC-SINV-2026-00004,10000000,0,VND\n"
    ).encode("utf-8")

    fake_upload = {
        "name": "FILE-0009",
        "file_name": "saoke_thang12.csv",
        "file_url": "/private/files/saoke_thang12.csv",
        "is_private": 1,
    }
    with (
        patch.object(
            bank_reconciliation,
            "import_bank_statement_csv",
            return_value={"created_count": 1, "skipped_count": 0, "error_count": 0, "created": []},
        ),
        patch.object(bank_reconciliation.erp, "upload_private_file", return_value=fake_upload) as mock_up,
    ):
        res = bank_reconciliation.import_bank_statement_file("saoke_thang12.csv", csv_bytes)

    assert res["file_type"] == "csv"
    assert res["private_file"]["file_url"] == "/private/files/saoke_thang12.csv"
    assert res["private_file"]["is_private"] == 1
    mock_up.assert_called_once()


def test_sales_invoice_pdf_and_create_purchase_invoice_endpoints():
    client = TestClient(app)

    with patch("app.routers.invoices.erp.download_pdf", return_value=b"%PDF-1.4\nTEST\n%%EOF"):
        r_pdf = client.get("/api/invoices/sales/ACC-SINV-2026-00004/pdf")
    assert r_pdf.status_code == 200
    assert r_pdf.headers["content-type"] == "application/pdf"
    assert r_pdf.content.startswith(b"%PDF")

    fake_ap = {
        "name": "ACC-PINV-2026-00009",
        "supplier": "VietCloud Infrastructure JSC",
        "grand_total": 25000000,
        "outstanding_amount": 25000000,
        "due_date": "2026-12-27",
        "erpnext_url": "http://localhost:8080/app/purchase-invoice/ACC-PINV-2026-00009",
    }
    with patch("app.routers.invoices.create_purchase_invoice", return_value=fake_ap):
        r_ap = client.post(
            "/api/invoices/purchase",
            json={
                "supplier": "VietCloud Infrastructure JSC",
                "item_code": "INFRA-SRV",
                "rate": 25000000,
                "due_days": 15,
            },
        )
    assert r_ap.status_code == 200
    assert r_ap.json()["name"] == "ACC-PINV-2026-00009"
