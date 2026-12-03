import { useEffect, useState } from 'react'
import { CheckCircle2, ExternalLink, KeyRound, Mail, RefreshCw, Server, XCircle } from 'lucide-react'
import { api } from '../api/client'
import type { SystemStatus } from '../types'

export default function SystemGuidePage() {
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [messages, setMessages] = useState<any[]>([])
  const [geminiKey, setGeminiKey] = useState('')
  const [geminiModel, setGeminiModel] = useState('gemini-4-hydrogen')
  const [notice, setNotice] = useState<string | null>(null)

  const load = async () => {
    try {
      const [st, mp] = await Promise.all([api.getSystemStatus(), api.getMailpitMessages()])
      setStatus(st)
      setGeminiModel(st.ai_engine.gemini_model)
      setMessages(mp.messages || [])
    } catch (e: any) {
      setNotice(`Lỗi kiểm tra hệ thống: ${e.message}`)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const updated = await api.updateSystemConfig({
        gemini_api_key: geminiKey,
        gemini_model: geminiModel,
      })
      setStatus(updated)
      setNotice(`Đã cập nhật AI Engine: ${updated.ai_engine.active_provider}`)
      setGeminiKey('')
    } catch (err: any) {
      setNotice(`Lỗi cấu hình: ${err.message}`)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Kiến trúc Frappe/ERPNext & Kịch bản Demo</h1>
          <p className="text-sm text-slate-500">
            Nhóm thực hiện: <strong>Đào Hữu Hiếu · Bùi Văn Tân · Trương Hoài Nhân</strong> — Chủ đề 5: Tự động hóa Đối soát Tài chính & Thu hồi Công nợ
          </p>
        </div>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" /> Kiểm tra lại
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">{notice}</div>
      )}

      {/* Service Health Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500">Frappe / ERPNext v15</span>
            {status?.erpnext.connected ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            ) : (
              <XCircle className="h-5 w-5 text-rose-500" />
            )}
          </div>
          <div className="mt-2 font-bold text-slate-900">{status?.erpnext.company || 'VietTech Solutions Co., Ltd'}</div>
          <div className="mt-1 text-xs text-slate-500">Site: {status?.erpnext.site} · Tiền tệ: {status?.erpnext.currency}</div>
          <a
            href={status?.erpnext.url || 'http://localhost:8080'}
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
          >
            Mở giao diện ERPNext ({status?.erpnext.url}) <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500">Mailpit SMTP Sandbox</span>
            {status?.mailpit.connected ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            ) : (
              <XCircle className="h-5 w-5 text-rose-500" />
            )}
          </div>
          <div className="mt-2 font-bold text-slate-900">{status?.mailpit.messages_count ?? 0} email đã gửi</div>
          <div className="mt-1 text-xs text-slate-500">SMTP: {status?.mailpit.smtp}</div>
          <a
            href="http://localhost:8025"
            target="_blank"
            rel="noreferrer"
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:underline"
          >
            Mở Hộp thư Mailpit (localhost:8025) <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500">AI Debt Collection Engine</span>
            <Server className="h-5 w-5 text-indigo-600" />
          </div>
          <div className="mt-2 text-sm font-bold text-slate-900">{status?.ai_engine.active_provider}</div>
          <div className="mt-1 text-xs text-slate-500">
            API Docs:{' '}
            <a href="http://localhost:8000/docs" target="_blank" rel="noreferrer" className="text-indigo-600 underline">
              localhost:8000/docs
            </a>
          </div>
        </div>
      </div>

      {/* Optional Gemini Key Config */}
      <form onSubmit={handleSaveAiConfig} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-indigo-600" />
          <h2 className="text-base font-bold text-slate-900">Cấu hình Google Gemini API (Tùy chọn)</h2>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Hệ thống đã tích hợp sẵn bộ tạo ngôn ngữ tài chính tiếng Việt (Fallback Engine) hoạt động 100% không cần khóa API. Nếu bạn nhập GEMINI_API_KEY, AI Agent sẽ tự động nâng cấp sang gọi Google Gemini (<code className="rounded bg-slate-100 px-1">google-genai</code> SDK).
        </p>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <input
            type="password"
            value={geminiKey}
            onChange={(e) => setGeminiKey(e.target.value)}
            placeholder="Nhập GEMINI_API_KEY (để trống nếu dùng Fallback)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="text"
            value={geminiModel}
            onChange={(e) => setGeminiModel(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">
            Áp dụng Cấu hình AI
          </button>
        </div>
      </form>

      {/* Recent Sent Emails in Mailpit */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">Email nhắc nợ đã gửi gần đây (Mailpit)</h2>
          </div>
          <a href="http://localhost:8025" target="_blank" rel="noreferrer" className="text-xs font-semibold text-sky-600 hover:underline">
            Xem tất cả trên Mailpit →
          </a>
        </div>
        {messages.length === 0 ? (
          <p className="text-xs text-slate-500">Chưa có email nào được gửi. Hãy sang tab AI Thu hồi Công nợ để duyệt và gửi email đầu tiên!</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {messages.slice(0, 6).map((m: any) => (
              <div key={m.ID} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <div>
                  <div className="font-semibold text-slate-900">{m.Subject}</div>
                  <div className="text-xs text-slate-500">
                    Tới: {m.To?.map((t: any) => t.Address).join(', ')}
                  </div>
                </div>
                <span className="text-xs text-slate-400">{new Date(m.Created).toLocaleString('vi-VN')}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Demo Walkthrough Script */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-5">
          <h3 className="font-bold text-sky-900">Kịch bản Demo GIỮA KỲ (Nghiên cứu & Mô phỏng ERPNext)</h3>
          <ol className="mt-2.5 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-slate-700">
            <li>
              <strong>Hệ thống Hóa đơn & AR/AP:</strong> Vào tab <em>Hóa đơn AR/AP</em> → xem Sales Invoice (có hóa đơn chia kỳ Payment Schedule 50/50, thu từng phần Minh Phát) & Purchase Invoice, bấm link mở trực tiếp chứng từ trên ERPNext (<code>localhost:8080</code>).
            </li>
            <li>
              <strong>Tự động Đối soát Ngân hàng:</strong> Vào tab <em>Đối soát Ngân hàng</em> → bấm <strong>Nạp Sao kê Vietcombank Mẫu</strong> → xem thuật toán tự khớp độ tin cậy cao (An Phát 95%, Minh Phát thu 1 phần, VietCloud AP, Hoàng Long khớp theo tên+số tiền, và 1 giao dịch ngoại lệ không khớp) → bấm <strong>Xác nhận Đối soát</strong> để tạo <code>Payment Entry</code> & liên kết <code>Bank Transaction Payments</code> trực tiếp trên ERPNext.
            </li>
            <li>
              <strong>Phân bổ Ngân sách Dự án:</strong> Vào tab <em>Ngân sách Dự án</em> → xem 3 dự án (dự án AI Debt đã đạt ~93% mức Cảnh báo), thử <strong>Ghi nhận chi phí</strong> hoặc <strong>Phân bổ Ngân sách mới</strong> trực tiếp vào DocType <code>Budget</code> của ERPNext.
            </li>
          </ol>
        </div>

        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-5">
          <h3 className="font-bold text-indigo-900">Kịch bản Demo CUỐI KỲ (ERPNext + AI Agent Thu hồi Công nợ)</h3>
          <ol className="mt-2.5 list-decimal space-y-2 pl-5 text-xs leading-relaxed text-slate-700">
            <li>
              <strong>Phân tích Uy tín Khách nợ (Credit Scoring):</strong> Vào tab <em>AI Thu hồi Công nợ</em> → so sánh <strong>An Phát</strong> (Hạng A ~90đ, quá hạn 6 ngày → <strong>Mềm dẻo</strong>) vs <strong>Đại Nam</strong> (Hạng C, hay trả trễ → <strong>Cảnh báo</strong>) vs <strong>Hưng Thịnh</strong> (Hạng D, thất hứa cam kết, quá hạn 68 ngày → <strong>Cảnh báo cuối/Pháp chế</strong>).
            </li>
            <li>
              <strong>Guardrail bảo vệ (Tranh chấp & Cam kết):</strong> Chọn <strong>Tâm Đức</strong> (đang có <code>dispute_reason</code> trên ERPNext <code>Debt Follow Up</code>) → AI tự động tạm dừng, không gửi nhắc nợ gây mất lòng khách hàng.
            </li>
            <li>
              <strong>Human-in-the-loop & Kiểm tra số dư trước gửi:</strong> Chọn <strong>An Phát</strong> hoặc <strong>Hưng Thịnh</strong> → bấm <strong>AI Tự chọn Giọng & Soạn thư</strong> → duyệt và gửi → mở <strong>Mailpit (<code>localhost:8025</code>)</strong> xem email thực tế đã gửi và kiểm tra bảng con <code>Reminder Event</code> ngay trên ERPNext!
            </li>
            <li>
              <strong>Chặn gửi khi vừa đối soát xong:</strong> Thử đối soát khoản 55tr của <strong>Hoàng Long</strong> ở tab Đối soát Ngân hàng, sau đó bấm Gửi thư cho Hoàng Long → hệ thống kiểm tra số dư ERPNext = 0 VND và tự động <strong>HỦY GỬI (Skipped - Paid)</strong>!
            </li>
          </ol>
        </div>
      </div>
    </div>
  )
}
