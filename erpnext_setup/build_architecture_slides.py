"""
Generate a polished 6-slide 16:9 PowerPoint deck explaining:
- Frappe Framework, ERPNext v15, and DocType architecture (concise definitions)
- Concrete application in Topic 5: Automated Financials & AI Debt Collection
Output: d:/University/httt/Kien-truc-Frappe-ERPNext-DocType-Du-an.pptx
"""

from pathlib import Path
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt

# Palette matching existing project deck
NAVY = RGBColor(0x0D, 0x2B, 0x52)
NAVY_DARK = RGBColor(0x08, 0x1C, 0x38)
TEAL = RGBColor(0x0F, 0x76, 0x6E)
TEAL_LIGHT = RGBColor(0xEC, 0xFD, 0xF5)
TEAL_BORDER = RGBColor(0x99, 0xF6, 0xE4)
INDIGO = RGBColor(0x43, 0x38, 0xCA)
INDIGO_LIGHT = RGBColor(0xEE, 0xF2, 0xFF)
INDIGO_BORDER = RGBColor(0xC7, 0xD2, 0xFE)
ORANGE = RGBColor(0xD9, 0x77, 0x06)
ORANGE_LIGHT = RGBColor(0xFF, 0xFB, 0xEB)
ORANGE_BORDER = RGBColor(0xFD, 0xE6, 0x8A)
SKY = RGBColor(0x03, 0x69, 0xA1)
SKY_LIGHT = RGBColor(0xF0, 0xF9, 0xFF)
SKY_BORDER = RGBColor(0xBA, 0xE6, 0xFD)
SLATE_BG = RGBColor(0xF8, 0xFA, 0xFC)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
TEXT_DARK = RGBColor(0x0F, 0x17, 0x2A)
TEXT_MUTED = RGBColor(0x47, 0x55, 0x69)
BORDER = RGBColor(0xCB, 0xD5, 0xE1)

FONT = "Segoe UI"


def new_deck() -> Presentation:
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    return prs


def set_bg(slide, color=SLATE_BG):
    bg = slide.background
    fill = bg.fill
    fill.solid()
    fill.fore_color.rgb = color


def add_header(slide, kicker: str, title: str, subtitle: str, page_no: int, total: int = 6):
    # Top navy banner
    bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(0), Inches(13.333), Inches(1.28))
    bar.fill.solid()
    bar.fill.fore_color.rgb = NAVY
    bar.line.fill.background()

    # Accent stripe
    stripe = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0), Inches(1.28), Inches(13.333), Inches(0.06))
    stripe.fill.solid()
    stripe.fill.fore_color.rgb = TEAL
    stripe.line.fill.background()

    # Kicker
    tb_k = slide.shapes.add_textbox(Inches(0.55), Inches(0.14), Inches(9.5), Inches(0.28))
    tf_k = tb_k.text_frame
    tf_k.word_wrap = True
    tf_k.margin_left = tf_k.margin_top = tf_k.margin_right = tf_k.margin_bottom = 0
    p = tf_k.paragraphs[0]
    p.text = kicker.upper()
    p.font.name = FONT
    p.font.size = Pt(10)
    p.font.bold = True
    p.font.color.rgb = RGBColor(0x7D, 0xD3, 0xFC)

    # Title
    tb_t = slide.shapes.add_textbox(Inches(0.55), Inches(0.38), Inches(11.3), Inches(0.48))
    tf_t = tb_t.text_frame
    tf_t.word_wrap = True
    tf_t.margin_left = tf_t.margin_top = tf_t.margin_right = tf_t.margin_bottom = 0
    p = tf_t.paragraphs[0]
    p.text = title
    p.font.name = FONT
    p.font.size = Pt(23)
    p.font.bold = True
    p.font.color.rgb = WHITE

    # Subtitle
    tb_s = slide.shapes.add_textbox(Inches(0.55), Inches(0.88), Inches(11.5), Inches(0.32))
    tf_s = tb_s.text_frame
    tf_s.word_wrap = True
    tf_s.margin_left = tf_s.margin_top = tf_s.margin_right = tf_s.margin_bottom = 0
    p = tf_s.paragraphs[0]
    p.text = subtitle
    p.font.name = FONT
    p.font.size = Pt(11.5)
    p.font.color.rgb = RGBColor(0xCB, 0xD5, 0xE1)

    # Page badge top-right
    pill = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(11.95), Inches(0.24), Inches(0.88), Inches(0.34))
    pill.fill.solid()
    pill.fill.fore_color.rgb = RGBColor(0x1E, 0x3A, 0x6D)
    pill.line.color.rgb = RGBColor(0x38, 0xBD, 0xF8)
    pill.line.width = Pt(1)
    tf_p = pill.text_frame
    tf_p.vertical_anchor = MSO_ANCHOR.MIDDLE
    p = tf_p.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    p.text = f"{page_no:02d} / {total:02d}"
    p.font.name = FONT
    p.font.size = Pt(10)
    p.font.bold = True
    p.font.color.rgb = WHITE

    # Footer
    tb_f = slide.shapes.add_textbox(Inches(0.55), Inches(7.13), Inches(12.23), Inches(0.28))
    tf_f = tb_f.text_frame
    tf_f.margin_left = tf_f.margin_top = tf_f.margin_right = tf_f.margin_bottom = 0
    p = tf_f.paragraphs[0]
    p.text = "Chủ đề 5: Tự động hóa Đối soát Tài chính & Thu hồi Công nợ (ERPNext v15 + AI Agent)  ·  Đào Hữu Hiếu · Bùi Văn Tân · Trương Hoài Nhân"
    p.font.name = FONT
    p.font.size = Pt(9.5)
    p.font.color.rgb = TEXT_MUTED


def add_card(
    slide,
    left,
    top,
    width,
    height,
    title: str,
    bullets: list[str],
    accent=TEAL,
    bg=WHITE,
    border=BORDER,
    badge: str = "",
    title_size=13.5,
    body_size=11,
):
    box = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(width), Inches(height))
    box.adjustments[0] = 0.04
    box.fill.solid()
    box.fill.fore_color.rgb = bg
    box.line.color.rgb = border
    box.line.width = Pt(1.2)

    # Top accent bar inside card
    top_bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(left + 0.02), Inches(top + 0.02), Inches(width - 0.04), Inches(0.08))
    top_bar.fill.solid()
    top_bar.fill.fore_color.rgb = accent
    top_bar.line.fill.background()

    y_cursor = top + 0.18
    if badge:
        b = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left + 0.18), Inches(y_cursor), Inches(min(width - 0.36, 2.35)), Inches(0.26))
        b.adjustments[0] = 0.5
        b.fill.solid()
        b.fill.fore_color.rgb = accent
        b.line.fill.background()
        tf_b = b.text_frame
        tf_b.margin_left = tf_b.margin_right = Inches(0.08)
        tf_b.margin_top = tf_b.margin_bottom = 0
        tf_b.vertical_anchor = MSO_ANCHOR.MIDDLE
        pb = tf_b.paragraphs[0]
        pb.text = badge.upper()
        pb.font.name = FONT
        pb.font.size = Pt(8.5)
        pb.font.bold = True
        pb.font.color.rgb = WHITE
        y_cursor += 0.33

    tb = slide.shapes.add_textbox(Inches(left + 0.18), Inches(y_cursor), Inches(width - 0.36), Inches(height - (y_cursor - top) - 0.12))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0

    p0 = tf.paragraphs[0]
    p0.text = title
    p0.font.name = FONT
    p0.font.size = Pt(title_size)
    p0.font.bold = True
    p0.font.color.rgb = TEXT_DARK
    p0.space_after = Pt(6)

    for line in bullets:
        p = tf.add_paragraph()
        p.text = f"•  {line}" if not line.startswith("→") else line
        p.font.name = FONT
        p.font.size = Pt(body_size)
        p.font.color.rgb = TEXT_MUTED
        p.space_after = Pt(4.5)
    return box


def add_banner(slide, left, top, width, height, text: str, bg=NAVY, fg=WHITE, size=11.5):
    sh = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(width), Inches(height))
    sh.adjustments[0] = 0.18
    sh.fill.solid()
    sh.fill.fore_color.rgb = bg
    sh.line.fill.background()
    tf = sh.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.margin_left = Inches(0.22)
    tf.margin_right = Inches(0.22)
    p = tf.paragraphs[0]
    p.alignment = PP_ALIGN.CENTER
    p.text = text
    p.font.name = FONT
    p.font.size = Pt(size)
    p.font.bold = True
    p.font.color.rgb = fg


def add_node(slide, left, top, width, height, title: str, subtitle: str, fill_rgb, border_rgb, title_rgb=TEXT_DARK):
    sh = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(width), Inches(height))
    sh.adjustments[0] = 0.12
    sh.fill.solid()
    sh.fill.fore_color.rgb = fill_rgb
    sh.line.color.rgb = border_rgb
    sh.line.width = Pt(1.5)
    tf = sh.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = MSO_ANCHOR.MIDDLE
    tf.margin_left = Inches(0.1)
    tf.margin_right = Inches(0.1)
    p1 = tf.paragraphs[0]
    p1.alignment = PP_ALIGN.CENTER
    p1.text = title
    p1.font.name = FONT
    p1.font.size = Pt(11.5)
    p1.font.bold = True
    p1.font.color.rgb = title_rgb

    if subtitle:
        p2 = tf.add_paragraph()
        p2.alignment = PP_ALIGN.CENTER
        p2.text = subtitle
        p2.font.name = FONT
        p2.font.size = Pt(9.2)
        p2.font.color.rgb = WHITE if title_rgb == WHITE else TEXT_MUTED
        p2.space_before = Pt(2)


def add_arrow(slide, left, top, width=0.38, height=0.26, color=TEXT_MUTED):
    arr = slide.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, Inches(left), Inches(top), Inches(width), Inches(height))
    arr.fill.solid()
    arr.fill.fore_color.rgb = color
    arr.line.fill.background()


def build_slides(out_path: Path):
    prs = new_deck()
    blank = prs.slide_layouts[6]

    # =========================================================================
    # SLIDE 1: TỔNG QUAN 3 LỚP KIẾN TRÚC (FRAPPE · ERPNEXT · DOCTYPE)
    # =========================================================================
    s1 = prs.slides.add_slide(blank)
    set_bg(s1)
    add_header(
        s1,
        "Kiến trúc nền tảng · Tổng quan",
        "Frappe, ERPNext và DocType là gì? Mối quan hệ trong Dự án",
        "Phân tách rõ 3 lớp kiến trúc giúp hệ thống vừa giữ sổ sách kế toán chuẩn, vừa mở rộng linh hoạt với AI Agent",
        1,
    )

    add_card(
        s1, 0.55, 1.62, 3.92, 4.45,
        "Frappe Framework",
        [
            "Định nghĩa: Nền tảng phát triển ứng dụng web mã nguồn mở (Python + JS + MariaDB + Redis) theo hướng siêu dữ liệu (Metadata-driven).",
            "Cung cấp sẵn hạ tầng lõi: REST API tự động, phân quyền RBAC, lưu vết lịch sử (Audit Log), hàng đợi tác vụ nền (Bench/Workers).",
            "→ Vai trò trong dự án: Bộ khung vận hành site doanh nghiệp (erp.local), bảo mật và mở cổng API kết nối với AI Agent.",
        ],
        accent=NAVY, bg=WHITE, border=BORDER, badge="Lớp 1 · Nền tảng lõi", title_size=16, body_size=11.5,
    )

    add_card(
        s1, 4.71, 1.62, 3.92, 4.45,
        "ERPNext v15",
        [
            "Định nghĩa: Hệ thống hoạch định nguồn lực doanh nghiệp (ERP) toàn diện được xây dựng trực tiếp trên Frappe Framework.",
            "Cung cấp nghiệp vụ chuẩn: Bán hàng (AR), Mua hàng (AP), Kế toán sổ cái, Đối soát ngân hàng, Quản lý dự án & ngân sách.",
            "→ Vai trò trong dự án: Nguồn sự thật duy nhất (Single Source of Truth) về hóa đơn, số dư công nợ và thực chi dự án (VND).",
        ],
        accent=TEAL, bg=TEAL_LIGHT, border=TEAL_BORDER, badge="Lớp 2 · Ứng dụng ERP", title_size=16, body_size=11.5,
    )

    add_card(
        s1, 8.87, 1.62, 3.92, 4.45,
        "DocType (Chuẩn & Custom)",
        [
            "Định nghĩa: Đơn vị mô hình hóa cốt lõi của Frappe — định nghĩa bảng CSDL, trường dữ liệu, liên kết, quyền và vòng đời chứng từ.",
            "Hỗ trợ Child DocType (bảng con 1:N) và tạo Custom DocType mới mà không phá vỡ mã nguồn gốc ERPNext.",
            "→ Vai trò trong dự án: Kết nối chứng từ chuẩn (Sales Invoice, Payment Entry...) với 2 DocType mới (Debt Follow Up & Reminder Event).",
        ],
        accent=ORANGE, bg=ORANGE_LIGHT, border=ORANGE_BORDER, badge="Lớp 3 · Mô hình dữ liệu", title_size=16, body_size=11.5,
    )

    add_banner(
        s1, 0.55, 6.28, 12.24, 0.65,
        "Tóm gọn: Frappe cung cấp hạ tầng & API  →  ERPNext giữ sổ sách kế toán chuẩn  →  DocType chuẩn hóa chứng từ & mở rộng thu hồi nợ AI",
        bg=NAVY, fg=WHITE, size=12,
    )

    # =========================================================================
    # SLIDE 2: FRAPPE FRAMEWORK — ĐỊNH NGHĨA & ỨNG DỤNG TRONG DỰ ÁN
    # =========================================================================
    s2 = prs.slides.add_slide(blank)
    set_bg(s2)
    add_header(
        s2,
        "Kiến trúc 01 / 03 · Frappe Framework",
        "Frappe Framework: Định nghĩa & Ứng dụng trong Dự án",
        "Khung vận hành (Bench · Site · API · Workers) đảm bảo ranh giới dữ liệu an toàn giữa ERPNext và AI bên ngoài",
        2,
    )

    # Left summary box
    add_card(
        s2, 0.55, 1.62, 4.25, 5.25,
        "Định nghĩa sơ về Frappe",
        [
            "Full-stack Framework viết bằng Python & JavaScript, tối ưu cho hệ thống nghiệp vụ doanh nghiệp.",
            "Kiến trúc Metadata-driven: Khai báo 1 cấu trúc JSON duy nhất sẽ tự động sinh bảng MariaDB, giao diện Form/List, kiểm tra hợp lệ và REST API.",
            "Quản lý vòng đời bằng công cụ Bench: tách rõ mã nguồn ứng dụng (apps) với dữ liệu từng doanh nghiệp (sites).",
            "Cơ chế điều phối bất đồng bộ sẵn có: Redis Cache, Redis Queue, Scheduler và Background Workers.",
            "→ Trong dự án: Triển khai bằng Docker Compose chính thức (frappe/erpnext:v15) với 1 site erp.local dùng VND.",
        ],
        accent=NAVY, bg=WHITE, border=BORDER, badge="Khái niệm cốt lõi", title_size=15, body_size=11,
    )

    # Right 2x2 application cards
    add_card(
        s2, 5.05, 1.62, 3.75, 2.5,
        "1. REST API & Token Auth",
        [
            "Mọi DocType tự có endpoint /api/resource/<DocType>.",
            "FastAPI AI Agent xác thực bằng API Key/Secret để đọc hóa đơn quá hạn và ghi kết quả nhắc nợ.",
            "Không truy cập trực tiếp DB MariaDB từ bên ngoài.",
        ],
        accent=SKY, bg=SKY_LIGHT, border=SKY_BORDER, badge="Tích hợp hệ thống", title_size=13, body_size=10.5,
    )
    add_card(
        s2, 9.03, 1.62, 3.75, 2.5,
        "2. Phân quyền RBAC & Audit Log",
        [
            "Phân vai: System Manager, Accounts Manager, Accounts User.",
            "Bật Track Changes lưu vết người duyệt, thời điểm sửa cam kết / tranh chấp.",
            "Khóa sổ chứng từ qua vòng đời Draft → Submitted.",
        ],
        accent=TEAL, bg=TEAL_LIGHT, border=TEAL_BORDER, badge="Kiểm soát nội bộ", title_size=13, body_size=10.5,
    )
    add_card(
        s2, 5.05, 4.35, 3.75, 2.52,
        "3. Bench · Redis · Scheduler",
        [
            "Container riêng cho Nginx Frontend, Backend, WebSocket, Scheduler, Queue Worker.",
            "Bật Scheduler cho site erp.local để tự động cập nhật trạng thái quá hạn & chạy tác vụ nền.",
        ],
        accent=INDIGO, bg=INDIGO_LIGHT, border=INDIGO_BORDER, badge="Điều phối vận hành", title_size=13, body_size=10.5,
    )
    add_card(
        s2, 9.03, 4.35, 3.75, 2.52,
        "4. Tách ranh giới AI bên ngoài",
        [
            "Frappe giữ nguyên tính toàn vẹn dữ liệu kế toán trong site erp.local.",
            "AI Agent (FastAPI + Gemini/NLG) và Mailpit chạy ở vùng dịch vụ ngoài, chỉ trao đổi ngữ cảnh được phép.",
        ],
        accent=ORANGE, bg=ORANGE_LIGHT, border=ORANGE_BORDER, badge="An toàn kiến trúc", title_size=13, body_size=10.5,
    )

    # =========================================================================
    # SLIDE 3: ERPNEXT v15 — ĐỊNH NGHĨA & ỨNG DỤNG GIỮA KỲ
    # =========================================================================
    s3 = prs.slides.add_slide(blank)
    set_bg(s3)
    add_header(
        s3,
        "Kiến trúc 02 / 03 · ERPNext v15",
        "ERPNext v15: Định nghĩa & Ứng dụng trong 4 Phân hệ Giữa kỳ",
        "ERPNext là bộ ứng dụng ERP chuẩn trên Frappe — đóng vai trò Nguồn số dư kế toán duy nhất (Single Source of Truth)",
        3,
    )

    add_banner(
        s3, 0.55, 1.54, 12.24, 0.56,
        "Định nghĩa: ERPNext là hệ thống ERP mã nguồn mở tích hợp Kế toán, Công nợ, Ngân hàng và Dự án — giúp doanh nghiệp quản trị tập trung theo chuẩn mực kế toán.",
        bg=TEAL_LIGHT, fg=NAVY, size=11,
    )

    # 4 vertical pillar cards
    pillars = [
        (
            "1. Hóa đơn & AR/AP",
            "Order-to-Cash & P2P",
            TEAL,
            [
                "Cấu hình công ty VietTech Solutions Co., Ltd (VND).",
                "Phát hành Sales Invoice kèm Payment Schedule (chia 2 kỳ 50/50).",
                "Quản lý Purchase Invoice (AP) cho 3 nhà cung cấp.",
                "Bật Credit Limit tự động chặn vượt hạn mức khách nợ.",
            ],
        ),
        (
            "2. Thanh toán & Phân bổ",
            "Payment Allocation",
            SKY,
            [
                "Hạch toán Payment Entry (Thu AR / Chi AP) gắn vào tài khoản Vietcombank VND.",
                "Hỗ trợ thanh toán từng phần (VD: Minh Phát trả 20tr/80tr → dư nợ còn 60tr).",
                "Tự động cập nhật outstanding_amount và báo cáo AR Aging.",
            ],
        ),
        (
            "3. Đối soát Ngân hàng",
            "Bank Reconciliation",
            INDIGO,
            [
                "Nhập sao kê Vietcombank CSV vào ERPNext Bank Transaction.",
                "Phân loại 3 nhóm: Khớp rõ · Thu từng phần · Thiếu chứng từ.",
                "Xác nhận đối soát sinh Payment Entry & liên kết Bank Transaction Payments → Reconciled.",
            ],
        ),
        (
            "4. Ngân sách Dự án",
            "Project Budgets",
            ORANGE,
            [
                "Cấu hình 3 Dự án + Cost Center + Budget theo tài khoản chi phí.",
                "Gắn chính sách kiểm soát vượt ngân sách (Warn / Stop).",
                "Tự động so sánh Kế hoạch vs Thực chi (cảnh báo PROJ-0002 đạt 92.8%).",
            ],
        ),
    ]

    x = 0.55
    for title, badge, color, bullets in pillars:
        add_card(s3, x, 2.30, 2.91, 4.58, title, bullets, accent=color, bg=WHITE, border=BORDER, badge=badge, title_size=13, body_size=10.5)
        x += 3.11

    # =========================================================================
    # SLIDE 4: DOCTYPE — ĐỊNH NGHĨA & BẢN ĐỒ LIÊN KẾT CHỨNG TỪ
    # =========================================================================
    s4 = prs.slides.add_slide(blank)
    set_bg(s4)
    add_header(
        s4,
        "Kiến trúc 03 / 03 · Mô hình DocType",
        "DocType: Định nghĩa & Bản đồ Liên kết Chứng từ trong Dự án",
        "Màu xanh ngọc: DocType chuẩn ERPNext  ·  Màu cam: Custom DocType mở rộng cho bài toán Thu hồi Công nợ AI",
        4,
    )

    add_banner(
        s4, 0.55, 1.52, 12.24, 0.62,
        "Định nghĩa: DocType = khuôn mẫu định nghĩa bảng, trường (DocField), liên kết (Link/Table) và quyền (DocPerm).  Document = từng bản ghi chứng từ.  [CON] = Child Table nằm trong chứng từ cha.",
        bg=WHITE, fg=NAVY, size=10.8,
    )

    # Row 1: AR flow
    tb_l1 = s4.shapes.add_textbox(Inches(0.55), Inches(2.26), Inches(12.2), Inches(0.26))
    p = tb_l1.text_frame.paragraphs[0]
    p.text = "LUỒNG 1 · BÁN HÀNG & THEO DÕI KỲ HẠN CÔNG NỢ (CHUẨN ERPNEXT)"
    p.font.name = FONT; p.font.size = Pt(9.5); p.font.bold = True; p.font.color.rgb = TEAL

    add_node(s4, 0.55, 2.55, 2.55, 1.02, "Customer", "Khách hàng · Credit Limit\nContact Email đầu mối", TEAL_LIGHT, TEAL)
    add_arrow(s4, 3.22, 2.93, 0.36, 0.24, TEAL)
    add_node(s4, 3.70, 2.55, 3.10, 1.02, "Sales Invoice", "customer · due_date\ngrand_total · outstanding_amount", TEAL, TEAL, WHITE)
    add_arrow(s4, 6.92, 2.93, 0.36, 0.24, TEAL)
    add_node(s4, 7.40, 2.55, 2.60, 1.02, "Payment Schedule [CON]", "1:N · due_date · payment_amount\nXét hạn theo từng kỳ 50/50", TEAL_LIGHT, TEAL)
    add_node(s4, 10.22, 2.55, 2.57, 1.02, "Project & Budget", "budget_against=Project\nBudget Account [CON] · Warn/Stop", SKY_LIGHT, SKY)

    # Row 2: Bank Reconciliation & Payment Allocation
    tb_l2 = s4.shapes.add_textbox(Inches(0.55), Inches(3.74), Inches(12.2), Inches(0.26))
    p = tb_l2.text_frame.paragraphs[0]
    p.text = "LUỒNG 2 · TÁCH BẠCH ĐỐI SOÁT NGÂN HÀNG VÀ PHÂN BỔ THANH TOÁN (CHUẨN ERPNEXT)"
    p.font.name = FONT; p.font.size = Pt(9.5); p.font.bold = True; p.font.color.rgb = SKY

    add_node(s4, 0.55, 4.03, 2.65, 1.05, "Bank Transaction", "bank_account · deposit / withdrawal\nunallocated_amount · status", SKY_LIGHT, SKY)
    add_arrow(s4, 3.30, 4.43, 0.32, 0.24, SKY)
    add_node(s4, 3.72, 4.03, 2.65, 1.05, "Bank Tx Payments [CON]", "1:N · payment_document\npayment_entry · allocated_amount", SKY_LIGHT, SKY)
    add_arrow(s4, 6.47, 4.43, 0.32, 0.24, SKY)
    add_node(s4, 6.89, 4.03, 2.55, 1.05, "Payment Entry", "party_type · party · paid_amount\nPhiếu thu AR / Phiếu chi AP", TEAL, TEAL, WHITE)
    add_arrow(s4, 9.54, 4.43, 0.32, 0.24, SKY)
    add_node(s4, 9.96, 4.03, 2.83, 1.05, "Payment Entry Ref [CON]", "reference_doctype · reference_name\nPhân bổ → Sales/Purchase Invoice", TEAL_LIGHT, TEAL)

    # Row 3: Custom Debt Collection DocTypes
    tb_l3 = s4.shapes.add_textbox(Inches(0.55), Inches(5.26), Inches(12.2), Inches(0.26))
    p = tb_l3.text_frame.paragraphs[0]
    p.text = "LUỒNG 3 · MỞ RỘNG THU HỒI CÔNG NỢ & LƯU VẾT AI (CUSTOM DOCTYPE TRÊN ERPNEXT)"
    p.font.name = FONT; p.font.size = Pt(9.5); p.font.bold = True; p.font.color.rgb = ORANGE

    add_node(s4, 0.55, 5.55, 4.35, 1.25, "Debt Follow Up [CUSTOM]", "customer → Customer  |  invoice → Sales Invoice\ncredit_score · risk_tier · recommended_tone\nGuardrails: promise_date · dispute_reason · status", ORANGE, ORANGE, WHITE)
    add_arrow(s4, 5.05, 6.05, 0.42, 0.26, ORANGE)
    add_node(s4, 5.62, 5.55, 4.25, 1.25, "Reminder Event [CON · CUSTOM]", "1:N · tone_level · subject · ai_rationale\napproved_by · approved_at · checked_at\nbalance_at_check · send_key · sent_at · outcome", ORANGE_LIGHT, ORANGE)
    add_arrow(s4, 10.02, 6.05, 0.36, 0.26, INDIGO)
    add_node(s4, 10.50, 5.55, 2.29, 1.25, "AI Agent + Mailpit", "REST API · RAG Chính sách\nGemini / NLG · SMTP", INDIGO, INDIGO, WHITE)

    # =========================================================================
    # SLIDE 5: CUSTOM DOCTYPES & LUỒNG TÍCH HỢP AI AGENT (CUỐI KỲ)
    # =========================================================================
    s5 = prs.slides.add_slide(blank)
    set_bg(s5)
    add_header(
        s5,
        "Mở rộng Cuối kỳ · ERPNext + AI Agent",
        "Ứng dụng Custom DocType trong Quy trình Nhắc nợ AI Có Kiểm Soát",
        "AI hỗ trợ phân tích tín nhiệm & soạn thảo theo 4 cấp độ ngôn ngữ — Con người phê duyệt — Hệ thống kiểm tra lại số dư trước gửi",
        5,
    )

    add_card(
        s5, 0.55, 1.60, 5.85, 5.25,
        "Vì sao phải tạo 2 Custom DocTypes mới?",
        [
            "ERPNext chuẩn chỉ quản lý số dư hóa đơn, chưa có nơi lưu điểm uy tín khách nợ, cam kết trả nợ (Promise-to-Pay), lý do tranh chấp hay vết kiểm tra trước khi gửi AI.",
            "Debt Follow Up (DFU-2026-####): Gắn 1:1 với mỗi hóa đơn quá hạn; lưu credit_score (0–100), risk_tier (A/B/C/D), recommended_tone và 3 cờ chặn an toàn (Disputed / Promised / Khách báo đã CK).",
            "Reminder Event (Child Table): Lưu lịch sử từng lần AI soạn nháp, người phê duyệt (approved_by), số dư kiểm tra sống ngay lúc gửi (balance_at_check) và khóa chống gửi trùng (send_key).",
            "→ Lợi ích: Mọi bằng chứng kiểm toán nằm ngay trong CSDL ERPNext, không bị phân tán ở ứng dụng ngoài.",
        ],
        accent=ORANGE, bg=ORANGE_LIGHT, border=ORANGE_BORDER, badge="Thiết kế mở rộng ERPNext", title_size=14.5, body_size=11,
    )

    add_card(
        s5, 6.65, 1.60, 6.14, 2.50,
        "4 Hạng Tín nhiệm ↔ 4 Cấp độ Ngôn ngữ (Thực chạy)",
        [
            "Hạng A (86.8đ · An Phát, trễ 6 ngày) → SOFT (Mềm dẻo, giữ quan hệ VIP).",
            "Hạng B (78.2đ · Minh Phát, trả 1 phần, trễ 19 ngày) → FIRM (Chuyên nghiệp).",
            "Hạng C (42.5đ · Đại Nam, hay trả chậm, trễ 38 ngày) → WARNING (Cảnh báo 48h).",
            "Hạng D (5.0đ · Hưng Thịnh, thất hứa, trễ 68 ngày) → ESCALATED (Pháp chế 24h).",
        ],
        accent=INDIGO, bg=INDIGO_LIGHT, border=INDIGO_BORDER, badge="Credit Scoring + AI Drafting", title_size=13.5, body_size=10.5,
    )

    add_card(
        s5, 6.65, 4.30, 6.14, 2.55,
        "4 Lớp Kiểm soát An toàn trước khi Gửi Email",
        [
            "RAG Căn cứ Chính sách & Hợp đồng: AI trích dẫn điều khoản CS-TD-2026 / phụ lục hợp đồng, không tự bịa số liệu.",
            "Guardrails + Data Quality Gate: Tự chặn gửi khi hóa đơn Tranh chấp (Tâm Đức), còn hạn Cam kết, Khách báo đã CK hoặc thiếu email.",
            "Pre-send Live Balance Check: Kiểm tra lại số dư ERPNext ngay lúc bấm gửi — nếu vừa đối soát xong (= 0 VND) sẽ tự hủy (Skipped - Paid).",
            "Idempotency (send_key): Chặn gửi trùng trong ngày; email gửi thật tới Mailpit (:8025).",
        ],
        accent=TEAL, bg=TEAL_LIGHT, border=TEAL_BORDER, badge="Human-in-the-loop Control", title_size=13.5, body_size=10.2,
    )

    # =========================================================================
    # SLIDE 6: PHÂN ĐỊNH RẠCH RÒI — DÙNG SẴN ERPNEXT VS NHÓM CUSTOM
    # =========================================================================
    s6 = prs.slides.add_slide(blank)
    set_bg(s6)
    add_header(
        s6,
        "Tổng kết Kiến trúc · Chuẩn bị Phản biện",
        "Phân định rõ: Kiến trúc có sẵn của ERPNext vs Phần Nhóm Custom",
        "Minh chứng nhóm tận dụng đúng chuẩn nền tảng ERP mã nguồn mở và tập trung phát triển giá trị lõi về đối soát & AI",
        6,
    )

    add_card(
        s6, 0.55, 1.62, 5.95, 4.48,
        "Tận dụng có sẵn (Frappe / ERPNext v15)",
        [
            "Hạ tầng Bench Docker: MariaDB, Redis Cache/Queue, Nginx, WebSocket, Scheduler, Workers.",
            "Cơ chế lõi: REST API tự động, RBAC phân quyền, Submit/Cancel khóa sổ, Track Changes, Credit Limit.",
            "DocType Kế toán AR/AP: Company (VND), Customer, Supplier, Contact, Item, Sales Invoice + Payment Schedule, Purchase Invoice.",
            "DocType Thanh toán & Ngân hàng: Payment Entry + Payment Entry Reference, Bank Account, Bank Transaction + Bank Transaction Payments.",
            "DocType Ngân sách Dự án: Project, Cost Center, Budget + Budget Account (Warn/Stop).",
        ],
        accent=TEAL, bg=TEAL_LIGHT, border=TEAL_BORDER, badge="Standard · Không viết lại kế toán", title_size=14.5, body_size=11,
    )

    add_card(
        s6, 6.83, 1.62, 5.95, 4.48,
        "Nhóm tự Custom & Phát triển mới",
        [
            "2 Custom DocTypes trong ERPNext: Debt Follow Up và bảng con Reminder Event (xuất chuẩn Frappe App JSON).",
            "Script khởi tạo tự động doanh nghiệp VND & bộ dữ liệu kịch bản 4 hạng tín nhiệm (seed_erpnext.py).",
            "Auto Bank Reconciliation Engine: Đọc CSV Vietcombank, chuẩn hóa tiếng Việt, khớp 3 nhóm và hạch toán 1 chạm lên ERPNext.",
            "AI Debt Agent (FastAPI + Gemini / Fallback NLG): Chấm điểm uy tín 0–100, RAG Chính sách/Hợp đồng, soạn thư 4 cấp độ ngôn ngữ.",
            "Kiểm soát 6 bước (Data Gate, Guardrails, Pre-send Balance Check, send_key) + React Control Tower 6 phân hệ tiếng Việt.",
        ],
        accent=ORANGE, bg=ORANGE_LIGHT, border=ORANGE_BORDER, badge="Custom · Giá trị đóng góp của nhóm", title_size=14.5, body_size=11,
    )

    add_banner(
        s6, 0.55, 6.28, 12.24, 0.65,
        "Hệ thống đã triển khai & kiểm thử thực tế 100%:  ERPNext Desk (:8080)  ·  Control Tower (:5173)  ·  AI API (:8000)  ·  Mailpit (:8025)",
        bg=NAVY, fg=WHITE, size=11.5,
    )

    prs.save(str(out_path))
    print(f"Saved presentation: {out_path} ({len(prs.slides)} slides)")


if __name__ == "__main__":
    out = Path(__file__).resolve().parent.parent / "Kien-truc-Frappe-ERPNext-DocType-Du-an.pptx"
    build_slides(out)
