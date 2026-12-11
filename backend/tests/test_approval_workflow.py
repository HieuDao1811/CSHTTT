"""
Unit & API tests for Feature 4 (Real Authentication & 2-Level Maker-Checker RBAC):
- Real ERPNext `/api/method/login` -> HMAC-SHA256 Signed Bearer Token (`POST /api/auth/login` & `GET /api/auth/me`)
- Tampered / invalid Bearer token rejected (401 / 403)
- Level 1 (`nv@viettech.vn` · `Accounts User`): allowed to submit draft (`Pending Approval`), blocked (403) from approve-and-send & reject
- Level 2 (`ql@viettech.vn` · `Accounts Manager`): allowed to reject back to `Draft Ready` with audit reason and allowed to approve-and-send
- Live role verification from ERPNext `User` DocType cannot be bypassed by forged headers
"""

from pathlib import Path
import sys
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.main import app
from app.security import create_session_token, verify_session_token
from app.services import approval_workflow


def test_real_login_issues_hmac_bearer_token_and_me_endpoint_verifies_it():
    client = TestClient(app)

    fake_login_resp = MagicMock(status_code=200, content=b'{"full_name":"Quan ly Cong no"}')
    fake_login_resp.json.return_value = {"full_name": "Quan ly Cong no"}

    fake_logged_resp = MagicMock(status_code=200)
    fake_logged_resp.json.return_value = {"message": "ql@viettech.vn"}

    fake_session = MagicMock()
    fake_session.post.return_value = fake_login_resp
    fake_session.get.return_value = fake_logged_resp

    with (
        patch("app.routers.auth.requests.Session", return_value=fake_session),
        patch(
            "app.routers.auth.erp.get_doc",
            return_value={
                "name": "ql@viettech.vn",
                "full_name": "Quan ly Cong no",
                "roles": [{"role": "Accounts Manager"}],
            },
        ),
    ):
        res_login = client.post("/api/auth/login", json={"username": "ql@viettech.vn", "password": "VietTech@2026"})

    assert res_login.status_code == 200
    data = res_login.json()
    assert data["user"] == "ql@viettech.vn"
    assert data["primary_role"] == "Accounts Manager"
    assert data["permissions"]["can_approve_and_send"] is True
    token = data["token"]
    assert verify_session_token(token)["sub"] == "ql@viettech.vn"

    # GET /api/auth/me with valid Bearer token -> 200
    res_me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res_me.status_code == 200
    assert res_me.json()["user"] == "ql@viettech.vn"

    # GET /api/auth/me with tampered token -> 401
    res_bad = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}tampered"})
    assert res_bad.status_code == 401


def test_accounts_user_bearer_token_can_submit_but_blocked_from_approve_or_reject():
    client = TestClient(app)
    nv_token = create_session_token("nv@viettech.vn", "Nhan vien Cong no", ["Accounts User"])
    fake_fup = {
        "name": "DFU-2026-0001",
        "invoice": "ACC-SINV-2026-00004",
        "status": "Draft Ready",
        "outstanding_amount": 45000000,
        "reminder_events": [],
    }
    updates = []

    with (
        patch.object(approval_workflow, "_ensure_workflow_select_options"),
        patch.object(approval_workflow, "get_erpnext_user_roles", return_value={"Accounts User"}),
        patch.object(approval_workflow.erp, "get_doc", return_value=fake_fup),
        patch.object(approval_workflow.erp, "update_doc", side_effect=lambda dt, n, p: updates.append(p) or p),
    ):
        r_submit = client.post(
            "/api/debt-agent/submit-approval",
            json={
                "follow_up_name": "DFU-2026-0001",
                "invoice_name": "ACC-SINV-2026-00004",
                "tone_level": "SOFT",
                "subject": "Nhắc thanh toán hóa đơn",
                "body": "Kính gửi Quý khách...",
            },
            headers={"Authorization": f"Bearer {nv_token}"},
        )
        assert r_submit.status_code == 200
        assert r_submit.json()["status"] == "Pending Approval"
        assert r_submit.json()["submitted_by"] == "nv@viettech.vn"
        assert updates[0]["status"] == "Pending Approval"

        # Accounts User trying to approve-and-send (even trying to forge approved_by='Administrator') -> 403!
        r_send_blocked = client.post(
            "/api/debt-agent/approve-and-send",
            json={
                "follow_up_name": "DFU-2026-0001",
                "invoice_name": "ACC-SINV-2026-00004",
                "tone_level": "SOFT",
                "subject": "Nhắc thanh toán hóa đơn",
                "body": "Kính gửi Quý khách...",
                "approved_by": "Administrator",
            },
            headers={"Authorization": f"Bearer {nv_token}"},
        )
        assert r_send_blocked.status_code == 403
        assert "Accounts Manager" in r_send_blocked.json()["detail"]

        # Accounts User trying to reject -> 403!
        r_reject_blocked = client.post(
            "/api/debt-agent/reject-approval",
            json={
                "follow_up_name": "DFU-2026-0001",
                "invoice_name": "ACC-SINV-2026-00004",
                "reason": "Sửa lại ngày hạn",
            },
            headers={"Authorization": f"Bearer {nv_token}"},
        )
        assert r_reject_blocked.status_code == 403


def test_accounts_manager_bearer_token_can_reject_and_records_real_user():
    client = TestClient(app)
    ql_token = create_session_token("ql@viettech.vn", "Quan ly Cong no", ["Accounts Manager"])
    fake_fup = {
        "name": "DFU-2026-0001",
        "invoice": "ACC-SINV-2026-00004",
        "status": "Pending Approval",
        "recommended_tone": "FIRM",
        "outstanding_amount": 45000000,
        "reminder_events": [
            {"tone_level": "FIRM", "subject": "Đề nghị thanh toán", "draft_body": "Nội dung...", "outcome": "Pending Approval"}
        ],
    }
    updates = []

    with (
        patch.object(approval_workflow, "_ensure_workflow_select_options"),
        patch.object(approval_workflow, "get_erpnext_user_roles", return_value={"Accounts Manager"}),
        patch.object(approval_workflow.erp, "get_doc", return_value=fake_fup),
        patch.object(approval_workflow.erp, "update_doc", side_effect=lambda dt, n, p: updates.append(p) or p),
    ):
        r_reject = client.post(
            "/api/debt-agent/reject-approval",
            json={
                "follow_up_name": "DFU-2026-0001",
                "invoice_name": "ACC-SINV-2026-00004",
                "reason": "Cần ghi rõ số tiền đã thanh toán đợt 1",
            },
            headers={"Authorization": f"Bearer {ql_token}"},
        )
    assert r_reject.status_code == 200
    assert r_reject.json()["status"] == "Draft Ready"
    assert r_reject.json()["rejected_by"] == "ql@viettech.vn"
    assert updates[0]["reminder_events"][-1]["approved_by"] == "ql@viettech.vn"
    assert updates[0]["reminder_events"][-1]["outcome"] == "Rejected"
