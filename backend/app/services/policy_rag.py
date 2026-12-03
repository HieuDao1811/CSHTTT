"""
Policy & Contract Evidence RAG Store (Aligned with Slide 7: RAG Căn cứ Tài liệu)
Provides grounded retrieval over corporate credit policies, collection escalation rules,
and customer contract terms so the AI Agent cites verifiable policy/contract clauses
instead of hallucinating terms. Accounting balances ALWAYS remain sourced from ERPNext.
"""

from __future__ import annotations

import re
import unicodedata
from typing import Any, Dict, List


POLICY_DOCUMENTS: List[Dict[str, Any]] = [
    {
        "doc_id": "CS-TD-2026-D3.1",
        "title": "Chính sách Tín dụng & Công nợ 2026 · Điều 3.1 (Nhắc nợ Cấp 1 - Mềm dẻo)",
        "category": "policy",
        "tones": ["SOFT"],
        "keywords": ["soft", "uy tin cao", "hang a", "qua han nhe", "1-14 ngay", "nhac nhe", "an phat"],
        "excerpt": (
            "Đối với khách hàng Hạng A (điểm tín nhiệm >= 80) hoặc mới quá hạn dưới 15 ngày, "
            "áp dụng thông báo nhắc nhẹ thiện chí, ghi nhận lịch sử thanh toán tốt và ưu tiên hỗ trợ đối soát chứng từ."
        ),
    },
    {
        "doc_id": "CS-TD-2026-D3.2",
        "title": "Chính sách Tín dụng & Công nợ 2026 · Điều 3.2 (Nhắc nợ Cấp 2 - Thanh toán từng phần)",
        "category": "policy",
        "tones": ["FIRM"],
        "keywords": ["firm", "thanh toan mot phan", "partial", "15-30 ngay", "ky thanh toan", "minh phat", "hoang long"],
        "excerpt": (
            "Khi hóa đơn quá hạn 15–30 ngày hoặc đã thu một phần, thư nhắc nợ phải nêu rõ số tiền đã nhận, "
            "số dư còn lại theo từng kỳ (Payment Schedule) và ấn định hạn đối chiếu/cam kết trả nợ (Promise-to-Pay) trong 03 ngày làm việc."
        ),
    },
    {
        "doc_id": "CS-TD-2026-D4.1",
        "title": "Chính sách Tín dụng & Công nợ 2026 · Điều 4.1 (Cảnh báo & Tạm khóa hạn mức)",
        "category": "policy",
        "tones": ["WARNING"],
        "keywords": ["warning", "canh bao", "31-60 ngay", "khoa han muc", "cham thanh toan", "dai nam"],
        "excerpt": (
            "Khoản công nợ quá hạn từ 31 ngày trở lên hoặc khách hàng có lịch sử trả chậm lặp lại phải gửi thông báo CẢNH BÁO "
            "với thời hạn khắc phục 48 giờ trước khi tạm khóa hạn mức tín dụng và tạm ngừng dịch vụ hỗ trợ định kỳ."
        ),
    },
    {
        "doc_id": "CS-TD-2026-D4.3",
        "title": "Chính sách Tín dụng & Công nợ 2026 · Điều 4.3 (Cảnh báo cuối & Chuyển Pháp chế)",
        "category": "policy",
        "tones": ["ESCALATED"],
        "keywords": ["escalated", "phap che", "60 ngay", "that hua", "no xau", "hung thinh"],
        "excerpt": (
            "Khoản nợ quá hạn trên 60 ngày hoặc khách hàng Hạng D vi phạm cam kết thanh toán sẽ nhận Thông báo Cuối cùng "
            "(hạn 24 giờ), áp dụng lãi phạt chậm trả 0,05%/ngày theo hợp đồng và chuyển hồ sơ sang Bộ phận Pháp chế."
        ),
    },
    {
        "doc_id": "CS-KS-2026-D5.1",
        "title": "Quy chế Kiểm soát Ngoại lệ · Điều 5.1 (Tranh chấp, Cam kết & Báo chuyển tiền)",
        "category": "guardrail",
        "tones": ["SOFT", "FIRM", "WARNING", "ESCALATED"],
        "keywords": ["tranh chap", "dispute", "cam ket", "promise", "chuyen tien", "xac minh", "tam duc"],
        "excerpt": (
            "Nghiêm cấm gửi nhắc nợ tự động đối với hóa đơn đang có tranh chấp nghiệm thu, còn hiệu lực cam kết thanh toán "
            "hoặc khách hàng đã báo chuyển tiền đang chờ kế toán đối soát sao kê ngân hàng."
        ),
    },
    {
        "doc_id": "HD-MP-2026-PL2",
        "title": "Hợp đồng Triển khai AI-MODULE · Cty TNHH Logistics Minh Phát (Phụ lục 2)",
        "category": "contract",
        "tones": ["FIRM", "SOFT"],
        "keywords": ["minh phat", "ai-module", "50/50", "2 dot", "thanh toan tung phan"],
        "excerpt": (
            "Giá trị hợp đồng 80.000.000 VND chia 2 kỳ thanh toán 50/50 (Đợt 1: nghiệm thu thiết kế; Đợt 2: bàn giao hệ thống). "
            "Mọi khoản chuyển từng phần được trừ trực tiếp vào số dư hóa đơn tương ứng."
        ),
    },
    {
        "doc_id": "HD-HT-2026-D6",
        "title": "Hợp đồng ERP Enterprise · Cty CP Đầu tư Hưng Thịnh Group (Điều 6 - Phạt chậm trả)",
        "category": "contract",
        "tones": ["WARNING", "ESCALATED"],
        "keywords": ["hung thinh", "erp-impl", "phat cham tra", "dinh chi dich vu"],
        "excerpt": (
            "Bên mua thanh toán trong vòng 15 ngày kể từ ngày xuất hóa đơn. Quá hạn quá 30 ngày Bên bán có quyền đình chỉ "
            "quyền truy cập hệ thống và tính phí chậm thanh toán theo quy định."
        ),
    },
]


def _norm(text: str) -> str:
    text = unicodedata.normalize("NFD", text or "")
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    text = text.replace("đ", "d").replace("Đ", "D")
    return re.sub(r"[^a-z0-9 ]+", " ", text.lower()).strip()


def retrieve_policy_citations(
    customer: str,
    tone_level: str,
    overdue_days: int,
    is_partial: bool = False,
    top_k: int = 3,
) -> List[Dict[str, Any]]:
    """Retrieve top-k relevant policy & contract chunks as grounded RAG citations."""
    query_terms = _norm(f"{customer} {tone_level} {'partial thanh toan mot phan' if is_partial else ''}")
    scored = []
    for doc in POLICY_DOCUMENTS:
        score = 0
        if tone_level in doc["tones"]:
            score += 45
        for kw in doc["keywords"]:
            if kw in query_terms:
                score += 25
        if doc["category"] == "contract" and any(w in _norm(customer) for w in doc["keywords"] if len(w) > 4):
            score += 40
        if overdue_days >= 60 and "60 ngay" in doc["keywords"]:
            score += 30
        elif overdue_days >= 31 and "31-60 ngay" in doc["keywords"]:
            score += 25
        if score > 0:
            scored.append((score, doc))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [
        {
            "doc_id": d["doc_id"],
            "title": d["title"],
            "category": d["category"],
            "excerpt": d["excerpt"],
            "relevance_score": min(99, s),
        }
        for s, d in scored[:top_k]
    ]
