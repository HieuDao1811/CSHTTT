# VietTech ERP + AI: Nền tảng Tự động hóa Đối soát Tài chính & Thu hồi Công nợ Doanh nghiệp (ERPNext v15 + AI Agent)

Nền tảng quản trị tài chính và thu hồi công nợ tự động tích hợp **Frappe / ERPNext v15** làm nguồn dữ liệu kế toán chuẩn duy nhất (Single Source of Truth) cùng **AI Agent** đánh giá tín nhiệm, soạn thư nhắc nợ đa cấp độ và kiểm soát an toàn nhiều lớp.

---

## 1. Kiến trúc Hệ thống (Single Source of Truth = ERPNext)

- **Frappe / ERPNext v15 (Docker Stack · `http://localhost:8080`)**:
  - Lưu trữ toàn bộ chứng từ kế toán chuẩn (`Company` VND, `Customer`, `Supplier`, `Sales Invoice` kèm `Payment Schedule`, `Purchase Invoice`, `Payment Entry`, `Bank Account`, `Bank Transaction`, `Project`, `Cost Center`, `Budget`).
  - Cài đặt **5 Custom DocTypes mở rộng** ngay trong ERPNext (`frappe_app/debt_collection/` — khớp 100% sơ đồ DocType):
    - `Debt Follow Up`: `customer`, `invoice`, `status` (gồm `Pending Approval`), `assigned_to`, `promise_date`, `dispute_reason`, `credit_score`, `risk_tier`, `recommended_tone`, `overdue_days`, `outstanding_amount`, `reminder_events`.
    - `Reminder Event` (Child Table): `tone_level`, `subject`, `draft_body`, `ai_rationale`, `ai_provider`, `approved_by`, `approved_at`, `checked_at`, `balance_at_check`, `send_key`, `sent_at`, `outcome` (gồm `Pending Approval`, `Rejected`).
    - `Debt Policy` (**Single DocType**): Cấu hình chung toàn công ty (`aging_buckets`, `reminder_cooldown`, `enable_ai_draft`, `llm_model`, ngưỡng quá hạn SOFT/FIRM/WARNING, công tắc Guardrails, và **lịch Cron quét tuổi nợ hằng ngày**: `enable_daily_cron`, `daily_scan_time`, `scan_timezone`, `last_auto_scan_at`, `last_auto_scan_summary`).
    - `Reconciliation Rule`: Quy tắc đối soát ngân hàng (`regex_pattern`, `min_confidence`, `tolerance_amount`, `auto_submit`) điều khiển tự động đối soát hàng loạt theo chính sách.
    - `Debt Policy Document`: Kho tài liệu chính sách & hợp đồng RAG động (`doc_code`, `title`, `category`, `customer`, `tones`, `keywords`, `excerpt`, hỗ trợ upload file `.txt`/`.md`) để AI trích dẫn có căn cứ và cô lập hợp đồng riêng theo từng khách hàng.
  - **Cổng Khách hàng 2 chiều Độc lập (Magic Link HMAC-SHA256 — Chuẩn MISA / Stripe)**: Tách hoàn toàn khỏi thanh menu nội bộ của nhân viên/quản lý. Mỗi email nhắc nợ (hoặc nút **Link KH** ngay trên từng hóa đơn AR & hồ sơ công nợ) tạo liên kết bảo mật `http://localhost:5173/?portal=<invoice>&token=<HMAC>` chỉ mở đúng hóa đơn đó không cần đăng nhập; khách hàng xem số dư, cú pháp chuyển khoản Vietcombank và gửi phản hồi (*Báo đã chuyển khoản / Hẹn ngày trả / Khiếu nại tranh chấp*) đồng bộ ngược về ERPNext `Debt Follow Up` & tự kích hoạt Guardrail AI!
  - **Xuất Báo cáo Quản lý (CSV chuẩn Excel UTF-8 BOM)**: Xuất trực tiếp Báo cáo Tuổi nợ AR Aging, Nhật ký Thu hồi Công nợ AI và Báo cáo Ngân sách Dự án.
  - **Kiểm thử tự động (`pytest` + `verify_e2e.py`)**: Chạy `backend\.venv\Scripts\pytest.exe -v backend\tests`.
  - **Nguyên tắc kiểm soát kế toán**: Không bao giờ dùng phản hồi AI làm số dư kế toán. Mọi số dư phải thu/phải trả, phân bổ thanh toán và đối soát đều được hạch toán trực tiếp trên ERPNext.
- **External AI Agent & Financial Automation Backend (FastAPI · `http://localhost:8000`)**:
  - Kết nối ERPNext qua Frappe REST API (Token/Session Auth).
  - **Đối soát Ngân hàng tự động (CSV / Excel `.xlsx` / Webhook Real-time + Frappe Private Files)**: Nhập sao kê CSV hoặc Excel `.xlsx` (tự nhận diện tiêu đề tiếng Việt/Anh & bỏ qua dòng thông tin đầu trang, tải mẫu `GET /api/bank-reconciliation/sample-template.xlsx`, tự lưu bản gốc vào **Frappe Core DocType `File` (`is_private=1`)** để kiểm toán), hoặc nhận biến động số dư real-time qua `POST /api/bank-reconciliation/webhook` (hỗ trợ JSON chuẩn, **SePay**, **Casso**, bảo vệ bằng `BANK_WEBHOOK_SECRET`) → tạo `Bank Transaction` trên ERPNext → tự động chấm điểm & đối soát theo `Reconciliation Rule` (`EXACT`, `PARTIAL`, ngoại lệ) → tạo `Payment Entry` & liên kết `Bank Transaction Payments`.
  - **Chấm điểm Tín nhiệm Khách nợ (Credit Scoring 0–100, Hạng A–D)**: Phân tích tỷ lệ thanh toán đúng hạn, số ngày trễ trung bình, tuổi nợ quá hạn, tỷ lệ sử dụng hạn mức tín dụng và lịch sử thất hứa cam kết trực tiếp từ ERPNext.
  - **AI Agent Soạn thư Nhắc nợ 4 Cấp độ Ngôn ngữ**:
    - `SOFT` (Cấp 1 – Mềm dẻo, thiện chí)
    - `FIRM` (Cấp 2 – Chuyên nghiệp, rõ ràng, ghi nhận thanh toán từng phần)
    - `WARNING` (Cấp 3 – Cảnh báo nghiêm khắc, hạn 48h & cảnh báo khóa hạn mức)
    - `ESCALATED` (Cấp 4 – Cảnh báo cuối & chuyển bộ phận pháp chế)
    - Hỗ trợ **Google Gemini (`google-genai` SDK, `gemini-4-hydrogen`)** khi cấu hình `GEMINI_API_KEY`, và tích hợp sẵn **Vietnamese Financial NLG Engine Fallback** chạy hoàn chỉnh 100% không cần API key.
  - **Xác thực & Phân quyền Phê duyệt 2 cấp (Real ERPNext User + HMAC-SHA256 Signed Bearer Token)**:
    - Đăng nhập thật qua Frappe Auth (`/api/method/login` trên `POST /api/auth/login`), lấy đúng vai trò từ DocType `User` trên ERPNext và cấp phiên **HMAC-SHA256 Signed Bearer Token** (hạn 12 giờ).
    - **Cấp 1 (`Accounts User` — Maker):** Lập bản nháp AI và gửi yêu cầu phê duyệt (`Pending Approval`), bị chặn `403 Forbidden` nếu thử tự duyệt gửi, từ chối duyệt, hoặc thay đổi Chính sách / Rule / Tài liệu RAG / cấu hình SMTP–IMAP.
    - **Cấp 2 (`Accounts Manager` / `System Manager` — Checker):** Phê duyệt & Gửi Email (tự động đính kèm **PDF `Sales Invoice`** xuất từ ERPNext Print Format, gắn `Reply-To` về hộp thư IMAP công ty, lưu đúng tài khoản `User` thật vào `Reminder Event`), Từ chối trả về `Draft Ready`, và toàn quyền cấu hình Chính sách / Rule / RAG / SMTP–IMAP (lưu bền vào `.env` kèm nút **Test kết nối SMTP/IMAP**).
  - **Lịch Cron Quét Tuổi nợ Định kỳ (APScheduler `CronTrigger` ↔ ERPNext `Debt Policy`)**: Tự chạy cố định hằng ngày (mặc định `07:00` múi giờ `Asia/Ho_Chi_Minh`), lưu bền cấu hình & kết quả lần quét gần nhất lên `Debt Policy`, hỗ trợ bấm chạy quét ngay (`POST /api/system/scheduler/run-now`).
  - **Đọc Email Phản hồi Khách hàng qua IMAP thật & Chạy ngầm định kỳ (`POST /api/system/imap/sync` + `APScheduler`)**: Kết nối hộp thư IMAP SSL thật của công ty (VD: `imap.gmail.com:993` + Gmail App Password), **tự động chạy ngầm định kỳ** (mặc định mỗi `2` phút qua `IMAP_POLL_INTERVAL_MINUTES=2`, chỉnh trực tiếp trên giao diện hoặc đặt `0` để tắt, có khóa chống chồng lấn), kéo email khách hàng Reply theo mã hóa đơn, tự phân loại (*Tranh chấp / Hẹn ngày trả / Báo đã chuyển khoản*), ghi trực tiếp vào Frappe Core DocType `Communication` + `Reminder Event` (`outcome='Replied'`, chống trùng theo `Message-ID`) và tự kích hoạt Guardrail tạm dừng nhắc nợ.
  - **Kiểm soát An toàn trước khi Gửi (Guardrails & Human-in-the-Loop)**:
    - Tự động tạm dừng nếu hóa đơn đang **Tranh chấp (`dispute_reason`)** hoặc còn hạn **Cam kết thanh toán (`promise_date`)**.
    - **Kiểm tra số dư trực tiếp (`checked_at`, `balance_at_check`)** ngay trước khi gửi SMTP: nếu khách vừa thanh toán/đối soát (`outstanding_amount == 0`), hệ thống lập tức hủy gửi (`Skipped - Paid`) và đóng hồ sơ!
    - **Chống gửi trùng (`send_key`)** theo idempotency key.
- **Mailpit SMTP Sandbox (`http://localhost:8025`)**: Nhận và hiển thị trực quan 100% email HTML/Text nhắc nợ đã gửi để demo sống động.
- **React Financial & AI Control Tower (`http://localhost:5173`)**: Bảng điều khiển trực quan bằng tiếng Việt tích hợp đầy đủ các phân hệ tài chính, đối soát, ngân sách, AI thu hồi công nợ, cổng khách hàng và quản trị chính sách.

---

## 2. Cấu trúc Thư mục Dự án

```text
d:\University\httt\
├── docker-compose.yml              # ERPNext v15 (MariaDB + Redis + Backend + Frontend + Scheduler + Worker) + Mailpit
├── .env / .env.example             # Cấu hình kết nối ERPNext, SMTP Mailpit, Gemini API Key (tùy chọn)
├── start.ps1                       # Script khởi động nhanh toàn bộ hệ thống trên Windows
├── erpnext_setup/
│   ├── seed_erpnext.py             # Tự động hoàn tất Setup Wizard, cài Custom DocTypes & nạp dữ liệu doanh nghiệp VND
│   └── sample_statements/          # File sao kê Vietcombank mẫu khớp mã hóa đơn ERPNext thực tế
├── frappe_app/
│   └── debt_collection/            # Định nghĩa Frappe Custom App (Debt Follow Up & Reminder Event JSON + hooks.py)
├── backend/                        # FastAPI AI Agent & ERPNext REST Connector (port 8000)
└── frontend/                       # React + TypeScript + Tailwind + Recharts Dashboard (port 5173)
```

---

## 3. Hướng dẫn Chạy Dự án

### Cách nhanh nhất (1 lệnh PowerShell)
```powershell
.\start.ps1
```

### Hoặc chạy từng bước thủ công
1. **Khởi động ERPNext v15 & Mailpit:**
   ```powershell
   docker compose up -d
   ```
2. **Nạp cấu hình doanh nghiệp VND, Custom DocTypes & dữ liệu mô phỏng (chạy idempotent):**
   ```powershell
   backend\.venv\Scripts\python.exe erpnext_setup\seed_erpnext.py
   ```
3. **Chạy FastAPI AI Agent Backend:**
   ```powershell
   cd backend
   .\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
   ```
4. **Chạy React Dashboard:**
   ```powershell
   cd frontend
   npm run dev
   ```

### Địa chỉ truy cập & Tài khoản Đăng nhập
| Dịch vụ | URL | Tài khoản |
|---|---|---|
| **Control Tower Dashboard (React)** | http://localhost:5173 | Đăng nhập bằng tài khoản `User` ERPNext bên dưới |
| **ERPNext v15 Desk (Nguồn chuẩn)** | http://localhost:8080 | `Administrator` / `admin` (hoặc 2 tài khoản bên dưới) |
| **Mailpit Email Inbox (Xem thư gửi)** | http://localhost:8025 | Không cần đăng nhập |
| **FastAPI Swagger API Docs** | http://localhost:8000/docs | Không cần đăng nhập |

#### Tài khoản `User` thật trên ERPNext (được tạo tự động bởi `seed_erpnext.py`)
| Tài khoản (Email) | Mật khẩu | Vai trò ERPNext (`Role`) | Quyền thao tác |
|---|---|---|---|
| `nv@viettech.vn` | `VietTech@2026` | `Accounts User` (Cấp 1 · Maker) | Soạn nháp AI & Trình duyệt (`Pending Approval`), **không được tự duyệt gửi** |
| `ql@viettech.vn` | `VietTech@2026` | `Accounts Manager` (Cấp 2 · Checker) | **Phê duyệt & Gửi Email** hoặc **Từ chối trả về sửa** |
| `Administrator` | `admin` | `System Manager` | Toàn quyền quản trị hệ thống |

> *Lưu ý khi kéo code mới về máy:* Chạy lại `backend\.venv\Scripts\python.exe erpnext_setup\seed_erpnext.py` (hoặc `.\start.ps1`) để tự động tạo 2 tài khoản `nv@viettech.vn`, `ql@viettech.vn` và đồng bộ các trường Cron/Workflow mới lên ERPNext.

---

## 4. Luồng Nghiệp vụ Chính

### Phân hệ Quản trị Tài chính & Đối soát (ERPNext Core)
1. **Hóa đơn & AR/AP**: Tab *Hóa đơn AR/AP* → kiểm tra danh sách `Sales Invoice` (gồm hóa đơn chia kỳ `Payment Schedule 50/50` và hóa đơn đã thu một phần của Minh Phát) và `Purchase Invoice`. Bấm mã chứng từ để mở thẳng trên ERPNext Desk.
2. **Tự động Đối soát Ngân hàng**: Tab *Đối soát Ngân hàng* → bấm **Nạp Sao kê Vietcombank Mẫu** → xem hệ thống khớp tự động giao dịch An Phát (95%), thu từng phần Minh Phát, chi trả NCC VietCloud, khớp Hoàng Long theo tên + số tiền và tách riêng 1 giao dịch ngoại lệ không rõ mã hóa đơn → bấm **Xác nhận Đối soát** để hạch toán `Payment Entry` & `Bank Transaction Payments` trên ERPNext.
3. **Phân bổ Ngân sách Dự án**: Tab *Ngân sách Dự án* → xem 3 dự án có `Budget` theo tài khoản chi phí (Dự án AI Debt ở mức cảnh báo >90%). Thử bấm **Ghi nhận chi phí** hoặc **Phân bổ Ngân sách Dự án Mới**.

### Phân hệ AI Thu hồi Công nợ & Cổng Khách hàng (ERPNext + AI Agent)
1. **Chấm điểm Uy tín & Chọn Ngôn ngữ**: Tab *AI Thu hồi Công nợ* → đối chiếu:
   - **Cty CP Công nghệ An Phát** (Hạng A, lịch sử trả đúng hạn 100%, mới trễ 6 ngày) → AI chọn **Cấp 1 – Mềm dẻo**.
   - **Cty TNHH Logistics Minh Phát** (Hạng B, đã trả 20tr/80tr, trễ 19 ngày) → AI chọn **Cấp 2 – Chuyên nghiệp**, nhắc rõ phần đã thanh toán.
   - **Cty CP Xây dựng Đại Nam** (Hạng C, lịch sử trả chậm 26 ngày, quá hạn 38 ngày) → AI chọn **Cấp 3 – Cảnh báo nghiêm khắc**.
   - **Cty CP Đầu tư Hưng Thịnh Group** (Hạng D, thất hứa cam kết, quá hạn 68 ngày) → AI chọn **Cấp 4 – Cảnh báo cuối / Pháp chế**.
2. **Guardrail Tranh chấp**: Chọn **Cty TNHH Thiết bị Y tế Tâm Đức** → hệ thống tự động tạm dừng nhắc nợ do đang có tranh chấp nghiệm thu.
3. **Phê duyệt 2 cấp (Maker – Checker), Kiểm tra Số dư trực tiếp & Gửi Email**:
   - Đăng nhập bằng **`nv@viettech.vn`** / **`VietTech@2026`** (`Accounts User`) → chọn hóa đơn → bấm **AI Tự chọn Giọng & Soạn thư** → chỉnh sửa → bấm **Gửi yêu cầu Phê duyệt (Cấp 1)** (nút duyệt gửi sẽ bị khóa).
   - Đăng xuất và đăng nhập bằng **`ql@viettech.vn`** / **`VietTech@2026`** (`Accounts Manager`) → xem hồ sơ đang `Pending Approval` → bấm **Phê duyệt, Xác minh Số dư & Gửi Email** (hoặc **Từ chối / Trả về sửa**) → mở `http://localhost:8025` xem email HTML đã gửi và kiểm tra bảng con `Reminder Event` ngay trong DocType `Debt Follow Up` trên ERPNext!
4. **Kiểm chứng Chặn gửi khi vừa Đối soát xong**: Đối soát khoản 55 triệu của **Hoàng Long** ở tab *Đối soát Ngân hàng*, sau đó thử bấm gửi thư cho Hoàng Long → hệ thống kiểm tra số dư trực tiếp từ ERPNext (= 0 VND) và tự động hủy gửi (`Skipped - Paid`).
