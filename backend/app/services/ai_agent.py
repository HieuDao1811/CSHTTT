"""
AI Debt Collection Agent Service (Core Automation Module)
- Scans overdue Sales Invoices from ERPNext (Single Source of Truth)
- Evaluates Customer Creditworthiness (credit_scoring.py)
- Enforces Guardrails: Disputed invoices & active Promise-to-Pay dates pause reminders
- Syncs ERPNext `Debt Follow Up` DocTypes
- Drafts tailored Vietnamese reminder emails across 4 tone levels:
    SOFT (Mềm dẻo), FIRM (Chuyên nghiệp), WARNING (Cảnh báo), ESCALATED (Cảnh báo cuối / Pháp lý)
  using Google Gemini (`google-genai` SDK Interactions API with `gemini-4-hydrogen`)
  when GEMINI_API_KEY is configured, with a rich Vietnamese Financial NLG Engine fallback.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from ..config import settings
from ..erp_client import erp
from ..security import generate_portal_token
from .credit_scoring import compute_all_customer_credit_profiles, recommended_tone_for_invoice
from .financials import get_company_bank_info, get_sales_invoices
from .policy_config import get_debt_policy
from .policy_rag import retrieve_policy_citations

logger = logging.getLogger(__name__)

TONE_META = {
    "SOFT": {
        "label": "Mềm dẻo & Thiện chí (Cấp 1)",
        "description": "Khách hàng uy tín cao hoặc mới quá hạn nhẹ; giữ quan hệ hợp tác bền vững.",
    },
    "FIRM": {
        "label": "Chuyên nghiệp & Rõ ràng (Cấp 2)",
        "description": "Nhắc rõ nghĩa vụ thanh toán, số dư còn lại sau thanh toán từng phần và ấn định mốc đối chiếu.",
    },
    "WARNING": {
        "label": "Cảnh báo Nghiêm khắc (Cấp 3)",
        "description": "Cảnh báo quá hạn nghiêm trọng/chậm kéo dài, nêu rõ nguy cơ tạm dừng dịch vụ hoặc hạn mức tín dụng.",
    },
    "ESCALATED": {
        "label": "Cảnh báo Cuối & Pháp lý (Cấp 4)",
        "description": "Thông báo tối hậu thư: ngừng cấp tín dụng, áp dụng phạt chậm trả và chuyển bộ phận pháp chế.",
    },
}


def _fmt_vnd(amount: float) -> str:
    return f"{amount:,.0f} VND".replace(",", ".")


def _parse_date(val: Optional[str]) -> Optional[date]:
    if not val:
        return None
    try:
        return date.fromisoformat(str(val)[:10])
    except ValueError:
        return None


def _check_guardrail(follow_up: Dict[str, Any], policy: Optional[Dict[str, Any]] = None) -> Optional[Dict[str, str]]:
    today = date.today()
    pol = policy or {}
    dispute = (follow_up.get("dispute_reason") or "").strip()
    if pol.get("auto_pause_on_payment_claim", 1) and (follow_up.get("status") == "Paused" or dispute.startswith("[KH BÁO ĐÃ CK]")):
        return {
            "blocked": "true",
            "reason_code": "PAYMENT_CLAIMED",
            "message": f"Đang tạm dừng nhắc nợ vì khách hàng báo đã chuyển tiền — cần kế toán xác minh sao kê: {dispute or 'Chờ đối soát'}",
        }
    if pol.get("auto_pause_on_dispute", 1) and (follow_up.get("status") == "Disputed" or dispute):
        return {
            "blocked": "true",
            "reason_code": "DISPUTED",
            "message": f"Đang tạm dừng nhắc nợ do có tranh chấp: {dispute or 'Trạng thái Disputed'}",
        }
    pdate = _parse_date(follow_up.get("promise_date"))
    if pol.get("auto_pause_on_promise", 1) and pdate and pdate >= today:
        return {
            "blocked": "true",
            "reason_code": "PROMISED",
            "message": f"Đang tạm dừng nhắc nợ vì khách hàng đã cam kết thanh toán vào ngày {pdate.strftime('%d/%m/%Y')}",
        }
    return None


def _evaluate_data_quality(inv: Dict[str, Any], email: str) -> Dict[str, Any]:
    """Slide 16: Cổng chất lượng dữ liệu — Thiếu dữ liệu thì chuyển kiểm tra, không tự suy đoán."""
    issues: List[str] = []
    if not email or "@" not in email or email.endswith("@example.vn"):
        issues.append("Thiếu email đầu mối khách hàng đã xác minh trên ERPNext Contact")
    if not inv.get("due_date"):
        issues.append("Thiếu ngày đến hạn thanh toán trên Sales Invoice")
    if float(inv.get("outstanding_amount") or 0) < 0:
        issues.append("Số dư công nợ bất thường (< 0)")
    return {
        "passed": len(issues) == 0,
        "issues": issues,
    }


def sync_overdue_follow_ups(read_only: bool = False) -> List[Dict[str, Any]]:
    """
    Scan all submitted Sales Invoices in ERPNext, compute live credit profiles,
    and optionally upsert corresponding `Debt Follow Up` documents in ERPNext.
    """
    policy = get_debt_policy()
    invoices = get_sales_invoices(include_schedule=True)
    profiles = compute_all_customer_credit_profiles(invoices, policy=policy)
    inv_by_name = {i["name"]: i for i in invoices}

    existing_list = erp.get_all(
        "Debt Follow Up",
        fields=["name", "invoice", "customer", "status", "promise_date", "dispute_reason"],
    )
    by_invoice = {row["invoice"]: row for row in existing_list if row.get("invoice")}

    overdue_invoices = [i for i in invoices if i["outstanding_amount"] > 0 and i["overdue_days"] > 0]
    overdue_names = {i["name"] for i in overdue_invoices}

    # Resolve follow-ups whose invoices have been paid in full!
    paid_map = {i["name"]: i for i in invoices if i["outstanding_amount"] <= 0}
    if not read_only:
        for inv_name, fup in by_invoice.items():
            if inv_name in paid_map and fup.get("status") != "Resolved":
                erp.update_doc(
                    "Debt Follow Up",
                    fup["name"],
                    {
                        "status": "Resolved",
                        "outstanding_amount": 0,
                        "overdue_days": 0,
                        "last_ai_analysis": "Hóa đơn đã được thanh toán đầy đủ trên ERPNext. Tự động đóng hồ sơ theo dõi.",
                    },
                )

    synced: List[Dict[str, Any]] = []
    for inv in overdue_invoices:
        cust = inv["customer"]
        prof = profiles.get(cust, {})
        score = float(prof.get("credit_score", 70.0))
        risk_tier = prof.get("risk_tier", "B - On dinh")
        broken_promises = int(prof.get("broken_promises", 0))
        rec_tone = recommended_tone_for_invoice(score, inv["overdue_days"], broken_promises, policy=policy)

        existing = by_invoice.get(inv["name"])
        analysis_summary = (
            f"Điểm uy tín {score}/100 ({risk_tier}) | Quá hạn {inv['overdue_days']} ngày | "
            f"Dư nợ {_fmt_vnd(inv['outstanding_amount'])} | Đề xuất giọng điệu: {rec_tone}"
        )

        if existing:
            cur_status = existing.get("status") or "Open"
            if not read_only:
                update_payload: Dict[str, Any] = {
                    "credit_score": score,
                    "risk_tier": risk_tier,
                    "recommended_tone": rec_tone,
                    "overdue_days": inv["overdue_days"],
                    "outstanding_amount": inv["outstanding_amount"],
                    "last_ai_analysis": analysis_summary,
                }
                if cur_status == "Resolved":
                    update_payload["status"] = "Open"
                erp.update_doc("Debt Follow Up", existing["name"], update_payload)
            full_doc = erp.get_doc("Debt Follow Up", existing["name"])
        elif read_only:
            full_doc = {
                "name": "",
                "status": "Escalated" if rec_tone == "ESCALATED" else "Open",
                "assigned_to": settings.erpnext_admin_user,
                "promise_date": None,
                "dispute_reason": "",
                "last_ai_analysis": analysis_summary,
                "reminder_events": [],
            }
        else:
            full_doc = erp.create_doc(
                "Debt Follow Up",
                {
                    "customer": cust,
                    "invoice": inv["name"],
                    "status": "Escalated" if rec_tone == "ESCALATED" else "Open",
                    "assigned_to": settings.erpnext_admin_user,
                    "credit_score": score,
                    "risk_tier": risk_tier,
                    "recommended_tone": rec_tone,
                    "overdue_days": inv["overdue_days"],
                    "outstanding_amount": inv["outstanding_amount"],
                    "last_ai_analysis": analysis_summary,
                },
            )

        guardrail = _check_guardrail(full_doc, policy)
        customer_email = prof.get("email", "")
        data_quality = _evaluate_data_quality(inv, customer_email)
        rag_citations = retrieve_policy_citations(
            customer=cust,
            tone_level=rec_tone,
            overdue_days=inv["overdue_days"],
            is_partial=inv["is_partial"],
        )
        synced.append(
            {
                "follow_up_name": full_doc["name"],
                "invoice_name": inv["name"],
                "customer": cust,
                "customer_email": customer_email or "Chưa cấu hình email",
                "posting_date": inv["posting_date"],
                "due_date": inv["due_date"],
                "grand_total": inv["grand_total"],
                "paid_amount": inv["paid_amount"],
                "outstanding_amount": inv["outstanding_amount"],
                "is_partial": inv["is_partial"],
                "overdue_days": inv["overdue_days"],
                "payment_schedule": inv.get("payment_schedule") or [],
                "status": full_doc.get("status"),
                "assigned_to": full_doc.get("assigned_to"),
                "promise_date": full_doc.get("promise_date"),
                "dispute_reason": full_doc.get("dispute_reason"),
                "credit_score": score,
                "risk_tier": risk_tier,
                "recommended_tone": rec_tone,
                "recommended_tone_label": TONE_META[rec_tone]["label"],
                "last_ai_analysis": full_doc.get("last_ai_analysis"),
                "guardrail": guardrail,
                "data_quality": data_quality,
                "rag_citations": rag_citations,
                "credit_profile": prof,
                "reminder_events": full_doc.get("reminder_events") or [],
                "portal_token": generate_portal_token(inv["name"]),
                "erpnext_follow_up_url": f"{settings.erpnext_url}/app/debt-follow-up/{full_doc['name']}",
                "erpnext_invoice_url": inv["erpnext_url"],
            }
        )

    # Include resolved / non-overdue follow-ups at the bottom for audit visibility
    for inv_name, fup in by_invoice.items():
        if inv_name not in overdue_names:
            try:
                full_doc = erp.get_doc("Debt Follow Up", fup["name"])
                cust = full_doc["customer"]
                prof = profiles.get(cust, {})
                inv_meta = inv_by_name.get(inv_name, {})
                rec_tone = full_doc.get("recommended_tone") or "SOFT"
                customer_email = prof.get("email", "")
                synced.append(
                    {
                        "follow_up_name": full_doc["name"],
                        "invoice_name": inv_name,
                        "customer": cust,
                        "customer_email": customer_email or "Chưa cấu hình email",
                        "posting_date": inv_meta.get("posting_date", ""),
                        "due_date": inv_meta.get("due_date", ""),
                        "grand_total": float(inv_meta.get("grand_total") or 0),
                        "paid_amount": float(inv_meta.get("paid_amount") or 0),
                        "outstanding_amount": float(inv_meta.get("outstanding_amount", full_doc.get("outstanding_amount") or 0)),
                        "is_partial": bool(inv_meta.get("is_partial", False)),
                        "overdue_days": int(inv_meta.get("overdue_days") or 0),
                        "payment_schedule": inv_meta.get("payment_schedule") or [],
                        "status": full_doc.get("status") or "Resolved",
                        "assigned_to": full_doc.get("assigned_to"),
                        "promise_date": full_doc.get("promise_date"),
                        "dispute_reason": full_doc.get("dispute_reason"),
                        "credit_score": float(full_doc.get("credit_score") or prof.get("credit_score", 80)),
                        "risk_tier": full_doc.get("risk_tier") or prof.get("risk_tier", "A - Uy tin cao"),
                        "recommended_tone": rec_tone,
                        "recommended_tone_label": TONE_META.get(rec_tone, TONE_META["SOFT"])["label"],
                        "last_ai_analysis": full_doc.get("last_ai_analysis"),
                        "guardrail": None,
                        "data_quality": _evaluate_data_quality(inv_meta or {"due_date": "resolved", "outstanding_amount": 0}, customer_email),
                        "rag_citations": [],
                        "credit_profile": prof,
                        "reminder_events": full_doc.get("reminder_events") or [],
                        "portal_token": generate_portal_token(inv_name),
                        "erpnext_follow_up_url": f"{settings.erpnext_url}/app/debt-follow-up/{full_doc['name']}",
                        "erpnext_invoice_url": f"{settings.erpnext_url}/app/sales-invoice/{inv_name}",
                    }
                )
            except Exception as exc:
                logger.warning("Failed hydrating resolved Debt Follow Up %s: %s", fup.get("name"), exc)
                continue

    synced.sort(key=lambda x: (x["status"] == "Resolved", -x["overdue_days"], x["credit_score"]))
    return synced


_ANY_INVOICE_CODE_RE = re.compile(r"\b(?:ACC-SINV|SINV)-\d{4}-\d{4,6}\b", re.IGNORECASE)


def _verify_llm_output_grounding(subject: str, body: str, context: Dict[str, Any]) -> Tuple[bool, str]:
    """
    Post-generation Hallucination Guard:
    1. Ensures LLM-generated text includes the exact ERPNext invoice code and outstanding amount.
    2. Rejects drafts that accidentally hallucinate or leak a DIFFERENT invoice code.
    """
    combined = f"{subject}\n{body}"
    inv_name = str(context.get("invoice_name") or "").strip()
    if inv_name and inv_name not in combined:
        return False, f"Thiếu mã hóa đơn chính xác ({inv_name}) trong nội dung AI sinh ra."
    if inv_name:
        found_codes = {m.upper() for m in _ANY_INVOICE_CODE_RE.findall(combined)}
        foreign_codes = found_codes - {inv_name.upper()}
        if foreign_codes:
            return False, f"Phát hiện mã hóa đơn lạ/không khớp ({', '.join(sorted(foreign_codes))}) trong nội dung AI sinh ra."
    outstanding = float(context.get("outstanding_amount") or 0)
    if outstanding > 0:
        amt_dot = f"{outstanding:,.0f}".replace(",", ".")
        amt_comma = f"{outstanding:,.0f}"
        amt_raw = str(int(round(outstanding)))
        if amt_dot not in combined and amt_comma not in combined and amt_raw not in combined:
            return False, f"Số dư công nợ ({amt_dot} VND) không khớp hoặc bị thiếu trong nội dung AI sinh ra."
    return True, ""


def _generate_with_gemini(
    context: Dict[str, Any],
    preferred_model: Optional[str] = None,
) -> Tuple[Optional[Dict[str, str]], Optional[str]]:
    """Call Google Gemini via official google-genai `models.generate_content` (JSON mode) with Hallucination Guard."""
    api_key = (settings.gemini_api_key or "").strip()
    if not api_key:
        return None, None
    raw_model = (preferred_model or settings.gemini_model or "gemini-2.5-flash").strip()
    # Auto-upgrade legacy internal placeholder model name to public production Gemini model
    model_name = "gemini-2.5-flash" if raw_model in ("", "gemini-4-hydrogen") else raw_model
    bank_info = context.get("bank_info") or {}
    bank_line = (
        f"{bank_info.get('bank_name', 'Vietcombank')} - "
        f"STK {bank_info.get('account_no', '0011004567890')} - "
        f"Chủ TK: {bank_info.get('account_holder', settings.company_name)}"
    )
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=api_key)
        system_instruction = (
            f"Bạn là AI Agent Chuyên gia Quản trị Công nợ Doanh nghiệp của {settings.company_name}.\n"
            "QUY TẮC BẮT BUỘC:\n"
            "1. Chỉ sử dụng CHÍNH XÁC số tiền, mã hóa đơn, ngày đến hạn, số ngày quá hạn từ dữ liệu ERPNext cung cấp. TUYỆT ĐỐI KHÔNG tự bịa số liệu hay mã hóa đơn khác.\n"
            "2. Chỉ trích dẫn mã tài liệu (`doc_id`) và nội dung điều khoản có trong danh sách `policy_citations` (RAG từ ERPNext). TUYỆT ĐỐI KHÔNG bịa điều khoản hợp đồng không có trong ngữ cảnh.\n"
            "3. Soạn email tiếng Việt chuyên nghiệp phù hợp chính xác với cấp độ ngôn ngữ (SOFT / FIRM / WARNING / ESCALATED).\n"
            "4. Nếu khách đã thanh toán một phần, phải ghi nhận rõ số tiền đã thanh toán và số dư còn lại.\n"
            f"5. Bao gồm thông tin chuyển khoản: {bank_line}.\n"
            "6. Trả về ĐÚNG định dạng JSON hợp lệ gồm 3 trường: subject, body, rationale (không thêm markdown code fence)."
        )
        prompt = (
            f"Hãy soạn email nhắc nợ cho ngữ cảnh ERPNext sau:\n{json.dumps(context, ensure_ascii=False, indent=2)}\n\n"
            "Yêu cầu định dạng JSON:\n"
            '{"subject": "...", "body": "...", "rationale": "Giải thích ngắn gọn lý do chọn giọng điệu và chiến lược nhắc nợ"}'
        )
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                temperature=0.2,
            ),
        )
        raw = (getattr(response, "text", None) or "").strip()
        raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.MULTILINE).strip()
        parsed = json.loads(raw)
        if parsed.get("subject") and parsed.get("body"):
            ok, reason = _verify_llm_output_grounding(parsed["subject"], parsed["body"], context)
            if not ok:
                logger.warning("Gemini output rejected by Hallucination Guard: %s", reason)
                return None, f"Hallucination Guard chặn bản nháp Gemini: {reason}"
            return {
                "subject": parsed["subject"],
                "body": parsed["body"],
                "rationale": parsed.get("rationale", "Được phân tích và soạn thảo bởi Google Gemini."),
                "provider": f"Google Gemini ({model_name})",
            }, None
        return None, "Phản hồi JSON từ Gemini thiếu trường subject hoặc body."
    except Exception as exc:
        logger.warning("Gemini fallback triggered (%s): %s", model_name, exc)
        return None, f"Google Gemini ({model_name}) gặp lỗi ({exc}), đã chuyển sang Vietnamese Financial NLG Fallback."


def _generate_vietnamese_nlg_fallback(context: Dict[str, Any]) -> Dict[str, str]:
    """High-precision Vietnamese Financial NLG Engine used when GEMINI_API_KEY is not set."""
    tone = context["tone_level"]
    customer = context["customer"]
    inv = context["invoice_name"]
    due_date = context["due_date"]
    overdue = context["overdue_days"]
    grand_total = _fmt_vnd(context["grand_total"])
    paid = _fmt_vnd(context["paid_amount"])
    outstanding = _fmt_vnd(context["outstanding_amount"])
    is_partial = context["is_partial"]
    score = context["credit_score"]
    tier = context["risk_tier"]
    on_time = context["on_time_rate"]
    broken = context["broken_promises"]
    custom_note = (context.get("custom_note") or "").strip()
    bank_info = context.get("bank_info") or {}
    citations = context.get("policy_citations") or []

    partial_line = (
        f"- Tổng giá trị hóa đơn: {grand_total}\n"
        f"- Số tiền Quý công ty đã thanh toán: {paid} (chúng tôi trân trọng ghi nhận)\n"
        f"- Số dư công nợ còn lại cần thanh toán: {outstanding}\n"
        if is_partial
        else f"- Giá trị hóa đơn / Số dư cần thanh toán: {outstanding}\n"
    )

    bank_block = (
        "Thông tin tài khoản thụ hưởng:\n"
        f"- Ngân hàng: {bank_info.get('bank_name', 'Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)')}\n"
        f"- Số tài khoản: {bank_info.get('account_no', '0011004567890')}\n"
        f"- Chủ tài khoản: {bank_info.get('account_holder', settings.company_name)}\n"
        f"- Nội dung chuyển khoản: TT HOA DON {inv}"
    )
    policy_ref_block = ""
    if citations:
        cite_lines = []
        for c in citations[:2]:
            excerpt_short = str(c.get("excerpt") or "").strip()
            if len(excerpt_short) > 220:
                excerpt_short = excerpt_short[:217].rstrip() + "..."
            cite_lines.append(f"- [{c['doc_id']}] {c['title']}: {excerpt_short}")
        policy_ref_block = "\nCăn cứ chính sách / hợp đồng áp dụng (RAG ERPNext):\n" + "\n".join(cite_lines) + "\n"
    note_block = f"\nGhi chú bổ sung từ Phòng Kế toán: {custom_note}\n" if custom_note else ""

    if tone == "SOFT":
        subject = f"[Nhắc nhẹ thanh toán] Hóa đơn {inv} - {customer}"
        body = (
            f"Kính gửi Phòng Kế toán {customer},\n\n"
            f"Trước hết, VietTech Solutions xin chân thành cảm ơn Quý công ty đã luôn tin tưởng đồng hành "
            f"và duy trì lịch sử thanh toán rất uy tín trong thời gian qua (tỷ lệ đúng hạn {on_time}%).\n\n"
            f"Qua rà soát đối chiếu định kỳ trên hệ thống kế toán ERPNext, chúng tôi nhận thấy hóa đơn dưới đây "
            f"đã qua ngày đến hạn {overdue} ngày:\n"
            f"- Số hóa đơn: {inv}\n"
            f"- Ngày đến hạn: {due_date}\n"
            f"{partial_line}\n"
            f"Chúng tôi hiểu rằng có thể bộ phận tài chính đang bận xử lý cuối kỳ hoặc lệnh chuyển khoản đã được khởi tạo. "
            f"Nếu Quý công ty đã thực hiện thanh toán, xin vui lòng bỏ qua thư này hoặc gửi giúp chúng tôi ủy nhiệm chi để đối soát ngay.\n"
            f"{policy_ref_block}{note_block}\n"
            f"{bank_block}\n\n"
            f"Trân trọng cảm ơn sự hợp tác của Quý công ty!\n"
            f"Phòng Kế toán & Công nợ – VietTech Solutions Co., Ltd"
        )
        rationale = (
            f"Khách hàng đạt {score}/100 ({tier}), lịch sử đúng hạn {on_time}% và chỉ mới quá hạn {overdue} ngày. "
            f"Chọn giọng điệu MỀM DẺO để bảo vệ quan hệ khách hàng VIP."
        )
    elif tone == "FIRM":
        subject = f"[Đề nghị thanh toán công nợ quá hạn {overdue} ngày] Hóa đơn {inv}"
        body = (
            f"Kính gửi Ban Giám đốc và Phòng Kế toán {customer},\n\n"
            f"Căn cứ dữ liệu công nợ đối chiếu trên hệ thống ERPNext đến ngày hôm nay, VietTech Solutions "
            f"trân trọng thông báo khoản công nợ sau đã quá hạn thanh toán {overdue} ngày:\n"
            f"- Số hóa đơn: {inv}\n"
            f"- Ngày đến hạn theo hợp đồng: {due_date}\n"
            f"{partial_line}\n"
            f"Để đảm bảo tiến độ cung cấp dịch vụ và cân đối kế hoạch tài chính giữa hai bên, kính đề nghị Quý công ty "
            f"sắp xếp thanh toán toàn bộ số dư {outstanding} trong vòng 03 ngày làm việc tới, hoặc phản hồi lịch thanh toán cụ thể "
            f"(Promise-to-Pay) để bộ phận công nợ cập nhật hồ sơ.\n"
            f"{policy_ref_block}{note_block}\n"
            f"{bank_block}\n\n"
            f"Trân trọng,\n"
            f"Phòng Kế toán & Công nợ – VietTech Solutions Co., Ltd"
        )
        rationale = (
            f"Khách hàng {score}/100 ({tier}), hóa đơn quá hạn {overdue} ngày"
            + (" (đã thanh toán một phần)." if is_partial else ".")
            + " Chọn giọng điệu CHUYÊN NGHIỆP, nêu rõ số dư còn lại và yêu cầu mốc thanh toán 03 ngày."
        )
    elif tone == "WARNING":
        subject = f"[CẢNH BÁO CÔNG NỢ QUÁ HẠN {overdue} NGÀY] Yêu cầu thanh toán ngay - Hóa đơn {inv}"
        extra = (
            f"Đồng thời, hồ sơ công nợ ghi nhận Quý công ty đã quá hạn mốc cam kết thanh toán trước đó ({broken} lần).\n"
            if broken > 0
            else ""
        )
        body = (
            f"Kính gửi Ban Lãnh đạo và Phòng Tài chính Kế toán {customer},\n\n"
            f"VietTech Solutions gửi thông báo CẢNH BÁO chính thức về khoản công nợ quá hạn nghiêm trọng "
            f"được ghi nhận trên hệ thống kế toán ERPNext:\n"
            f"- Số hóa đơn: {inv}\n"
            f"- Ngày đến hạn: {due_date} (Quá hạn {overdue} ngày)\n"
            f"{partial_line}\n"
            f"{extra}"
            f"Theo chính sách quản trị tín dụng của công ty, nếu chúng tôi không nhận được khoản thanh toán "
            f"{outstanding} trong vòng 48 giờ kể từ thời điểm nhận thông báo này, hệ thống sẽ tự động:\n"
            f"1. Tạm khóa hạn mức tín dụng cho các đơn hàng/hạng mục mới;\n"
            f"2. Tạm ngừng dịch vụ hỗ trợ kỹ thuật định kỳ cho đến khi công nợ được tất toán.\n"
            f"{policy_ref_block}{note_block}\n"
            f"{bank_block}\n\n"
            f"Đề nghị Quý công ty ưu tiên xử lý khẩn trương và gửi xác nhận chuyển khoản ngay sau khi hoàn tất.\n"
            f"Phòng Quản trị Công nợ – VietTech Solutions Co., Ltd"
        )
        rationale = (
            f"Điểm uy tín {score}/100 ({tier}), quá hạn {overdue} ngày"
            + (f", thất hứa cam kết {broken} lần." if broken > 0 else ".")
            + " Chọn giọng điệu CẢNH BÁO NGHIÊM KHẮC, nêu rõ hạn 48 giờ và biện pháp tạm khóa hạn mức tín dụng."
        )
    else:  # ESCALATED
        subject = f"[THÔNG BÁO CẢNH BÁO CUỐI CÙNG - CHUYỂN PHÁP CHẾ] Công nợ quá hạn {overdue} ngày - {inv}"
        body = (
            f"Kính gửi Tổng Giám đốc / Người đại diện pháp luật {customer},\n\n"
            f"Bất chấp các thông báo đối chiếu trước đây, đến ngày hôm nay khoản công nợ của Quý công ty tại "
            f"VietTech Solutions vẫn chưa được tất toán và đã quá hạn {overdue} ngày:\n"
            f"- Số hóa đơn: {inv}\n"
            f"- Ngày đến hạn: {due_date}\n"
            f"{partial_line}"
            f"- Đánh giá rủi ro tín dụng: {tier} (Điểm tín nhiệm: {score}/100)\n\n"
            f"Đây là THÔNG BÁO NHẮC NỢ CUỐI CÙNG trước khi hồ sơ được chuyển sang Bộ phận Pháp chế để thực hiện "
            f"các thủ tục thu hồi nợ theo quy định hợp đồng và pháp luật hiện hành (bao gồm áp dụng lãi phạt chậm thanh toán "
            f"và đình chỉ toàn bộ dịch vụ đang cung cấp).\n\n"
            f"Quý công ty vui lòng thanh toán dứt điểm số tiền {outstanding} chậm nhất trong vòng 24 giờ tới "
            f"và gửi chứng từ chuyển khoản về email {settings.smtp_from_email}.\n"
            f"{policy_ref_block}{note_block}\n"
            f"{bank_block}\n\n"
            f"Trân trọng thông báo,\n"
            f"Ban Quản trị Rủi ro & Pháp chế – VietTech Solutions Co., Ltd"
        )
        rationale = (
            f"Nợ quá hạn kéo dài {overdue} ngày, điểm uy tín rất thấp {score}/100 ({tier}). "
            f"Kích hoạt CẤP ĐỘ 4 (CẢNH BÁO CUỐI / PHÁP LÝ) kèm hạn chót 24 giờ."
        )

    return {
        "subject": subject,
        "body": body,
        "rationale": rationale,
        "provider": "VietTech Financial NLG Engine (Deterministic + Policy Fallback)",
    }


def draft_reminder_for_invoice(
    invoice_name: str,
    tone_override: Optional[str] = None,
    custom_note: str = "",
    bypass_guardrail: bool = False,
    preloaded_items: Optional[List[Dict[str, Any]]] = None,
    policy: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    # 1. Always fetch LIVE invoice, credit profile & Debt Policy from ERPNext
    active_policy = policy if policy is not None else get_debt_policy()
    if not active_policy.get("enable_ai_draft", 1):
        raise ValueError("Tính năng AI Soạn thư đang bị TẮT trong ERPNext Single DocType 'Debt Policy'.")
    all_items = preloaded_items if preloaded_items is not None else sync_overdue_follow_ups()
    target = next((i for i in all_items if i["invoice_name"] == invoice_name), None)
    if not target:
        raise ValueError(f"Không tìm thấy hóa đơn quá hạn {invoice_name} (có thể đã được thanh toán đủ).")

    if target["outstanding_amount"] <= 0:
        raise ValueError(f"Hóa đơn {invoice_name} đã có số dư = 0 trên ERPNext, không cần nhắc nợ.")

    # Check Guardrails (Dispute, Payment Claim, or active Promise-to-Pay)
    # tone_override MUST NOT silently bypass guardrails; explicit bypass_guardrail=True is required.
    guardrail = target.get("guardrail")
    if guardrail and not bypass_guardrail:
        return {
            "blocked": True,
            "guardrail": guardrail,
            "follow_up_name": target["follow_up_name"],
            "invoice_name": invoice_name,
            "customer": target["customer"],
        }

    tone = (tone_override or target["recommended_tone"]).upper()
    if tone not in TONE_META:
        tone = target["recommended_tone"]

    prof = target["credit_profile"]
    citations = retrieve_policy_citations(
        customer=target["customer"],
        tone_level=tone,
        overdue_days=target["overdue_days"],
        is_partial=target["is_partial"],
        custom_note=custom_note,
    )
    bank_info = get_company_bank_info()
    context = {
        "customer": target["customer"],
        "customer_email": target["customer_email"],
        "invoice_name": invoice_name,
        "posting_date": target["posting_date"],
        "due_date": target["due_date"],
        "overdue_days": target["overdue_days"],
        "grand_total": target["grand_total"],
        "paid_amount": target["paid_amount"],
        "outstanding_amount": target["outstanding_amount"],
        "is_partial": target["is_partial"],
        "credit_score": target["credit_score"],
        "risk_tier": target["risk_tier"],
        "on_time_rate": prof.get("on_time_rate", 70),
        "avg_delay_days": prof.get("avg_delay_days", 0),
        "broken_promises": prof.get("broken_promises", 0),
        "tone_level": tone,
        "tone_description": TONE_META[tone]["description"],
        "policy_citations": citations,
        "bank_info": bank_info,
        "custom_note": custom_note,
    }

    preferred_model = active_policy.get("llm_model") or settings.gemini_model
    gemini_draft, fallback_reason = _generate_with_gemini(context, preferred_model=preferred_model)
    draft = gemini_draft or _generate_vietnamese_nlg_fallback(context)
    if citations:
        cite_ids = ", ".join(c["doc_id"] for c in citations)
        draft["rationale"] = f"{draft['rationale']} [Căn cứ RAG: {cite_ids}]"

    # Persist Draft into ERPNext `Debt Follow Up` -> `reminder_events` child table
    fup_doc = erp.get_doc("Debt Follow Up", target["follow_up_name"])
    events = fup_doc.get("reminder_events") or []
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    events.append(
        {
            "tone_level": tone,
            "subject": draft["subject"],
            "draft_body": draft["body"],
            "ai_rationale": draft["rationale"],
            "ai_provider": draft["provider"],
            "checked_at": now_str,
            "balance_at_check": target["outstanding_amount"],
            "outcome": "Drafted",
        }
    )
    new_status = fup_doc.get("status")
    if new_status in ("Open", "Paused"):
        new_status = "Draft Ready"
    erp.update_doc(
        "Debt Follow Up",
        target["follow_up_name"],
        {
            "status": new_status,
            "recommended_tone": tone,
            "last_ai_analysis": draft["rationale"],
            "reminder_events": events,
        },
    )

    return {
        "blocked": False,
        "follow_up_name": target["follow_up_name"],
        "invoice_name": invoice_name,
        "customer": target["customer"],
        "customer_email": target["customer_email"],
        "tone_level": tone,
        "tone_label": TONE_META[tone]["label"],
        "subject": draft["subject"],
        "body": draft["body"],
        "rationale": draft["rationale"],
        "provider": draft["provider"],
        "fallback_reason": fallback_reason,
        "rag_citations": citations,
        "balance_at_draft": target["outstanding_amount"],
        "erpnext_follow_up_url": target["erpnext_follow_up_url"],
    }


def update_follow_up_guardrail(
    invoice_name: str,
    status: Optional[str] = None,
    promise_date: Optional[str] = None,
    dispute_reason: Optional[str] = None,
    assigned_to: Optional[str] = None,
) -> Dict[str, Any]:
    existing = erp.get_list("Debt Follow Up", filters={"invoice": invoice_name}, fields=["name"])
    if not existing:
        sync_overdue_follow_ups()
        existing = erp.get_list("Debt Follow Up", filters={"invoice": invoice_name}, fields=["name"])
    if not existing:
        raise ValueError(f"Không tìm thấy hồ sơ Debt Follow Up cho hóa đơn {invoice_name}")

    fup_name = existing[0]["name"]
    payload: Dict[str, Any] = {}
    if promise_date is not None:
        payload["promise_date"] = promise_date or None
        if promise_date and not status:
            payload["status"] = "Promised"
    if dispute_reason is not None:
        payload["dispute_reason"] = dispute_reason
        if dispute_reason.strip() and not status:
            payload["status"] = "Disputed"
        elif not dispute_reason.strip() and not status:
            payload["status"] = "Open"
    if status:
        payload["status"] = status
    if assigned_to:
        payload["assigned_to"] = assigned_to

    updated = erp.update_doc("Debt Follow Up", fup_name, payload)
    return {
        "follow_up_name": updated["name"],
        "status": updated.get("status"),
        "promise_date": updated.get("promise_date"),
        "dispute_reason": updated.get("dispute_reason"),
    }
