import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  Bot,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Mail,
  PauseCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { api } from '../api/client'
import type { DebtFollowUpItem } from '../types'
import { formatVND, tierBadge, toneStyle } from '../utils/format'

const TONES = ['SOFT', 'FIRM', 'WARNING', 'ESCALATED'] as const

export default function DebtAgentPage() {
  const [items, setItems] = useState<DebtFollowUpItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [sending, setSending] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null)

  // Composer state
  const [tone, setTone] = useState<string>('SOFT')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [rationale, setRationale] = useState('')
  const [provider, setProvider] = useState('')
  const [forceResend, setForceResend] = useState(false)

  // Guardrail inputs
  const [promiseDate, setPromiseDate] = useState('')
  const [disputeReason, setDisputeReason] = useState('')

  const load = async (keepSelection = true) => {
    setLoading(true)
    try {
      const res = await api.getDebtFollowUps()
      setItems(res.items)
      if (!keepSelection || !selectedId) {
        if (res.items.length > 0) selectItem(res.items[0])
      } else {
        const refreshed = res.items.find((x) => x.invoice_name === selectedId)
        if (refreshed) selectItem(refreshed)
      }
    } catch (e: any) {
      setNotice({ type: 'err', text: `Lỗi tải Debt Follow Up từ ERPNext: ${e.message}` })
    } finally {
      setLoading(false)
    }
  }

  const selectItem = (item: DebtFollowUpItem) => {
    setSelectedId(item.invoice_name)
    setTone(item.recommended_tone || 'SOFT')
    setPromiseDate(item.promise_date || '')
    setDisputeReason(item.dispute_reason || '')
    const lastEvent = item.reminder_events?.[item.reminder_events.length - 1]
    if (lastEvent && lastEvent.draft_body) {
      setSubject(lastEvent.subject || '')
      setBody(lastEvent.draft_body || '')
      setRationale(lastEvent.ai_rationale || item.last_ai_analysis || '')
      setProvider(lastEvent.ai_provider || '')
      setTone(lastEvent.tone_level || item.recommended_tone)
    } else {
      setSubject('')
      setBody('')
      setRationale(item.last_ai_analysis || '')
      setProvider('')
    }
  }

  useEffect(() => {
    load(false)
  }, [])

  const selected = items.find((i) => i.invoice_name === selectedId) || null

  const handleScanAll = async () => {
    setScanning(true)
    setNotice(null)
    try {
      const res = await api.scanAndDraftAll()
      setNotice({
        type: 'ok',
        text: `AI Agent đã quét ${res.scanned_count} hồ sơ ERPNext: tạo mới ${res.newly_drafted_count} bản nháp nhắc nợ, tự động tạm dừng ${res.paused_by_guardrails_count} hồ sơ do có Tranh chấp/Cam kết!`,
      })
      await load(true)
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    } finally {
      setScanning(false)
    }
  }

  const handleDraft = async (overrideTone?: string) => {
    if (!selected) return
    setDrafting(true)
    setNotice(null)
    try {
      const res = await api.draftReminder({
        invoice_name: selected.invoice_name,
        tone_override: overrideTone,
      })
      if (res.blocked) {
        setNotice({ type: 'warn', text: `Guardrail bảo vệ đã tạm dừng soạn nhắc nợ: ${res.guardrail.message}` })
      } else {
        setTone(res.tone_level)
        setSubject(res.subject)
        setBody(res.body)
        setRationale(res.rationale)
        setProvider(res.provider)
        setNotice({
          type: 'ok',
          text: `AI (${res.provider}) đã soạn thư cấp độ ${res.tone_level} và lưu bản nháp vào ERPNext ${res.follow_up_name}!`,
        })
        await load(true)
      }
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    } finally {
      setDrafting(false)
    }
  }

  const handleSaveGuardrail = async (mode: 'promise' | 'dispute' | 'claimed' | 'clear') => {
    if (!selected) return
    try {
      if (mode === 'promise') {
        await api.updateGuardrail({ invoice_name: selected.invoice_name, promise_date: promiseDate, status: 'Promised' })
        setNotice({ type: 'ok', text: `Đã lưu cam kết thanh toán (${promiseDate}) lên ERPNext ${selected.follow_up_name}. AI sẽ tạm dừng nhắc nợ.` })
      } else if (mode === 'claimed') {
        await api.updateGuardrail({
          invoice_name: selected.invoice_name,
          dispute_reason: '[KH BÁO ĐÃ CK] Khách hàng báo đã chuyển khoản — chờ kế toán kiểm tra sao kê ngân hàng.',
          status: 'Paused',
        })
        setNotice({ type: 'warn', text: `Đã tạm dừng nhắc nợ ${selected.invoice_name} (Khách báo chuyển tiền — chờ xác minh sao kê theo Slide 15).` })
      } else if (mode === 'dispute') {
        await api.updateGuardrail({ invoice_name: selected.invoice_name, dispute_reason: disputeReason, status: 'Disputed' })
        setNotice({ type: 'warn', text: `Đã đánh dấu Tranh chấp lên ERPNext ${selected.follow_up_name}. AI tự động chặn gửi thư nhắc nợ.` })
      } else {
        await api.updateGuardrail({ invoice_name: selected.invoice_name, promise_date: '', dispute_reason: '', status: 'Open' })
        setNotice({ type: 'ok', text: `Đã gỡ tạm dừng (Tranh chấp/Cam kết/Chờ xác minh) trên ERPNext ${selected.follow_up_name}.` })
      }
      await load(true)
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    }
  }

  const handleApproveAndSend = async () => {
    if (!selected || !subject || !body) {
      setNotice({ type: 'warn', text: 'Vui lòng bấm "AI Soạn Thư Nhắc Nợ" trước khi phê duyệt gửi.' })
      return
    }
    setSending(true)
    setNotice(null)
    try {
      const res = await api.approveAndSend({
        follow_up_name: selected.follow_up_name,
        invoice_name: selected.invoice_name,
        tone_level: tone,
        subject,
        body,
        approved_by: 'Administrator',
        force_new_send_key: forceResend,
      })
      setNotice({
        type: res.sent ? 'ok' : 'warn',
        text: res.message,
      })
      await load(true)
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold text-slate-900">AI Agent Thu hồi Công nợ Thông minh</h1>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-700">ERPNext + AI</span>
          </div>
          <p className="text-sm text-slate-500">
            Kiểm tra kỳ hạn từ ERPNext → Chấm điểm uy tín khách nợ → Chọn cấp độ ngôn ngữ tối ưu → Phê duyệt & Kiểm tra số dư trực tiếp trước khi gửi
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleScanAll}
            disabled={scanning}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            <Bot className={`h-4 w-4 ${scanning ? 'animate-bounce' : ''}`} />
            {scanning ? 'AI đang quét ERPNext...' : 'Quét Quá hạn & AI Soạn hàng loạt'}
          </button>
          <a
            href="http://localhost:8025"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Mail className="h-4 w-4 text-sky-600" /> Hộp thư Mailpit <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button
            onClick={() => load(true)}
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            notice.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : notice.type === 'warn'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Đóng
          </button>
        </div>
      )}

      {/* Slide 13: 6-Step Controlled Reminder Pipeline */}
      <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm md:grid-cols-6">
        {[
          ['1', 'Xác minh công nợ', 'Số dư & hạn ERPNext'],
          ['2', 'Điều kiện & Dữ liệu', 'Loại trừ tranh chấp / thiếu email'],
          ['3', 'AI Soạn thảo + RAG', '4 cấp độ & căn cứ chính sách'],
          ['4', 'Con người duyệt', 'Chỉnh sửa / Phê duyệt'],
          ['5', 'Kiểm tra trước gửi', 'Live balance & send_key'],
          ['6', 'Gửi & Lưu vết', 'Mailpit + Reminder Event'],
        ].map(([num, title, sub]) => (
          <div key={num} className="rounded-lg bg-slate-50 px-2.5 py-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-700">
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-indigo-600 text-[10px] text-white">{num}</span>
              {title}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">{sub}</div>
          </div>
        ))}
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Debt Follow Up Queue */}
        <div className="space-y-2.5 lg:col-span-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Hồ sơ Debt Follow Up trên ERPNext ({items.length})
          </div>
          {items.map((item) => {
            const isSelected = selected?.invoice_name === item.invoice_name
            const t = toneStyle(item.recommended_tone)
            const sentCount = item.reminder_events?.filter((e) => e.outcome === 'Sent').length || 0
            return (
              <div
                key={item.follow_up_name}
                onClick={() => selectItem(item)}
                className={`cursor-pointer rounded-xl border p-3.5 transition ${
                  isSelected
                    ? 'border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-200'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">{item.customer}</div>
                    <div className="font-mono text-xs text-slate-500">
                      {item.invoice_name} · {item.follow_up_name}
                    </div>
                  </div>
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-bold ${tierBadge(item.risk_tier)}`}>
                    {item.credit_score} đ
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900">{formatVND(item.outstanding_amount)}</span>
                  {item.status === 'Resolved' ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Đã tất toán
                    </span>
                  ) : (
                    <span className="font-semibold text-rose-600">Quá hạn {item.overdue_days} ngày</span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${t.badge}`}>{t.label}</span>
                  {item.guardrail && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                      <PauseCircle className="h-3 w-3" /> {item.guardrail.reason_code === 'DISPUTED' ? 'Tranh chấp' : 'Đã cam kết'}
                    </span>
                  )}
                  {item.is_partial && (
                    <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-800">Đã thu 1 phần</span>
                  )}
                  {sentCount > 0 && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                      Đã gửi ({sentCount})
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {/* Right: Credit Analysis + Guardrails + AI Composer + Audit Trail */}
        <div className="space-y-5 lg:col-span-8">
          {!selected ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center text-slate-500">
              Chọn một hồ sơ công nợ bên trái để phân tích uy tín và soạn thảo thư nhắc nợ AI.
            </div>
          ) : (
            <>
              {/* Creditworthiness Card */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-slate-900">{selected.customer}</h2>
                      <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${tierBadge(selected.risk_tier)}`}>
                        {selected.credit_profile?.tier_label || selected.risk_tier}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span>Email: {selected.customer_email}</span>
                      <a href={selected.erpnext_follow_up_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline">
                        Mở {selected.follow_up_name} trên ERPNext <ExternalLink className="h-3 w-3" />
                      </a>
                      <a href={selected.erpnext_invoice_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline">
                        Mở {selected.invoice_name} <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-slate-500">Điểm Tín nhiệm Khách nợ</div>
                    <div className="text-3xl font-extrabold text-indigo-700">{selected.credit_score}<span className="text-sm font-normal text-slate-400">/100</span></div>
                  </div>
                </div>

                {/* Financial Snapshot */}
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Số dư ERPNext</div>
                    <div className="mt-0.5 font-bold text-rose-600">{formatVND(selected.outstanding_amount)}</div>
                    {selected.paid_amount > 0 && (
                      <div className="text-[11px] text-emerald-700">Đã trả: {formatVND(selected.paid_amount)}</div>
                    )}
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Đúng hạn lịch sử</div>
                    <div className="mt-0.5 font-bold text-slate-900">{selected.credit_profile?.on_time_rate ?? 0}%</div>
                    <div className="text-[11px] text-slate-500">Trễ TB: {selected.credit_profile?.avg_delay_days ?? 0} ngày</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Hạn mức tín dụng</div>
                    <div className="mt-0.5 font-bold text-slate-900">{selected.credit_profile?.credit_utilization_pct ?? 0}%</div>
                    <div className="text-[11px] text-slate-500">/{formatVND(selected.credit_profile?.credit_limit)}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <div className="text-[11px] text-slate-500">Thất hứa / Tranh chấp</div>
                    <div className="mt-0.5 font-bold text-slate-900">
                      {selected.credit_profile?.broken_promises ?? 0} / {selected.credit_profile?.active_disputes ?? 0}
                    </div>
                    <div className="text-[11px] text-slate-500">Quá hạn: {selected.overdue_days} ngày</div>
                  </div>
                </div>

                {/* Explainable Factors */}
                {selected.credit_profile?.factors && (
                  <div className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {selected.credit_profile.factors.map((f, idx) => (
                      <div key={idx} className="flex items-center justify-between rounded-md border border-slate-100 px-2.5 py-1.5 text-xs">
                        <span className="text-slate-600">{f.factor}: <strong className="text-slate-800">{f.value}</strong></span>
                        <span className={`font-mono font-bold ${f.impact > 0 ? 'text-emerald-600' : f.impact < 0 ? 'text-rose-600' : 'text-slate-400'}`}>
                          {f.impact > 0 ? `+${f.impact}` : f.impact}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Guardrails Bar (Dispute, Promise-to-Pay, Customer Claimed Paid & Data Quality Gate - Slides 15-16) */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                    <CalendarClock className="h-4 w-4 text-amber-600" /> Kiểm soát Ngoại lệ & Cổng Chất lượng Dữ liệu
                  </div>
                  <div className="flex items-center gap-2">
                    {selected.data_quality && (
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          selected.data_quality.passed ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {selected.data_quality.passed ? '✓ Data Quality Gate: Đạt' : '✕ Thiếu dữ liệu đầu vào'}
                      </span>
                    )}
                    <button
                      onClick={() => handleSaveGuardrail('claimed')}
                      className="rounded-lg border border-purple-200 bg-purple-50 px-2.5 py-1 text-[11px] font-semibold text-purple-800 hover:bg-purple-100"
                    >
                      Khách báo đã CK (Chờ xác minh)
                    </button>
                    {selected.guardrail && (
                      <button
                        onClick={() => handleSaveGuardrail('clear')}
                        className="text-xs font-semibold text-indigo-600 hover:underline"
                      >
                        Gỡ tạm dừng
                      </button>
                    )}
                  </div>
                </div>
                {selected.payment_schedule && selected.payment_schedule.length > 0 && (
                  <div className="mb-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                    <span className="font-semibold text-slate-700">Xét hạn theo từng kỳ (Payment Schedule): </span>
                    {selected.payment_schedule.map((ps, i) => (
                      <span key={i} className="mr-3 inline-block text-slate-600">
                        • {ps.description || `Kỳ ${i + 1}`}: <strong>{formatVND(ps.payment_amount)}</strong> (hạn {ps.due_date})
                      </span>
                    ))}
                  </div>
                )}
                {selected.guardrail && (
                  <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                    <AlertOctagon className="h-4 w-4 shrink-0 text-amber-600" />
                    {selected.guardrail.message}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      value={promiseDate}
                      onChange={(e) => setPromiseDate(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      onClick={() => handleSaveGuardrail('promise')}
                      disabled={!promiseDate}
                      className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                    >
                      Lưu Cam kết
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Nhập lý do tranh chấp..."
                      className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                    <button
                      onClick={() => handleSaveGuardrail('dispute')}
                      disabled={!disputeReason.trim()}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Báo Tranh chấp
                    </button>
                  </div>
                </div>
              </div>

              {/* AI Draft Composer & Human-in-the-loop Approval */}
              <div className="rounded-xl border border-indigo-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-5 w-5 text-indigo-600" />
                    <div>
                      <h3 className="font-bold text-slate-900">Soạn thảo Thư Nhắc nợ AI & Phê duyệt Gửi</h3>
                      <p className="text-xs text-slate-500">
                        AI chỉ đề xuất bản nháp — Kế toán rà soát, chọn cấp độ ngôn ngữ và bấm Phê duyệt để kiểm tra số dư trực tiếp trước khi gửi
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => handleDraft(undefined)}
                    disabled={drafting || selected.status === 'Resolved'}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Bot className="h-4 w-4" />
                    {drafting ? 'AI đang phân tích...' : 'AI Tự chọn Giọng & Soạn thư'}
                  </button>
                </div>

                {/* 4 Tone Selector Buttons */}
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {TONES.map((tKey) => {
                    const st = toneStyle(tKey)
                    const active = tone === tKey
                    const isRecommended = selected.recommended_tone === tKey
                    return (
                      <button
                        key={tKey}
                        onClick={() => handleDraft(tKey)}
                        disabled={drafting || selected.status === 'Resolved'}
                        className={`rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                          active ? `${st.badge} ring-2 ring-indigo-300` : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <div className="font-bold">{st.label}</div>
                        {isRecommended && <div className="mt-0.5 text-[10px] font-semibold text-indigo-700">★ AI khuyến nghị</div>}
                      </button>
                    )
                  })}
                </div>

                {rationale && (
                  <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5 text-xs text-indigo-950">
                    <div className="font-semibold text-indigo-800">
                      Lập luận AI {provider ? `(${provider})` : ''}:
                    </div>
                    <p className="mt-0.5">{rationale}</p>
                  </div>
                )}

                {selected.rag_citations && selected.rag_citations.length > 0 && (
                  <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50/80 p-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-600">
                      Căn cứ Chính sách & Hợp đồng (RAG Evidence · Slide 7)
                    </div>
                    <div className="mt-1.5 space-y-1.5">
                      {selected.rag_citations.map((c) => (
                        <div key={c.doc_id} className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-indigo-800">
                              [{c.doc_id}] {c.title}
                            </span>
                            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                              Khớp {c.relevance_score}%
                            </span>
                          </div>
                          <p className="mt-0.5 text-slate-600">{c.excerpt}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mt-4 space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Tiêu đề Email (có thể chỉnh sửa)</label>
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="Bấm 'AI Tự chọn Giọng & Soạn thư' hoặc chọn 1 trong 4 cấp độ ở trên..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">Nội dung Email</label>
                    <textarea
                      rows={11}
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      placeholder="Bản nháp email nhắc nợ sẽ hiển thị tại đây..."
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 font-sans text-sm leading-relaxed"
                    />
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <label className="flex items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={forceResend}
                      onChange={(e) => setForceResend(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Tạo <code className="rounded bg-slate-100 px-1">send_key</code> mới (bỏ qua chặn gửi trùng trong ngày)
                  </label>
                  <button
                    onClick={handleApproveAndSend}
                    disabled={sending || !subject || !body}
                    className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <Send className="h-4 w-4" />
                    {sending ? 'Đang kiểm tra số dư ERPNext & Gửi...' : 'Phê duyệt, Xác minh Số dư & Gửi Email'}
                  </button>
                </div>
              </div>

              {/* Reminder Events Audit Trail */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="mb-3 text-sm font-bold text-slate-900">
                  Nhật ký Reminder Event (lưu trong ERPNext Child DocType · {selected.reminder_events?.length || 0})
                </h3>
                {!selected.reminder_events?.length ? (
                  <p className="text-xs text-slate-500">Chưa có sự kiện nhắc nợ nào cho hóa đơn này.</p>
                ) : (
                  <div className="space-y-2">
                    {[...selected.reminder_events].reverse().map((ev, idx) => (
                      <div key={idx} className="rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`rounded-full border px-2 py-0.5 font-semibold ${toneStyle(ev.tone_level).badge}`}>
                              {ev.tone_level}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 font-bold ${
                                ev.outcome === 'Sent'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : ev.outcome?.startsWith('Skipped')
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {ev.outcome}
                            </span>
                            {ev.send_key && <span className="font-mono text-[11px] text-slate-500">key: {ev.send_key}</span>}
                          </div>
                          <span className="text-slate-500">
                            {ev.sent_at ? `Gửi lúc: ${ev.sent_at}` : ev.checked_at ? `Kiểm tra: ${ev.checked_at}` : ''}
                          </span>
                        </div>
                        <div className="mt-1.5 font-medium text-slate-800">{ev.subject}</div>
                        <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-slate-500">
                          {ev.approved_by && <span>Người duyệt: <strong>{ev.approved_by}</strong></span>}
                          {ev.balance_at_check !== undefined && (
                            <span>Số dư tại thời điểm kiểm tra: <strong>{formatVND(ev.balance_at_check)}</strong></span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
