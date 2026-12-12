"""
Unit & API tests for Feature 5:
- 5a: Real IMAP Inbound Email Reply Sync (classification, date/ref extraction,
      Frappe Communication linking, Debt Follow Up guardrail update, idempotency, unconfigured guard)
- 5b: Dynamic Policy RAG backed by ERPNext Custom DocType `Debt Policy Document`
      (customer-scoped contract isolation, .txt/.md upload validation, CRUD API endpoints)
"""

from pathlib import Path
import sys
from unittest.mock import patch

from fastapi.testclient import TestClient
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import settings
from app.main import app
from app.services import imap_inbox, policy_rag, scheduler_service


def test_classify_customer_email_replies_vietnamese_intents():
    r_dispute = imap_inbox.classify_customer_reply(
        "Re: Nhắc thanh toán ACC-SINV-2026-00008",
        "Chúng tôi khiếu nại hóa đơn này do chưa nghiệm thu xong hạng mục thiết bị.",
    )
    assert r_dispute["invoice_name"] == "ACC-SINV-2026-00008"
    assert r_dispute["intent"] == "dispute"

    r_paid = imap_inbox.classify_customer_reply(
        "Re: Đề nghị thanh toán ACC-SINV-2026-00004",
        "Bên mình vừa chuyển khoản đủ hôm nay, mã giao dịch VCBFT2612128899 nhé.",
    )
    assert r_paid["invoice_name"] == "ACC-SINV-2026-00004"
    assert r_paid["intent"] == "claim_payment"
    assert r_paid["transfer_ref"] == "VCBFT2612128899"

    r_promise = imap_inbox.classify_customer_reply(
        "Re: Thông báo công nợ ACC-SINV-2026-00006",
        "Công ty cam kết sẽ thanh toán toàn bộ vào ngày 25/12/2026.",
    )
    assert r_promise["invoice_name"] == "ACC-SINV-2026-00006"
    assert r_promise["intent"] == "promise"
    assert r_promise["promise_date"] == "2026-12-25"


def test_process_inbound_imap_message_creates_communication_and_is_idempotent():
    fake_fup = {
        "name": "DFU-2026-0004",
        "invoice": "ACC-SINV-2026-00004",
        "status": "Open",
        "recommended_tone": "SOFT",
        "outstanding_amount": 45000000,
        "reminder_events": [],
    }
    created_comms = []
    updated_fups = []

    def fake_create_doc(dt, payload, submit=False):
        created_comms.append((dt, payload))
        return {"name": "COMM-0001"}

    def fake_update_doc(dt, name, payload):
        updated_fups.append((dt, name, payload))
        fake_fup["reminder_events"] = payload.get("reminder_events", fake_fup["reminder_events"])
        return fake_fup

    with (
        patch.object(imap_inbox.erp, "get_list", return_value=[{"name": "DFU-2026-0004"}]),
        patch.object(imap_inbox.erp, "get_doc", return_value=fake_fup),
        patch.object(imap_inbox.erp, "create_doc", side_effect=fake_create_doc),
        patch.object(imap_inbox.erp, "update_doc", side_effect=fake_update_doc),
    ):
        res1 = imap_inbox.process_inbound_email_message(
            message_id="<msg-101@anphat.vn>",
            sender="ketoan@anphat.vn",
            subject="Re: Nhắc thanh toán ACC-SINV-2026-00004",
            body="Bên em hẹn thanh toán vào ngày 20/12/2026 nhé.",
        )
        assert res1["processed"] is True
        assert res1["intent"] == "promise"
        assert res1["promise_date"] == "2026-12-20"
        assert res1["communication"] == "COMM-0001"
        assert created_comms[0][0] == "Communication"
        assert created_comms[0][1]["reference_doctype"] == "Debt Follow Up"
        assert updated_fups[0][2]["status"] == "Promised"
        assert updated_fups[0][2]["promise_date"] == "2026-12-20"
        assert updated_fups[0][2]["reminder_events"][-1]["outcome"] == "Replied"

        # Second time with same Message-ID -> idempotently skipped!
        res2 = imap_inbox.process_inbound_email_message(
            message_id="<msg-101@anphat.vn>",
            sender="ketoan@anphat.vn",
            subject="Re: Nhắc thanh toán ACC-SINV-2026-00004",
            body="Bên em hẹn thanh toán vào ngày 20/12/2026 nhé.",
        )
        assert res2["processed"] is False
        assert res2["skipped_reason"] == "duplicate_message_id"


def test_imap_sync_requires_real_credentials_and_api_returns_400_when_unconfigured():
    client = TestClient(app)
    orig_host, orig_user, orig_pwd = settings.imap_host, settings.imap_user, settings.imap_password
    try:
        settings.imap_host = ""
        settings.imap_user = ""
        settings.imap_password = ""
        res = client.post("/api/system/imap/sync")
        assert res.status_code == 400
        assert "Chưa cấu hình hộp thư IMAP thật" in res.json()["detail"]
    finally:
        settings.imap_host = orig_host
        settings.imap_user = orig_user
        settings.imap_password = orig_pwd


def test_dynamic_rag_isolates_customer_specific_contracts_and_ranks_correctly():
    dynamic_docs = [
        {
            "doc_code": "HD-ANPHAT-01",
            "title": "Hợp đồng riêng An Phát",
            "category": "contract",
            "enabled": 1,
            "customer": "Cty CP Công nghệ An Phát",
            "tones": ["SOFT", "FIRM"],
            "keywords": ["an phat", "uu dai"],
            "excerpt": "Điều khoản riêng dành cho An Phát.",
        },
        {
            "doc_code": "HD-DAINAM-01",
            "title": "Hợp đồng riêng Đại Nam",
            "category": "contract",
            "enabled": 1,
            "customer": "Cty CP Xây dựng Đại Nam",
            "tones": ["SOFT", "FIRM"],
            "keywords": ["dai nam"],
            "excerpt": "Điều khoản riêng dành cho Đại Nam.",
        },
        {
            "doc_code": "CS-GENERAL-01",
            "title": "Chính sách chung SOFT",
            "category": "policy",
            "enabled": 1,
            "customer": "",
            "tones": ["SOFT"],
            "keywords": ["soft"],
            "excerpt": "Chính sách nhắc nhẹ chung.",
        },
    ]

    cites = policy_rag.retrieve_policy_citations(
        customer="Cty CP Công nghệ An Phát",
        tone_level="SOFT",
        overdue_days=5,
        documents=dynamic_docs,
    )
    ids = [c["doc_id"] for c in cites]
    assert ids[0] == "HD-ANPHAT-01"
    assert "CS-GENERAL-01" in ids
    assert "HD-DAINAM-01" not in ids  # Must never leak another customer's private contract!


def test_policy_document_file_upload_validation_and_crud_endpoints():
    client = TestClient(app)

    # Reject unsupported file type (.pdf)
    with pytest.raises(ValueError, match=".txt hoặc .md"):
        policy_rag.import_policy_document_from_file(
            filename="contract.pdf",
            raw_bytes=b"%PDF-1.4",
            doc_code="HD-TEST",
            title="Test",
        )

    # Valid .md upload through FastAPI endpoint
    fake_doc = {
        "doc_code": "HD-NEW-2026",
        "doc_id": "HD-NEW-2026",
        "title": "Phụ lục Hợp đồng Mới",
        "category": "contract",
        "enabled": 1,
        "tones": ["FIRM"],
        "excerpt": "Điều khoản phạt chậm trả 0.03%/ngày.",
    }
    with (
        patch("app.routers.policy.import_policy_document_from_file", return_value=fake_doc) as mock_imp,
        patch("app.routers.policy.list_policy_documents", return_value=[fake_doc]),
    ):
        r_up = client.post(
            "/api/policy/documents/upload",
            data={
                "doc_code": "HD-NEW-2026",
                "title": "Phụ lục Hợp đồng Mới",
                "category": "contract",
                "tones": "FIRM",
            },
            files={"file": ("phuluc.md", "Điều khoản phạt chậm trả 0.03%/ngày.".encode("utf-8"), "text/markdown")},
        )
    assert r_up.status_code == 200
    assert r_up.json()["document"]["doc_code"] == "HD-NEW-2026"
    mock_imp.assert_called_once()


def test_imap_background_poll_scheduler_lifecycle_and_hot_reload():
    client = TestClient(app)
    orig_host = settings.imap_host
    orig_user = settings.imap_user
    orig_pwd = settings.imap_password
    orig_poll = settings.imap_poll_interval_minutes
    was_running = bool(scheduler_service.scheduler.running)
    try:
        if not was_running:
            scheduler_service._ensure_scheduler_running()

        # 1. Unconfigured IMAP -> must NOT register background poll job even when interval > 0
        settings.imap_host = ""
        settings.imap_user = ""
        settings.imap_password = ""
        scheduler_service.configure_imap_poll_scheduler(2)
        st0 = scheduler_service.get_scheduler_status()
        assert st0["imap_poll_active"] is False
        assert st0["next_imap_poll_at"] is None

        # 2. Saving real IMAP settings + interval via /api/system/config activates background polling immediately
        with (
            patch("app.routers.system.erp.ping", return_value=True),
            patch("app.routers.system.requests.get", side_effect=RuntimeError("offline-test")),
        ):
            r_on = client.post(
                "/api/system/config",
                json={
                    "imap_host": "imap.gmail.com",
                    "imap_port": 993,
                    "imap_user": "congno.viettech@gmail.com",
                    "imap_password": "abcd efgh ijkl mnop",
                    "imap_poll_interval_minutes": 3,
                },
            )
            assert r_on.status_code == 200
            body_on = r_on.json()
            assert body_on["imap"]["configured"] is True
            assert body_on["imap"]["poll_interval_minutes"] == 3
            assert body_on["scheduler"]["imap_poll_active"] is True
            assert body_on["scheduler"]["imap_poll_minutes"] == 3
            assert body_on["scheduler"]["next_imap_poll_at"] is not None

            # 3. Setting interval = 0 disables background polling cleanly
            r_off = client.post(
                "/api/system/config",
                json={"imap_poll_interval_minutes": 0},
            )
            assert r_off.status_code == 200
            body_off = r_off.json()
            assert body_off["scheduler"]["imap_poll_active"] is False
            assert body_off["scheduler"]["next_imap_poll_at"] is None
    finally:
        settings.imap_host = orig_host
        settings.imap_user = orig_user
        settings.imap_password = orig_pwd
        settings.imap_poll_interval_minutes = orig_poll
        scheduler_service.configure_imap_poll_scheduler(orig_poll)
        if not was_running:
            scheduler_service.shutdown_scheduler()


def test_imap_sync_overlap_lock_skips_when_busy():
    orig_host, orig_user, orig_pwd = settings.imap_host, settings.imap_user, settings.imap_password
    acquired = imap_inbox._IMAP_SYNC_LOCK.acquire(blocking=False)
    assert acquired is True
    try:
        settings.imap_host = "imap.gmail.com"
        settings.imap_user = "congno.viettech@gmail.com"
        settings.imap_password = "dummy-app-password"
        res = imap_inbox.sync_imap_replies(limit=10, trigger="background_poll")
        assert res["skipped_busy"] is True
        assert res["processed_count"] == 0
    finally:
        imap_inbox._IMAP_SYNC_LOCK.release()
        settings.imap_host = orig_host
        settings.imap_user = orig_user
        settings.imap_password = orig_pwd


def test_list_policy_documents_reads_live_erpnext_without_invalid_limit_kwarg():
    fake_rows = [
        {
            "name": "CS-LIVE-01",
            "doc_code": "CS-LIVE-01",
            "title": "Chính sách Live từ ERPNext",
            "category": "policy",
            "enabled": 1,
            "customer": "",
            "tones": "SOFT,FIRM",
            "keywords": "live",
            "excerpt": "Điều khoản đọc trực tiếp từ MariaDB ERPNext.",
        }
    ]
    with patch.object(policy_rag.erp, "get_all", return_value=fake_rows) as mock_get_all:
        docs = policy_rag.list_policy_documents(include_disabled=False)
    assert len(docs) == 1
    assert docs[0]["source"] == "ERPNext DocType (Debt Policy Document)"
    # Ensure invalid `limit` kwarg is never passed to erp.get_all()
    assert "limit" not in mock_get_all.call_args.kwargs


def test_rag_content_tfidf_retrieves_uploaded_clause_even_without_manual_keywords():
    docs = [
        {
            "doc_code": "HD-UPLOAD-NO-KW",
            "title": "Phụ lục gia hạn thanh toán thiết bị y tế",
            "category": "policy",
            "enabled": 1,
            "customer": "",
            "tones": ["FIRM"],
            "keywords": [],
            "excerpt": "Khách hàng mua thiết bị y tế được áp dụng chiết khấu thanh toán sớm 2% khi chuyển khoản trong 7 ngày.",
        },
        {
            "doc_code": "CS-GENERIC",
            "title": "Chính sách chung",
            "category": "policy",
            "enabled": 1,
            "customer": "",
            "tones": ["FIRM"],
            "keywords": [],
            "excerpt": "Quy định nhắc nợ chuẩn định kỳ.",
        },
    ]
    cites = policy_rag.retrieve_policy_citations(
        customer="Cty Thiết bị Y tế Tâm Đức",
        tone_level="FIRM",
        overdue_days=20,
        documents=docs,
        custom_note="Đề xuất chiết khấu thanh toán sớm thiết bị y tế",
    )
    assert cites[0]["doc_id"] == "HD-UPLOAD-NO-KW"


def test_hallucination_guard_blocks_foreign_invoice_code_leak():
    from app.services.ai_agent import _verify_llm_output_grounding

    ctx = {"invoice_name": "ACC-SINV-2026-00004", "outstanding_amount": 35000000}
    ok_good, _ = _verify_llm_output_grounding(
        "Nhắc thanh toán ACC-SINV-2026-00004",
        "Số dư cần thanh toán là 35.000.000 VND cho hóa đơn ACC-SINV-2026-00004.",
        ctx,
    )
    assert ok_good is True

    ok_leak, reason = _verify_llm_output_grounding(
        "Nhắc thanh toán ACC-SINV-2026-00004",
        "Số dư 35.000.000 VND. Ngoài ra hóa đơn ACC-SINV-2026-99999 cũng quá hạn.",
        ctx,
    )
    assert ok_leak is False
    assert "ACC-SINV-2026-99999" in reason
