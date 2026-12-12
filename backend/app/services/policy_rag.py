"""
Dynamic Policy & Contract Evidence RAG Store backed by ERPNext Custom DocType `Debt Policy Document`.
- Stores corporate credit policies, guardrail rules, and customer-specific contract clauses directly on ERPNext.
- Supports live CRUD and `.txt`/`.md` policy document uploads so admins can add/edit clauses without touching code.
- Falls back cleanly to default seed documents only when ERPNext is unreachable or empty.
- Accounting balances ALWAYS remain sourced from ERPNext `Sales Invoice`.
"""

from __future__ import annotations

import json
import logging
import re
import unicodedata
from typing import Any, Dict, List, Optional

from ..config import ROOT_DIR, settings
from ..erp_client import ERPNextError, erp

logger = logging.getLogger(__name__)

_POLICY_DOC_SCHEMA_ENSURED = False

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


def _split_csv_list(val: Any, upper: bool = False) -> List[str]:
    if isinstance(val, list):
        items = [str(x).strip() for x in val if str(x).strip()]
    else:
        items = [x.strip() for x in str(val or "").split(",") if x.strip()]
    return [x.upper() for x in items] if upper else items


def ensure_policy_document_doctype() -> bool:
    """Create ERPNext Custom DocType `Debt Policy Document` once if not yet installed on the site."""
    global _POLICY_DOC_SCHEMA_ENSURED
    if _POLICY_DOC_SCHEMA_ENSURED:
        return True
    schema_path = (
        ROOT_DIR
        / "frappe_app"
        / "debt_collection"
        / "debt_collection"
        / "doctype"
        / "debt_policy_document"
        / "debt_policy_document.json"
    )
    if not schema_path.exists():
        return False
    try:
        try:
            erp.get_doc("DocType", "Debt Policy Document")
        except ERPNextError:
            schema = json.loads(schema_path.read_text(encoding="utf-8"))
            erp.create_doc("DocType", schema)
            logger.info("Created ERPNext Custom DocType 'Debt Policy Document'.")
        _POLICY_DOC_SCHEMA_ENSURED = True
        return True
    except Exception as exc:
        logger.debug("Could not ensure Debt Policy Document schema: %s", exc)
        return False


def _normalize_erp_doc(row: Dict[str, Any]) -> Dict[str, Any]:
    doc_code = str(row.get("doc_code") or row.get("name") or row.get("doc_id") or "").strip()
    return {
        "doc_id": doc_code,
        "doc_code": doc_code,
        "title": str(row.get("title") or "").strip(),
        "category": str(row.get("category") or "policy").strip().lower(),
        "enabled": int(row.get("enabled", 1) or 0),
        "customer": str(row.get("customer") or "").strip(),
        "tones": _split_csv_list(row.get("tones") or "SOFT,FIRM,WARNING,ESCALATED", upper=True),
        "keywords": [_norm(k) for k in _split_csv_list(row.get("keywords") or "") if _norm(k)],
        "keywords_raw": ", ".join(_split_csv_list(row.get("keywords") or "")),
        "excerpt": str(row.get("excerpt") or "").strip(),
        "source_filename": str(row.get("source_filename") or "").strip(),
        "source": "ERPNext DocType (Debt Policy Document)",
        "erpnext_url": f"{settings.erpnext_url}/app/debt-policy-document/{doc_code}",
    }


_VI_STOPWORDS = {
    "va", "cua", "cho", "la", "cac", "nhung", "mot", "trong", "khi", "den", "tu",
    "theo", "voi", "tai", "ve", "duoc", "khong", "co", "se", "da", "hoac", "nay",
    "sau", "truoc", "nhu", "tren", "duoi", "ben", "quy", "cong", "ty",
}


def _tokenize(text: str) -> List[str]:
    return [w for w in _norm(text).split() if len(w) >= 2 and w not in _VI_STOPWORDS]


def list_policy_documents(include_disabled: bool = False) -> List[Dict[str, Any]]:
    """Load live Policy & Contract RAG documents from ERPNext; falls back to defaults only if unreachable."""
    try:
        rows = erp.get_all(
            "Debt Policy Document",
            fields=[
                "name",
                "doc_code",
                "title",
                "category",
                "enabled",
                "customer",
                "tones",
                "keywords",
                "excerpt",
                "source_filename",
            ],
            order_by="modified desc",
            page_size=200,
            max_records=500,
        )
        if rows:
            docs = [_normalize_erp_doc(r) for r in rows]
            if not include_disabled:
                docs = [d for d in docs if d["enabled"]]
            return docs
    except Exception as exc:
        logger.warning("Could not load live Debt Policy Document from ERPNext (using fallback): %s", exc)

    return [
        {
            **d,
            "doc_code": d["doc_id"],
            "enabled": 1,
            "customer": "",
            "keywords_raw": ", ".join(d["keywords"]),
            "source_filename": "",
            "source": "Built-in Default Policy (Fallback)",
            "erpnext_url": f"{settings.erpnext_url}/app/debt-policy-document",
        }
        for d in POLICY_DOCUMENTS
    ]


def upsert_policy_document(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Create or update a dynamic Policy / Contract RAG document directly in ERPNext."""
    ensure_policy_document_doctype()
    doc_code = str(payload.get("doc_code") or "").strip()
    if not doc_code:
        raise ValueError("Mã tài liệu (doc_code) không được để trống.")
    title = str(payload.get("title") or "").strip()
    excerpt = str(payload.get("excerpt") or "").strip()
    if not title or not excerpt:
        raise ValueError("Tiêu đề và nội dung điều khoản không được để trống.")

    tones_csv = ",".join(_split_csv_list(payload.get("tones") or "SOFT,FIRM,WARNING,ESCALATED", upper=True))
    keywords_csv = ", ".join(_split_csv_list(payload.get("keywords") or ""))
    erp_payload: Dict[str, Any] = {
        "doc_code": doc_code,
        "title": title,
        "category": str(payload.get("category") or "policy").strip().lower(),
        "enabled": 1 if int(payload.get("enabled", 1) or 0) else 0,
        "tones": tones_csv,
        "keywords": keywords_csv,
        "excerpt": excerpt,
    }
    customer = str(payload.get("customer") or "").strip()
    if customer:
        erp_payload["customer"] = customer
    else:
        erp_payload["customer"] = ""
    if payload.get("source_filename"):
        erp_payload["source_filename"] = str(payload["source_filename"]).strip()

    existing = erp.get_list("Debt Policy Document", filters={"doc_code": doc_code}, fields=["name"])
    if existing:
        doc = erp.update_doc("Debt Policy Document", existing[0]["name"], erp_payload)
    else:
        doc = erp.create_doc("Debt Policy Document", erp_payload)
    return _normalize_erp_doc(doc)


def delete_policy_document(doc_code: str) -> Dict[str, Any]:
    clean_code = (doc_code or "").strip()
    if not clean_code:
        raise ValueError("Thiếu mã tài liệu cần xóa.")
    erp.delete_doc("Debt Policy Document", clean_code)
    return {"deleted": True, "doc_code": clean_code}


def import_policy_document_from_file(
    filename: str,
    raw_bytes: bytes,
    doc_code: str,
    title: str,
    category: str = "policy",
    tones: str = "SOFT,FIRM,WARNING,ESCALATED",
    keywords: str = "",
    customer: str = "",
) -> Dict[str, Any]:
    """Import a real `.txt` or `.md` policy/contract document into ERPNext `Debt Policy Document`."""
    lower = (filename or "").strip().lower()
    if not (lower.endswith(".txt") or lower.endswith(".md")):
        raise ValueError("Chỉ hỗ trợ tải lên tài liệu chính sách/hợp đồng dạng .txt hoặc .md.")
    if not raw_bytes:
        raise ValueError("File tài liệu rỗng.")
    if len(raw_bytes) > 2 * 1024 * 1024:
        raise ValueError("File tài liệu vượt quá giới hạn 2MB.")
    text = raw_bytes.decode("utf-8-sig").strip()
    if not text:
        raise ValueError("Nội dung file tài liệu không có chữ.")

    # Auto-derive simple keywords from title/content if user left keywords blank
    effective_keywords = keywords.strip()
    if not effective_keywords:
        words = [w for w in _norm(title).split() if len(w) >= 3]
        effective_keywords = ", ".join(dict.fromkeys(words[:8]))

    return upsert_policy_document({
        "doc_code": doc_code,
        "title": title,
        "category": category,
        "enabled": 1,
        "customer": customer,
        "tones": tones,
        "keywords": effective_keywords,
        "excerpt": text[:6000],
        "source_filename": filename,
    })


def retrieve_policy_citations(
    customer: str,
    tone_level: str,
    overdue_days: int,
    is_partial: bool = False,
    top_k: int = 3,
    documents: Optional[List[Dict[str, Any]]] = None,
    custom_note: str = "",
) -> List[Dict[str, Any]]:
    """
    Hybrid Policy & Contract RAG retriever over live ERPNext `Debt Policy Document`:
    1. Strict customer-contract isolation (never leaks another customer's private contract).
    2. Metadata scoring (customer match, tone level, overdue bracket, partial payment).
    3. Lexical + IDF-weighted content matching across `title`, `keywords`, AND full `excerpt`
       so uploaded `.txt`/`.md` clauses are retrieved accurately even without manual keywords.
    """
    import math

    docs = documents if documents is not None else list_policy_documents(include_disabled=False)
    active_docs = [d for d in docs if int(d.get("enabled", 1)) != 0]
    cust_norm = _norm(customer)
    overdue_hint = "60 ngay no xau phap che" if overdue_days >= 60 else ("31-60 ngay canh bao khoa han muc" if overdue_days >= 31 else ("15-30 ngay" if overdue_days >= 15 else "1-14 ngay nhac nhe"))
    raw_query = (
        f"{customer} {tone_level} {overdue_hint} "
        f"{'partial thanh toan mot phan tung phan' if is_partial else ''} {custom_note or ''}"
    )
    query_norm = _norm(raw_query)
    query_tokens = set(_tokenize(raw_query))

    # Compute document frequency across active corpus for IDF weighting
    doc_token_sets = []
    df_counts: Dict[str, int] = {}
    for d in active_docs:
        tset = set(_tokenize(f"{d.get('title', '')} {d.get('excerpt', '')} {d.get('keywords_raw', '')}"))
        doc_token_sets.append(tset)
        for tok in tset:
            df_counts[tok] = df_counts.get(tok, 0) + 1
    total_docs = max(1, len(active_docs))

    scored = []
    for doc, d_tokens in zip(active_docs, doc_token_sets):
        score = 0.0
        doc_tones = _split_csv_list(doc.get("tones") or [], upper=True)
        doc_keywords = [_norm(k) for k in _split_csv_list(doc.get("keywords") or []) if _norm(k)]
        doc_customer = _norm(doc.get("customer") or "")
        body_norm = _norm(f"{doc.get('title', '')} {doc.get('excerpt', '')}")

        # 1. Strict Customer-Specific Contract Isolation
        if doc_customer:
            if doc_customer == cust_norm or doc_customer in cust_norm or cust_norm in doc_customer:
                score += 60.0
            else:
                continue

        # 2. Tone & Explicit Keyword Signals
        if tone_level.upper() in doc_tones:
            score += 45.0
        for kw in doc_keywords:
            if kw and kw in query_norm:
                score += 22.0
        if doc.get("category") == "contract" and not doc_customer:
            if any(w in cust_norm for w in doc_keywords if len(w) > 4):
                score += 40.0
            elif cust_norm and any(tok in body_norm for tok in _tokenize(customer) if len(tok) >= 4):
                score += 32.0
        if overdue_days >= 60 and ("60 ngay" in doc_keywords or "60 ngay" in body_norm):
            score += 25.0
        elif overdue_days >= 31 and ("31-60 ngay" in doc_keywords or "31 ngay" in body_norm):
            score += 20.0

        # 3. IDF-weighted Content Relevance over Title + Full Excerpt (works even when keywords are empty!)
        overlap = query_tokens & d_tokens
        if overlap:
            idf_sum = sum(math.log((total_docs + 1.0) / (df_counts.get(tok, 1) + 0.5)) + 1.0 for tok in overlap)
            score += min(35.0, idf_sum * 4.5)

        if score > 0:
            scored.append((score, doc))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [
        {
            "doc_id": d.get("doc_id") or d.get("doc_code"),
            "title": d["title"],
            "category": d["category"],
            "excerpt": d["excerpt"],
            "relevance_score": min(99, int(round(s))),
            "source": d.get("source") or "ERPNext DocType (Debt Policy Document)",
        }
        for s, d in scored[:top_k]
    ]
