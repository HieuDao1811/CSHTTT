"""
Unit & API tests for Feature 2:
- Real-time Bank Webhook normalization (Standard, SePay, and Casso batch formats)
- Idempotency (skipping duplicate transaction references on webhook retry)
- Webhook secret authentication (`X-Webhook-Secret` and `Authorization: Apikey <secret>`)
- Automatic reconciliation immediately after webhook ingestion
"""

from pathlib import Path
import sys
from unittest.mock import patch

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.config import settings
from app.main import app
from app.services import bank_reconciliation


def test_normalize_webhook_supports_standard_sepay_and_casso():
    std = bank_reconciliation.normalize_webhook_transaction({
        "reference_number": "VCB-STD-001",
        "date": "2026-12-10",
        "amount": 45000000,
        "direction": "IN",
        "description": "AN PHAT TT ACC-SINV-2026-00004",
    })
    assert std["reference_number"] == "VCB-STD-001"
    assert std["deposit"] == 45000000.0
    assert std["withdrawal"] == 0.0

    sepay = bank_reconciliation.normalize_webhook_transaction({
        "referenceCode": "SEPAY-991",
        "transactionDate": "2026-12-10 08:15:00",
        "transferType": "out",
        "transferAmount": 28000000,
        "content": "TT NCC VIETCLOUD ACC-PINV-2026-00001",
    })
    assert sepay["reference_number"] == "SEPAY-991"
    assert sepay["date"] == "2026-12-10"
    assert sepay["deposit"] == 0.0
    assert sepay["withdrawal"] == 28000000.0

    casso = bank_reconciliation.normalize_webhook_transaction({
        "tid": "CASSO-772",
        "when": "2026-12-10 10:00:00",
        "amount": 55000000,
        "description": "HOANG LONG CK CONG NO",
    })
    assert casso["reference_number"] == "CASSO-772"
    assert casso["deposit"] == 55000000.0
    assert casso["withdrawal"] == 0.0


def test_ingest_casso_batch_webhook_with_idempotency_and_auto_reconcile():
    payload = {
        "source": "casso_vcb",
        "data": [
            {"tid": "CASSO-NEW-1", "when": "2026-12-10 09:00:00", "amount": 45000000, "description": "TT ACC-SINV-2026-00004"},
            {"tid": "CASSO-DUP-1", "when": "2026-12-10 09:05:00", "amount": 10000000, "description": "RETRY"},
        ],
    }
    created_docs = []

    def fake_create(doctype, data, submit=False):
        created_docs.append(data)
        return {"name": f"ACC-BTN-{len(created_docs):04d}"}

    fake_auto = {"reconciled_count": 1, "held_for_review_count": 0, "reconciled": [], "held_for_review": []}

    with (
        patch.object(bank_reconciliation, "_get_default_bank_account", return_value="Vietcombank VND - VTS"),
        patch.object(bank_reconciliation.erp, "get_all", return_value=[{"name": "OLD", "reference_number": "CASSO-DUP-1"}]),
        patch.object(bank_reconciliation.erp, "create_doc", side_effect=fake_create),
        patch.object(bank_reconciliation, "auto_reconcile_by_rules", return_value=fake_auto) as mock_auto,
    ):
        res = bank_reconciliation.ingest_bank_webhook_payload(payload)

    assert res["source"] == "casso_vcb"
    assert res["received_count"] == 2
    assert res["created_count"] == 1
    assert res["skipped_count"] == 1
    assert created_docs[0]["reference_number"] == "CASSO-NEW-1"
    mock_auto.assert_called_once()
    assert res["auto_reconcile"]["reconciled_count"] == 1


def test_webhook_endpoint_secret_auth_and_bypass_admin_middleware():
    client = TestClient(app)
    orig_secret = settings.bank_webhook_secret
    orig_api_token = settings.api_auth_token
    try:
        settings.bank_webhook_secret = "super-secret-wh-key"
        settings.api_auth_token = "different-admin-token"

        sample_body = {
            "referenceCode": "SEPAY-AUTH-1",
            "transferType": "in",
            "transferAmount": 12000000,
            "content": "TT ACC-SINV-2026-00004",
        }

        # Missing secret -> 401
        r_missing = client.post("/api/bank-reconciliation/webhook", json=sample_body)
        assert r_missing.status_code == 401

        # Wrong secret -> 401
        r_wrong = client.post(
            "/api/bank-reconciliation/webhook",
            json=sample_body,
            headers={"X-Webhook-Secret": "wrong-key"},
        )
        assert r_wrong.status_code == 401

        # Valid secret via Authorization: Apikey <secret> (SePay style) -> 200
        with patch("app.routers.bank_recon.ingest_bank_webhook_payload") as mock_ingest:
            mock_ingest.return_value = {"source": "sepay", "created_count": 1, "skipped_count": 0}
            r_ok = client.post(
                "/api/bank-reconciliation/webhook",
                json=sample_body,
                headers={"Authorization": "Apikey super-secret-wh-key"},
            )
        assert r_ok.status_code == 200
        assert r_ok.json()["created_count"] == 1
    finally:
        settings.bank_webhook_secret = orig_secret
        settings.api_auth_token = orig_api_token


def test_webhook_blocked_when_secret_missing_in_hardened_mode():
    client = TestClient(app)
    orig_secret = settings.bank_webhook_secret
    orig_demo = settings.demo_mode
    orig_api_token = settings.api_auth_token
    sample_body = {
        "reference_number": "VCB-UNAUTH-1",
        "amount": 5000000,
        "direction": "IN",
        "description": "TT ACC-SINV-2026-00004",
    }
    try:
        # Case 1: DEMO_MODE=False without BANK_WEBHOOK_SECRET -> 401
        settings.bank_webhook_secret = ""
        settings.demo_mode = False
        settings.api_auth_token = ""
        r1 = client.post("/api/bank-reconciliation/webhook", json=sample_body)
        assert r1.status_code == 401

        # Case 2: API_AUTH_TOKEN set without BANK_WEBHOOK_SECRET -> 401
        settings.demo_mode = True
        settings.api_auth_token = "admin-token"
        r2 = client.post("/api/bank-reconciliation/webhook", json=sample_body)
        assert r2.status_code == 401
    finally:
        settings.bank_webhook_secret = orig_secret
        settings.demo_mode = orig_demo
        settings.api_auth_token = orig_api_token
