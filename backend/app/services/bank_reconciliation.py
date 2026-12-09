"""
Automated Bank Reconciliation Service (ERPNext Accounting Module)
Follows 02-doctype.svg strictly:
  Bank Transaction (ERPNext) -> Auto-matching proposals -> Human confirmation
  -> Creates Payment Entry (Payment Entry Reference -> Sales/Purchase Invoice)
  -> Links Bank Transaction Payments child row to Payment Entry.
"""

from __future__ import annotations

import csv
import io
import logging
import re
import unicodedata
from pathlib import Path
from typing import Any, Dict, List, Optional

from ..config import ROOT_DIR, settings
from ..erp_client import erp
from .financials import get_company_bank_info, get_purchase_invoices, get_sales_invoices, record_payment_entry
from .policy_config import get_reconciliation_rules

logger = logging.getLogger(__name__)


def _normalize(text: str) -> str:
    if not text:
        return ""
    text = unicodedata.normalize("NFD", text)
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = text.replace("đ", "d").replace("Đ", "D")
    return re.sub(r"[^A-Z0-9 ]+", " ", text.upper()).strip()


def _get_default_bank_account() -> str:
    return get_company_bank_info()["bank_account_name"]


def import_bank_statement_csv(csv_content: str) -> Dict[str, Any]:
    bank_account = _get_default_bank_account()
    existing = erp.get_all("Bank Transaction", fields=["name", "reference_number"])
    existing_refs = {b.get("reference_number") for b in existing if b.get("reference_number")}

    reader = csv.DictReader(io.StringIO(csv_content.strip()))
    created: List[str] = []
    skipped: List[str] = []
    errors: List[str] = []

    for row_idx, row in enumerate(reader, start=2):
        ref = (row.get("reference_number") or "").strip()
        if not ref:
            errors.append(f"Dòng {row_idx}: thiếu reference_number")
            continue
        if ref in existing_refs:
            skipped.append(ref)
            continue
        try:
            deposit = float(row.get("deposit") or 0)
            withdrawal = float(row.get("withdrawal") or 0)
        except ValueError:
            errors.append(f"Dòng {row_idx} ({ref}): số tiền deposit/withdrawal không hợp lệ")
            continue
        if deposit < 0 or withdrawal < 0 or (deposit > 0 and withdrawal > 0) or (deposit == 0 and withdrawal == 0):
            errors.append(f"Dòng {row_idx} ({ref}): deposit/withdrawal phải không âm và chỉ một chiều > 0")
            continue
        tx_date = (row.get("date") or "").strip()
        if not tx_date:
            errors.append(f"Dòng {row_idx} ({ref}): thiếu ngày giao dịch (date)")
            continue
        doc = erp.create_doc(
            "Bank Transaction",
            {
                "date": tx_date,
                "bank_account": bank_account,
                "company": settings.company_name,
                "currency": (row.get("currency") or settings.default_currency).strip(),
                "deposit": deposit,
                "withdrawal": withdrawal,
                "description": (row.get("description") or "").strip(),
                "reference_number": ref,
            },
            submit=True,
        )
        created.append(doc["name"])
        existing_refs.add(ref)

    return {
        "bank_account": bank_account,
        "created_count": len(created),
        "skipped_count": len(skipped),
        "error_count": len(errors),
        "created": created,
        "skipped_references": skipped,
        "errors": errors,
    }


def load_sample_bank_statement() -> Dict[str, Any]:
    live_csv = ROOT_DIR / "erpnext_setup" / "sample_statements" / "vietcombank_statement_live.csv"
    if not live_csv.exists():
        live_csv = ROOT_DIR / "erpnext_setup" / "sample_statements" / "vietcombank_statement_demo.csv"
    content = live_csv.read_text(encoding="utf-8")
    res = import_bank_statement_csv(content)
    res["source_file"] = live_csv.name
    return res


def _score_candidate(
    tx_desc_raw: str,
    tx_desc_norm: str,
    tx_amount: float,
    inv_name: str,
    party_name: str,
    outstanding: float,
    tolerance: float = 1000.0,
    matched_rule_name: Optional[str] = None,
    rule_min_conf: int = 80,
    rule_auto_submit: bool = False,
) -> Optional[Dict[str, Any]]:
    score = 0
    reasons: List[str] = []

    inv_norm = _normalize(inv_name)
    if inv_norm and inv_norm in tx_desc_norm:
        score += 60
        reasons.append(f"Khớp chính xác mã chứng từ {inv_name} trong nội dung sao kê")

    party_tokens = [
        t for t in _normalize(party_name).split()
        if len(t) >= 3 and t not in {"CTY", "TNHH", "CONG", "TY", "CO", "PHAN", "THUONG", "MAI", "JSC", "LTD"}
    ]
    if party_tokens:
        hits = sum(1 for t in party_tokens if t in tx_desc_norm)
        ratio = hits / len(party_tokens)
        if ratio >= 0.5:
            pts = int(25 * ratio)
            score += pts
            reasons.append(f"Khớp tên đối tác ({hits}/{len(party_tokens)} từ khóa)")

    if outstanding > 0:
        diff = abs(tx_amount - outstanding)
        if diff <= max(1.0, tolerance):
            score += 35
            reasons.append(
                "Khớp chính xác 100% số dư công nợ còn lại"
                if diff <= 1
                else f"Khớp số dư trong ngưỡng sai số cho phép ({tolerance:,.0f} VND)"
            )
            match_type = "EXACT"
        elif tx_amount < outstanding:
            score += 18
            reasons.append("Thanh toán một phần (nhỏ hơn số dư hóa đơn)")
            match_type = "PARTIAL"
        else:
            match_type = "OVERPAY"
    else:
        match_type = "PAID"

    if score < 35:
        return None

    confidence = min(score, 99)
    return {
        "confidence": confidence,
        "match_type": match_type,
        "allocated_amount": min(tx_amount, outstanding),
        "reasons": reasons,
        "matched_rule": matched_rule_name,
        "auto_submit_eligible": bool(rule_auto_submit and confidence >= rule_min_conf and match_type == "EXACT"),
    }


def _find_matching_rule(rules: List[Dict[str, Any]], direction: str, desc_raw: str) -> Optional[Dict[str, Any]]:
    for r in rules:
        if not r.get("enabled"):
            continue
        r_dir = r.get("direction", "BOTH")
        if r_dir != "BOTH" and r_dir != direction:
            continue
        pattern = r.get("regex_pattern") or ""
        try:
            if pattern and re.search(pattern, desc_raw or "", flags=re.IGNORECASE):
                return r
        except re.error:
            continue
    return None


def list_bank_transactions_with_matches(
    sales_invoices: Optional[List[Dict[str, Any]]] = None,
    purchase_invoices: Optional[List[Dict[str, Any]]] = None,
) -> List[Dict[str, Any]]:
    txs = erp.get_all(
        "Bank Transaction",
        filters={"docstatus": 1},
        fields=[
            "name",
            "date",
            "bank_account",
            "deposit",
            "withdrawal",
            "unallocated_amount",
            "allocated_amount",
            "status",
            "description",
            "reference_number",
            "currency",
        ],
        order_by="date desc, creation desc",
    )
    ar_source = sales_invoices if sales_invoices is not None else get_sales_invoices(False)
    ap_source = purchase_invoices if purchase_invoices is not None else get_purchase_invoices()
    open_ar = [i for i in ar_source if i["outstanding_amount"] > 0]
    open_ap = [i for i in ap_source if i["outstanding_amount"] > 0]
    rules = get_reconciliation_rules()

    enriched: List[Dict[str, Any]] = []
    for tx in txs:
        deposit = float(tx.get("deposit") or 0)
        withdrawal = float(tx.get("withdrawal") or 0)
        unalloc = float(tx.get("unallocated_amount") or 0)
        tx_amount = unalloc if unalloc > 0 else (deposit if deposit > 0 else withdrawal)
        direction = "IN" if deposit > 0 else "OUT"
        desc_raw = tx.get("description") or ""
        desc_norm = _normalize(desc_raw)
        rule = _find_matching_rule(rules, direction, desc_raw)
        tol = float(rule.get("tolerance_amount", 1000.0)) if rule else 1000.0
        r_name = rule.get("rule_name") if rule else None
        r_min_conf = int(rule.get("min_confidence", 80)) if rule else 80
        r_auto = bool(rule.get("auto_submit")) if rule else False

        suggestions: List[Dict[str, Any]] = []
        if unalloc > 0:
            if direction == "IN":
                for inv in open_ar:
                    scored = _score_candidate(
                        desc_raw, desc_norm, tx_amount, inv["name"], inv["customer"], inv["outstanding_amount"],
                        tolerance=tol, matched_rule_name=r_name, rule_min_conf=r_min_conf, rule_auto_submit=r_auto,
                    )
                    if scored:
                        suggestions.append(
                            {
                                "invoice_doctype": "Sales Invoice",
                                "invoice_name": inv["name"],
                                "party_name": inv["customer"],
                                "outstanding_amount": inv["outstanding_amount"],
                                "due_date": inv["due_date"],
                                **scored,
                            }
                        )
            else:
                for pinv in open_ap:
                    scored = _score_candidate(
                        desc_raw, desc_norm, tx_amount, pinv["name"], pinv["supplier"], pinv["outstanding_amount"],
                        tolerance=tol, matched_rule_name=r_name, rule_min_conf=r_min_conf, rule_auto_submit=r_auto,
                    )
                    if scored:
                        suggestions.append(
                            {
                                "invoice_doctype": "Purchase Invoice",
                                "invoice_name": pinv["name"],
                                "party_name": pinv["supplier"],
                                "outstanding_amount": pinv["outstanding_amount"],
                                "due_date": pinv["due_date"],
                                **scored,
                            }
                        )
            suggestions.sort(key=lambda s: s["confidence"], reverse=True)

        best = suggestions[0] if suggestions else None
        # Slide 12: Explicit 3-category Bank Reconciliation classification
        if unalloc <= 0:
            recon_cat = "RECONCILED"
            recon_cat_label = "Đã đối soát & hạch toán"
        elif best and best["match_type"] == "EXACT" and best["confidence"] >= 60:
            recon_cat = "EXACT_MATCH"
            recon_cat_label = "1. Khớp rõ · Xác nhận theo chính sách"
        elif best:
            recon_cat = "DISCREPANCY_PARTIAL"
            recon_cat_label = "2. Chênh lệch / Thu một phần · Nhân viên kiểm tra"
        else:
            recon_cat = "MISSING_VOUCHER"
            recon_cat_label = "3. Thiếu chứng từ · Xác minh trước khi bổ sung"

        enriched.append(
            {
                **tx,
                "deposit": deposit,
                "withdrawal": withdrawal,
                "unallocated_amount": unalloc,
                "allocated_amount": float(tx.get("allocated_amount") or 0),
                "direction": direction,
                "recon_category": recon_cat,
                "recon_category_label": recon_cat_label,
                "suggestions": suggestions[:3],
                "best_match": best,
                "erpnext_url": f"{settings.erpnext_url}/app/bank-transaction/{tx['name']}",
            }
        )
    return enriched


def confirm_reconciliation(
    bank_transaction_name: str,
    invoice_doctype: str,
    invoice_name: str,
    allocated_amount: float,
) -> Dict[str, Any]:
    tx = erp.get_doc("Bank Transaction", bank_transaction_name)
    unalloc = float(tx.get("unallocated_amount") or 0)
    if unalloc <= 0:
        raise ValueError(f"Giao dịch ngân hàng {bank_transaction_name} đã được đối soát hoàn toàn.")

    alloc = min(float(allocated_amount), unalloc)
    # 1. Create & submit ERPNext Payment Entry linked to the Invoice using the Bank Transaction's GL account
    pe_info = record_payment_entry(
        invoice_doctype=invoice_doctype,
        invoice_name=invoice_name,
        amount=alloc,
        reference_no=tx.get("reference_number") or bank_transaction_name,
        posting_date=str(tx.get("date"))[:10],
        bank_account_name=tx.get("bank_account"),
    )
    pe_name = pe_info["payment_entry"]

    # 2. Link Bank Transaction -> Bank Transaction Payments child table via ERPNext's native method
    linked_via = "reconcile_vouchers"
    try:
        erp.call_method(
            "erpnext.accounts.doctype.bank_reconciliation_tool.bank_reconciliation_tool.reconcile_vouchers",
            {
                "bank_transaction_name": bank_transaction_name,
                "vouchers": [
                    {
                        "payment_doctype": "Payment Entry",
                        "payment_name": pe_name,
                        "amount": alloc,
                    }
                ],
            },
        )
    except Exception as first_exc:
        # Direct child table update fallback (supported on submitted Bank Transactions via allow_on_submit)
        linked_via = "direct_child_table"
        try:
            existing_payments = tx.get("payment_entries") or []
            existing_payments.append(
                {
                    "payment_document": "Payment Entry",
                    "payment_entry": pe_name,
                    "allocated_amount": alloc,
                }
            )
            erp.update_doc(
                "Bank Transaction",
                bank_transaction_name,
                {"payment_entries": existing_payments},
            )
        except Exception as second_exc:
            logger.error(
                "Payment Entry %s was submitted, but linking Bank Transaction %s failed (%s / %s)",
                pe_name,
                bank_transaction_name,
                first_exc,
                second_exc,
            )
            raise ValueError(
                f"CẢNH BÁO ĐỒNG BỘ: Payment Entry {pe_name} đã được hạch toán cho {invoice_name}, "
                f"nhưng liên kết Bank Transaction {bank_transaction_name} thất bại ({second_exc}). "
                f"Vui lòng KHÔNG bấm đối soát lại — hãy liên kết thủ công {pe_name} trên ERPNext Bank Clearance."
            ) from second_exc

    # Refresh Bank Transaction status
    updated_tx = erp.get_doc("Bank Transaction", bank_transaction_name)
    return {
        "bank_transaction": bank_transaction_name,
        "bank_transaction_status": updated_tx.get("status"),
        "unallocated_amount": float(updated_tx.get("unallocated_amount") or 0),
        "payment_entry": pe_name,
        "invoice_doctype": invoice_doctype,
        "invoice_name": invoice_name,
        "allocated_amount": alloc,
        "remaining_invoice_outstanding": pe_info["remaining_outstanding"],
        "linked_via": linked_via,
        "payment_entry_url": pe_info["erpnext_url"],
    }


def auto_reconcile_by_rules() -> Dict[str, Any]:
    """
    Batch auto-reconcile ONLY transactions that pass an enabled ERPNext `Reconciliation Rule`
    with `auto_submit = 1`, `confidence >= min_confidence`, and `EXACT` match.
    Tracks live remaining invoice balances across the batch so two transactions can never
    double-reconcile the same invoice.
    """
    txs = list_bank_transactions_with_matches()
    reconciled = []
    held_for_review = []
    remaining_by_invoice: Dict[str, float] = {}

    for tx in txs:
        if tx["unallocated_amount"] <= 0:
            continue
        bm = tx.get("best_match")
        if bm and bm.get("auto_submit_eligible"):
            inv_key = f"{bm['invoice_doctype']}::{bm['invoice_name']}"
            if inv_key not in remaining_by_invoice:
                remaining_by_invoice[inv_key] = float(bm.get("outstanding_amount") or bm["allocated_amount"])
            avail_outstanding = remaining_by_invoice[inv_key]
            if avail_outstanding <= 0:
                held_for_review.append({
                    "bank_transaction": tx["name"],
                    "reference_number": tx["reference_number"],
                    "category": f"Giữ lại: Hóa đơn {bm['invoice_name']} vừa được đối soát hết trong cùng đợt",
                })
                continue
            alloc = min(float(bm["allocated_amount"]), float(tx["unallocated_amount"]), avail_outstanding)
            try:
                res = confirm_reconciliation(
                    bank_transaction_name=tx["name"],
                    invoice_doctype=bm["invoice_doctype"],
                    invoice_name=bm["invoice_name"],
                    allocated_amount=alloc,
                )
                remaining_by_invoice[inv_key] = float(res.get("remaining_invoice_outstanding", max(0.0, avail_outstanding - alloc)))
                reconciled.append({**res, "rule": bm.get("matched_rule"), "confidence": bm.get("confidence")})
            except Exception as exc:
                logger.warning("Auto-reconcile skipped for %s: %s", tx["name"], exc)
                held_for_review.append({
                    "bank_transaction": tx["name"],
                    "reference_number": tx["reference_number"],
                    "category": f"Giữ lại do lỗi đối soát: {exc}",
                })
        else:
            held_for_review.append({
                "bank_transaction": tx["name"],
                "reference_number": tx["reference_number"],
                "category": tx.get("recon_category_label"),
            })
    return {
        "reconciled_count": len(reconciled),
        "held_for_review_count": len(held_for_review),
        "reconciled": reconciled,
        "held_for_review": held_for_review,
    }
