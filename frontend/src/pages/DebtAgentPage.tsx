import { useEffect, useMemo, useState } from 'react'
import {
  AlertOctagon,
  BookOpen,
  Bot,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  History,
  Lock,
  Mail,
  PauseCircle,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  UserCog,
  XCircle,
} from 'lucide-react'
import { api } from '../api/client'
import { NoticeBanner, PageHeader } from '../components/UiPrimitives'
import type { AuthUser, DebtFollowUpItem } from '../types'
import { formatVND, tierBadge, toneStyle } from '../utils/format'
import { copyToClipboard } from '../utils/clipboard'

const TONES = ['SOFT', 'FIRM', 'WARNING', 'ESCALATED'] as const

function CreditScoreRing({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score || 0))
  const radius = 28
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference - (clamped / 100) * circumference
  const strokeColor =
    clamped >= 80 ? '#059669' : clamped >= 62 ? '#0284c7' : clamped >= 42 ? '#d97706' : '#dc2626'

  return (
    <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
      <svg className="h-20 w-20 -rotate-90" viewBox="0 0 72 72" aria-hidden="true">
        <circle cx="36" cy="36" r={radius} fill="none" stroke="#E2E8F0" strokeWidth="6" />
        <circle
          cx="36"
          cy="36"
          r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          className="transition-all duration-300"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="tabular-nums-strict font-mono text-xl font-extrabold leading-none text-slate-900">
          {clamped}
        </span>
        <span className="mt-0.5 text-[10px] font-semibold text-slate-400">/100</span>
      </div>
    </div>
  )
}

export default function DebtAgentPage({ currentUser }: { currentUser: AuthUser }) {
  const [items, setItems] = useState<DebtFollowUpItem[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [drafting, setDrafting] = useState(false)
  const [sending, setSending] = useState(false)
  const [submittingApproval, setSubmittingApproval] = useState(false)
  const [rejectingApproval, setRejectingApproval] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null)
  const [queueFilter, setQueueFilter] = useState<'all' | 'pending' | 'paused' | 'ready' | 'done'>('all')
  const [queueSearch, setQueueSearch] = useState('')

  const canApproveAndSend = Boolean(currentUser?.permissions?.can_approve_and_send)
  const pendingApprovalCount = items.filter((i) => i.status === 'Pending Approval').length
  const pausedCount = items.filter((i) => Boolean(i.guardrail)).length
  const mailpitUrl = `${window.location.protocol}//${window.location.hostname}:8025`

  const filteredItems = useMemo(() => {
    const q = queueSearch.trim().toLowerCase()
    return items.filter((item) => {
      const matchText =
        !q ||
        item.customer.toLowerCase().includes(q) ||
        item.invoice_name.toLowerCase().includes(q) ||
        item.follow_up_name.toLowerCase().includes(q)
      if (!matchText) return false
      if (queueFilter === 'pending') return item.status === 'Pending Approval'
      if (queueFilter === 'paused') return Boolean(item.guardrail)
      if (queueFilter === 'ready') return !item.guardrail && item.status !== 'Resolved' && item.status !== 'Approved' && item.status !== 'Escalated'
      if (queueFilter === 'done') return item.status === 'Resolved' || item.status === 'Approved' || item.status === 'Escalated'
      return true
    })
  }, [items, queueFilter, queueSearch])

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
    if (!window.confirm('Xác nhận quét tất cả hóa đơn quá hạn hợp lệ và tự động tạo bản nháp nhắc nợ trên ERPNext?')) {
      return
    }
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
          type: res.fallback_reason ? 'warn' : 'ok',
          text: res.fallback_reason
            ? `${res.fallback_reason} Đã tạo bản nháp cấp độ ${res.tone_level} vào ERPNext ${res.follow_up_name}.`
            : `AI (${res.provider}) đã soạn thư cấp độ ${res.tone_level} và lưu bản nháp vào ERPNext ${res.follow_up_name}!`,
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
        setNotice({
          type: 'ok',
          text: `Đã lưu cam kết thanh toán (${promiseDate}) lên ERPNext ${selected.follow_up_name}. AI sẽ tạm dừng nhắc nợ.`,
        })
      } else if (mode === 'claimed') {
        await api.updateGuardrail({
          invoice_name: selected.invoice_name,
          dispute_reason: '[KH BÁO ĐÃ CK] Khách hàng báo đã chuyển khoản — chờ kế toán kiểm tra sao kê ngân hàng.',
          status: 'Paused',
        })
        setNotice({
          type: 'warn',
          text: `Đã tạm dừng nhắc nợ ${selected.invoice_name} (Khách báo chuyển tiền — chờ kế toán xác minh sao kê).`,
        })
      } else if (mode === 'dispute') {
        await api.updateGuardrail({
          invoice_name: selected.invoice_name,
          dispute_reason: disputeReason,
          status: 'Disputed',
        })
        setNotice({
          type: 'warn',
          text: `Đã đánh dấu Tranh chấp lên ERPNext ${selected.follow_up_name}. AI tự động chặn gửi thư nhắc nợ.`,
        })
      } else {
        await api.updateGuardrail({
          invoice_name: selected.invoice_name,
          promise_date: '',
          dispute_reason: '',
          status: 'Open',
        })
        setNotice({
          type: 'ok',
          text: `Đã gỡ tạm dừng (Tranh chấp/Cam kết/Chờ xác minh) trên ERPNext ${selected.follow_up_name}.`,
        })
      }
      await load(true)
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    }
  }

  const handleSubmitForApproval = async () => {
    if (!selected || !subject || !body) {
      setNotice({ type: 'warn', text: 'Vui lòng soạn bản nháp (Tiêu đề & Nội dung) trước khi trình Quản lý phê duyệt.' })
      return
    }
    setSubmittingApproval(true)
    setNotice(null)
    try {
      const res = await api.submitForApproval({
        follow_up_name: selected.follow_up_name,
        invoice_name: selected.invoice_name,
        tone_level: tone,
        subject,
        body,
        submitted_by: currentUser.user,
      })
      setNotice({ type: 'ok', text: res.message })
      await load(true)
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    } finally {
      setSubmittingApproval(false)
    }
  }

  const handleRejectApproval = async () => {
    if (!selected) return
    const reason = window.prompt('Nhập lý do từ chối / yêu cầu Nhân viên công nợ chỉnh sửa lại bản nháp:')
    if (!reason || !reason.trim()) return
    setRejectingApproval(true)
    setNotice(null)
    try {
      const res = await api.rejectApproval({
        follow_up_name: selected.follow_up_name,
        invoice_name: selected.invoice_name,
        reason: reason.trim(),
        rejected_by: currentUser.user,
      })
      setNotice({ type: 'warn', text: res.message })
      await load(true)
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    } finally {
      setRejectingApproval(false)
    }
  }

  const handleApproveAndSend = async () => {
    if (!selected || !subject || !body) {
      setNotice({ type: 'warn', text: 'Vui lòng bấm "AI Tự chọn Giọng & Soạn thư" trước khi phê duyệt gửi.' })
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
        approved_by: currentUser.user,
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
      <PageHeader
        title="AI Agent Thu hồi Công nợ Thông minh"
        subtitle="Kiểm tra kỳ hạn từ ERPNext → Chấm điểm uy tín khách nợ → Chọn cấp độ ngôn ngữ tối ưu → Phê duyệt & Kiểm tra số dư trực tiếp trước khi gửi"
        badge="ERPNext + AI"
        actions={
          <>
            <button type="button" onClick={handleScanAll} disabled={scanning} className="btn-primary text-xs">
              <Bot className={`h-4 w-4 ${scanning ? 'animate-bounce' : ''}`} aria-hidden="true" />
              {scanning ? 'AI đang quét ERPNext...' : 'Quét Quá hạn & AI Soạn hàng loạt'}
            </button>
            <a
              href={mailpitUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary text-xs"
            >
              <Mail className="h-4 w-4 text-sky-600" aria-hidden="true" /> Hộp thư Mailpit
              <ExternalLink className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            </a>
            <button type="button" onClick={() => load(true)} className="btn-secondary" aria-label="Làm mới hồ sơ công nợ">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </>
        }
      />

      {notice && <NoticeBanner type={notice.type} text={notice.text} onClose={() => setNotice(null)} />}

      {/* Real ERPNext Authenticated Session Banner (Maker-Checker RBAC) */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 border-l-4 border-l-blue-600 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
            <UserCog className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900">
              <span>
                Phiên đăng nhập thật từ ERPNext: <code className="text-blue-700">{currentUser.user}</code> ({currentUser.full_name})
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                  canApproveAndSend ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'
                }`}
              >
                {currentUser.primary_role}
              </span>
              {pendingApprovalCount > 0 && (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
                  {pendingApprovalCount} hồ sơ Chờ duyệt
                </span>
              )}
            </div>
            <p className="text-[11.5px] text-slate-500">
              {canApproveAndSend
                ? 'Thẩm quyền Cấp 2 (Checker): Có quyền Phê duyệt & Gửi Email hoặc Từ chối trả về cho Nhân viên chỉnh sửa.'
                : 'Thẩm quyền Cấp 1 (Maker): Chỉ được soạn bản nháp & Trình duyệt; để duyệt gửi vui lòng đăng xuất và đăng nhập tài khoản Quản lý (ql@viettech.vn).'}
            </p>
          </div>
        </div>
      </div>

      {/* 6-Step Controlled Reminder Pipeline */}
      <div className="surface-card p-3.5">
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-6">
          {[
            ['01', 'Xác minh công nợ', 'Số dư & hạn ERPNext'],
            ['02', 'Điều kiện & Dữ liệu', 'Loại trừ tranh chấp / thiếu email'],
            ['03', 'AI Soạn thảo + RAG', '4 cấp độ & căn cứ chính sách'],
            ['04', 'Con người duyệt', 'Chỉnh sửa & Phê duyệt'],
            ['05', 'Kiểm tra trước gửi', 'Live balance & send_key'],
            ['06', 'Gửi & Lưu vết', 'Mailpit + Reminder Event'],
          ].map(([num, title, sub]) => (
            <div
              key={num}
              className="rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2.5 transition hover:border-blue-200/80 hover:bg-blue-50/30"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-600 font-mono text-[10px] font-bold text-white">
                  {num}
                </span>
                <span className="truncate">{title}</span>
              </div>
              <div className="mt-1 text-[11px] leading-snug text-slate-500">{sub}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Debt Follow Up Queue */}
        <div className="space-y-3 lg:col-span-4">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Hồ sơ Debt Follow Up ({filteredItems.length}/{items.length})
            </span>
            <span className="font-mono text-[11px] text-slate-400">ERPNext Live</span>
          </div>
          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                value={queueSearch}
                onChange={(e) => setQueueSearch(e.target.value)}
                placeholder="Tìm khách hàng, mã HĐ..."
                className="input-base py-1.5 pl-8 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['all', `Tất cả (${items.length})`],
                  ['pending', `Chờ duyệt (${pendingApprovalCount})`],
                  ['paused', `Tạm dừng (${pausedCount})`],
                  ['ready', 'Sẵn sàng'],
                  ['done', 'Đã gửi / Đóng'],
                ] as [typeof queueFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setQueueFilter(key)}
                  className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    queueFilter === key
                      ? key === 'pending'
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="thin-scrollbar space-y-2.5 lg:max-h-[calc(100vh-280px)] lg:overflow-y-auto lg:pr-1">
            {filteredItems.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                Không có hồ sơ công nợ nào khớp bộ lọc hiện tại.
              </div>
            )}
            {filteredItems.map((item) => {
              const isSelected = selected?.invoice_name === item.invoice_name
              const t = toneStyle(item.recommended_tone)
              const sentCount = item.reminder_events?.filter((e) => e.outcome === 'Sent').length || 0
              return (
                <button
                  type="button"
                  key={item.follow_up_name}
                  onClick={() => selectItem(item)}
                  className={`relative w-full cursor-pointer rounded-2xl border p-4 text-left transition-all duration-150 ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/50 shadow-glow'
                      : 'border-slate-200/90 bg-white shadow-card hover:border-blue-300/70 hover:shadow-card-hover'
                  }`}
                >
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-3 left-0 w-1 rounded-r-full bg-blue-600"
                    />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate font-bold text-slate-900">{item.customer}</div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                        {item.invoice_name} · {item.follow_up_name}
                      </div>
                    </div>
                    <span
                      className={`tabular-nums-strict shrink-0 rounded-full border px-2 py-0.5 font-mono text-xs font-bold ${tierBadge(item.risk_tier)}`}
                    >
                      {item.credit_score}đ
                    </span>
                  </div>

                  <div className="tabular-nums-strict mt-3 flex items-center justify-between text-xs">
                    <span className="font-mono text-sm font-extrabold text-slate-900">
                      {formatVND(item.outstanding_amount)}
                    </span>
                    {item.status === 'Resolved' ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Đã tất toán
                      </span>
                    ) : (
                      <span className="font-semibold text-rose-600">Quá hạn {item.overdue_days} ngày</span>
                    )}
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${t.badge}`}>
                      <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} aria-hidden="true" />
                      {t.shortLabel}
                    </span>
                    {item.guardrail && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-100/80 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                        <PauseCircle className="h-3 w-3" aria-hidden="true" />
                        {item.guardrail.reason_code === 'DISPUTED' ? 'Tranh chấp' : 'Đã cam kết'}
                      </span>
                    )}
                    {item.is_partial && (
                      <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                        Thu 1 phần
                      </span>
                    )}
                    {sentCount > 0 && (
                      <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                        Đã gửi ({sentCount})
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        {/* Right: Credit Analysis + Guardrails + AI Composer + Audit Trail */}
        <div className="space-y-5 lg:col-span-8">
          {!selected ? (
            <div className="surface-card border-dashed p-12 text-center text-sm text-slate-500">
              Chọn một hồ sơ công nợ bên trái để phân tích uy tín và soạn thảo thư nhắc nợ AI.
            </div>
          ) : (
            <>
              {/* Creditworthiness Card */}
              <section className="surface-card p-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-xl font-extrabold tracking-tight text-slate-900">{selected.customer}</h2>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${tierBadge(selected.risk_tier)}`}
                      >
                        {selected.credit_profile?.tier_label || selected.risk_tier}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>{selected.customer_email}</span>
                      <a
                        href={selected.erpnext_follow_up_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                      >
                        {selected.follow_up_name} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      <a
                        href={selected.erpnext_invoice_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
                      >
                        {selected.invoice_name} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      {selected.portal_token && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              const url = `${window.location.origin}/?portal=${encodeURIComponent(selected.invoice_name)}&token=${encodeURIComponent(selected.portal_token!)}`
                              const ok = await copyToClipboard(url)
                              setNotice({
                                type: ok ? 'ok' : 'warn',
                                text: ok
                                  ? `Đã sao chép Magic Link Cổng Khách hàng (HMAC) cho ${selected.invoice_name}: ${url}`
                                  : `Trình duyệt chặn tự động copy — hãy sao chép link này: ${url}`,
                              })
                            }}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-semibold text-sky-800 transition hover:bg-sky-100"
                            title="Sao chép link tra cứu bảo mật HMAC gửi cho khách hàng"
                          >
                            <Copy className="h-3 w-3" aria-hidden="true" /> Copy link KH
                          </button>
                          <a
                            href={`${window.location.origin}/?portal=${encodeURIComponent(selected.invoice_name)}&token=${encodeURIComponent(selected.portal_token)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline"
                            title="Mở xem trước trang Cổng Khách hàng độc lập ở tab mới"
                          >
                            Mở Cổng KH <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/70 px-3.5 py-2">
                    <div className="text-right">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Điểm Tín nhiệm</div>
                      <div className="text-xs font-semibold text-slate-700">Credit Scoring</div>
                    </div>
                    <CreditScoreRing score={selected.credit_score} />
                  </div>
                </div>

                {/* Financial Snapshot */}
                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">Số dư ERPNext</div>
                    <div className="tabular-nums-strict mt-1 font-mono text-sm font-extrabold text-rose-700">
                      {formatVND(selected.outstanding_amount)}
                    </div>
                    {selected.paid_amount > 0 && (
                      <div className="tabular-nums-strict mt-0.5 text-[11px] font-medium text-emerald-700">
                        Đã trả: {formatVND(selected.paid_amount)}
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">Đúng hạn lịch sử</div>
                    <div className="tabular-nums-strict mt-1 font-mono text-sm font-extrabold text-slate-900">
                      {selected.credit_profile?.on_time_rate ?? 0}%
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      Trễ TB: {selected.credit_profile?.avg_delay_days ?? 0} ngày
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">Hạn mức tín dụng</div>
                    <div className="tabular-nums-strict mt-1 font-mono text-sm font-extrabold text-slate-900">
                      {selected.credit_profile?.credit_utilization_pct ?? 0}%
                    </div>
                    <div className="tabular-nums-strict mt-0.5 truncate text-[11px] text-slate-500">
                      /{formatVND(selected.credit_profile?.credit_limit)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3.5">
                    <div className="text-[11px] font-semibold text-slate-500">Thất hứa / Tranh chấp</div>
                    <div className="tabular-nums-strict mt-1 font-mono text-sm font-extrabold text-slate-900">
                      {selected.credit_profile?.broken_promises ?? 0} / {selected.credit_profile?.active_disputes ?? 0}
                    </div>
                    <div className="mt-0.5 text-[11px] font-semibold text-rose-600">
                      Quá hạn: {selected.overdue_days} ngày
                    </div>
                  </div>
                </div>

                {/* Explainable Factors */}
                {selected.credit_profile?.factors && (
                  <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {selected.credit_profile.factors.map((f, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-white px-3 py-2 text-xs"
                      >
                        <span className="text-slate-600">
                          {f.factor}: <strong className="text-slate-900">{f.value}</strong>
                        </span>
                        <span
                          className={`tabular-nums-strict rounded-md px-1.5 py-0.5 font-mono text-[11px] font-bold ${
                            f.impact > 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : f.impact < 0
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {f.impact > 0 ? `+${f.impact}` : f.impact}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Guardrails & Data Quality Gate */}
              <section className="surface-card p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                    <CalendarClock className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    Kiểm soát Ngoại lệ (Guardrails) & Data Quality Gate
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selected.data_quality && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          selected.data_quality.passed
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-rose-200 bg-rose-50 text-rose-800'
                        }`}
                      >
                        {selected.data_quality.passed ? (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {selected.data_quality.passed ? 'Data Quality Gate: Đạt' : 'Thiếu dữ liệu đầu vào'}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSaveGuardrail('claimed')}
                      className="cursor-pointer rounded-xl border border-violet-200 bg-violet-50 px-2.5 py-1 text-[11px] font-semibold text-violet-800 transition hover:bg-violet-100"
                    >
                      Khách báo đã CK (Chờ xác minh)
                    </button>
                    {selected.guardrail && (
                      <button
                        type="button"
                        onClick={() => handleSaveGuardrail('clear')}
                        className="cursor-pointer text-xs font-semibold text-blue-700 hover:underline"
                      >
                        Gỡ tạm dừng
                      </button>
                    )}
                  </div>
                </div>

                {selected.payment_schedule && selected.payment_schedule.length > 0 && (
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/90 px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-slate-700">Kỳ thanh toán (Payment Schedule):</span>
                    {selected.payment_schedule.map((ps, i) => (
                      <span
                        key={i}
                        className="tabular-nums-strict rounded-lg border border-slate-200/80 bg-white px-2.5 py-0.5 text-slate-700"
                      >
                        {ps.description || `Kỳ ${i + 1}`}: <strong>{formatVND(ps.payment_amount)}</strong> ({ps.due_date})
                      </span>
                    ))}
                  </div>
                )}

                {selected.guardrail && (
                  <div className="mb-3.5 flex items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
                    <AlertOctagon className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                    <span>{selected.guardrail.message}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      aria-label="Ngày cam kết thanh toán"
                      value={promiseDate}
                      onChange={(e) => setPromiseDate(e.target.value)}
                      className="input-base flex-1 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveGuardrail('promise')}
                      disabled={!promiseDate}
                      className="cursor-pointer whitespace-nowrap rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Lưu Cam kết
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label="Lý do tranh chấp"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Nhập lý do tranh chấp..."
                      className="input-base flex-1 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveGuardrail('dispute')}
                      disabled={!disputeReason.trim()}
                      className="cursor-pointer whitespace-nowrap rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Báo Tranh chấp
                    </button>
                  </div>
                </div>
              </section>

              {/* AI Draft Composer & Human-in-the-Loop Approval */}
              <section className="surface-card border-blue-200/80 p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                      <Sparkles className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-base font-bold text-slate-900">Soạn thảo Thư Nhắc nợ AI & Phê duyệt Gửi</h3>
                      <p className="text-xs text-slate-500">
                        AI đề xuất bản nháp — Kế toán rà soát, chọn cấp độ và bấm Phê duyệt để kiểm tra số dư trực tiếp
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDraft(undefined)}
                    disabled={drafting || selected.status === 'Resolved'}
                    className="btn-primary text-xs"
                  >
                    <Bot className="h-4 w-4" aria-hidden="true" />
                    {drafting ? 'AI đang phân tích...' : 'AI Tự chọn Giọng & Soạn thư'}
                  </button>
                </div>

                {/* 4 Tone Selector Cards */}
                <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {TONES.map((tKey) => {
                    const st = toneStyle(tKey)
                    const active = tone === tKey
                    const isRecommended = selected.recommended_tone === tKey
                    return (
                      <button
                        type="button"
                        key={tKey}
                        onClick={() => handleDraft(tKey)}
                        disabled={drafting || selected.status === 'Resolved'}
                        className={`cursor-pointer rounded-xl border px-3 py-2.5 text-left text-xs transition-all duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                          active
                            ? `${st.badge} shadow-sm ring-2 ring-blue-500/30`
                            : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-slate-300 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 font-bold">
                          <span className={`h-2 w-2 rounded-full ${st.dot}`} aria-hidden="true" />
                          <span>{st.label}</span>
                        </div>
                        {isRecommended && (
                          <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-blue-700">
                            <Star className="h-3 w-3 fill-blue-600 text-blue-600" aria-hidden="true" />
                            AI khuyến nghị
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>

                {rationale && (
                  <div className="mt-4 rounded-xl border border-blue-200/80 bg-blue-50/50 px-4 py-3 text-xs text-blue-950">
                    <div className="flex items-center gap-1.5 font-bold text-blue-800">
                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                      Lập luận AI {provider ? `(${provider})` : ''}:
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-700">{rationale}</p>
                  </div>
                )}

                {selected.rag_citations && selected.rag_citations.length > 0 && (
                  <div className="mt-3.5 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <BookOpen className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                      Căn cứ Chính sách & Hợp đồng (RAG Evidence)
                    </div>
                    <div className="mt-2 space-y-2">
                      {selected.rag_citations.map((c) => (
                        <div key={c.doc_id} className="rounded-lg border border-slate-200/80 bg-white px-3 py-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-blue-800">
                              <span className="font-mono">[{c.doc_id}]</span> {c.title}
                            </span>
                            <span className="tabular-nums-strict rounded-full bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-700">
                              Khớp {c.relevance_score}%
                            </span>
                          </div>
                          <p className="mt-1 leading-relaxed text-slate-600">{c.excerpt}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Email Composer Frame */}
                <div className="mt-4 overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/40">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-100/70 px-4 py-2 text-xs text-slate-600">
                    <span>
                      Người nhận: <strong className="font-mono text-slate-800">{selected.customer_email}</strong>
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">SMTP → Mailpit (:8025)</span>
                  </div>
                  <div className="space-y-3 p-4">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Tiêu đề Email (có thể chỉnh sửa)
                      </label>
                      <input
                        type="text"
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder="Bấm 'AI Tự chọn Giọng & Soạn thư' hoặc chọn 1 trong 4 cấp độ ở trên..."
                        className="input-base font-medium"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">Nội dung Email</label>
                      <textarea
                        rows={10}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="Bản nháp email nhắc nợ sẽ hiển thị tại đây..."
                        className="input-base leading-relaxed"
                      />
                    </div>
                  </div>
                </div>

                {/* Human-in-the-Loop 2-Level Action Footer */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={forceResend}
                      onChange={(e) => setForceResend(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>
                      Tạo <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px]">send_key</code> mới (bỏ qua chặn gửi trùng trong ngày)
                    </span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSubmitForApproval}
                      disabled={submittingApproval || !subject || !body || selected.status === 'Resolved'}
                      className="btn-primary py-2.5 text-xs"
                      title="Cấp 1 (Accounts User): Gửi bản nháp sang hàng chờ Quản lý phê duyệt"
                    >
                      <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                      {submittingApproval ? 'Đang trình duyệt...' : 'Gửi yêu cầu Phê duyệt (Cấp 1)'}
                    </button>

                    {canApproveAndSend && selected.status === 'Pending Approval' && (
                      <button
                        type="button"
                        onClick={handleRejectApproval}
                        disabled={rejectingApproval}
                        className="btn-secondary border-rose-200 text-xs text-rose-700 hover:bg-rose-50"
                      >
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        {rejectingApproval ? 'Đang trả về...' : 'Từ chối / Trả về sửa'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleApproveAndSend}
                      disabled={!canApproveAndSend || sending || !subject || !body}
                      className="btn-emerald py-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-50"
                      title={
                        canApproveAndSend
                          ? 'Cấp 2 (Accounts Manager): Phê duyệt, kiểm tra số dư trực tiếp trên ERPNext & gửi Email'
                          : 'Bị khóa: Chỉ vai trò Accounts Manager mới có quyền phê duyệt & gửi Email'
                      }
                    >
                      {canApproveAndSend ? (
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Lock className="h-4 w-4" aria-hidden="true" />
                      )}
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      {!canApproveAndSend
                        ? 'Phê duyệt & Gửi (Cần Accounts Manager)'
                        : sending
                          ? 'Đang kiểm tra số dư ERPNext & Gửi...'
                          : 'Phê duyệt, Xác minh Số dư & Gửi Email'}
                    </button>
                  </div>
                </div>
              </section>

              {/* Reminder Events Audit Trail */}
              <section className="surface-card p-6">
                <div className="mb-4 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-slate-600" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-slate-900">
                      Nhật ký Reminder Event (ERPNext Child DocType · {selected.reminder_events?.length || 0})
                    </h3>
                  </div>
                </div>
                {!selected.reminder_events?.length ? (
                  <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 p-4 text-center text-xs text-slate-500">
                    Chưa có sự kiện nhắc nợ nào cho hóa đơn này.
                  </p>
                ) : (
                  <div className="relative space-y-3 pl-4 before:absolute before:inset-y-2 before:left-1.5 before:w-0.5 before:bg-slate-200">
                    {[...selected.reminder_events].reverse().map((ev, idx) => (
                      <div key={idx} className="relative rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 text-xs">
                        <span
                          aria-hidden="true"
                          className={`absolute -left-[14px] top-4 h-2.5 w-2.5 rounded-full ring-2 ring-white ${
                            ev.outcome === 'Sent'
                              ? 'bg-emerald-500'
                              : ev.outcome?.startsWith('Skipped')
                                ? 'bg-amber-500'
                                : 'bg-slate-400'
                          }`}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full border px-2 py-0.5 font-semibold ${toneStyle(ev.tone_level).badge}`}>
                              {ev.tone_level}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 font-bold ${
                                ev.outcome === 'Sent'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : ev.outcome?.startsWith('Skipped')
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {ev.outcome}
                            </span>
                            {ev.send_key && (
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 ring-1 ring-slate-200">
                                {ev.send_key}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-[11px] text-slate-500">
                            {ev.sent_at ? `Gửi: ${ev.sent_at}` : ev.checked_at ? `Kiểm tra: ${ev.checked_at}` : ''}
                          </span>
                        </div>
                        <div className="mt-2 font-semibold text-slate-900">{ev.subject}</div>
                        <div className="tabular-nums-strict mt-1.5 flex flex-wrap gap-4 text-[11px] text-slate-500">
                          {ev.approved_by && (
                            <span>
                              Người duyệt: <strong className="text-slate-700">{ev.approved_by}</strong>
                            </span>
                          )}
                          {ev.balance_at_check !== undefined && (
                            <span>
                              Số dư tại thời điểm kiểm tra:{' '}
                              <strong className="font-mono text-slate-800">{formatVND(ev.balance_at_check)}</strong>
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
