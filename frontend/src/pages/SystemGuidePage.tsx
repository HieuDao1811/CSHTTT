import { useEffect, useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Layers,
  Lock,
  Mail,
  Play,
  PlugZap,
  RefreshCw,
  Send,
  Server,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { api } from '../api/client'
import { NoticeBanner, PageHeader } from '../components/UiPrimitives'
import type { AuthUser, SystemStatus } from '../types'

export default function SystemGuidePage({ currentUser }: { currentUser?: AuthUser }) {
  const canManage = currentUser ? Boolean(currentUser.permissions?.can_approve_and_send) : true
  const apiDocsUrl = `${window.location.protocol}//${window.location.hostname}:8000/docs`
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [messages, setMessages] = useState<any[]>([])
  const [geminiKey, setGeminiKey] = useState('')
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash')
  const [autoScanInterval, setAutoScanInterval] = useState('0')
  const [smtpHost, setSmtpHost] = useState('localhost')
  const [smtpPort, setSmtpPort] = useState('1025')
  const [smtpUser, setSmtpUser] = useState('')
  const [smtpPassword, setSmtpPassword] = useState('')
  const [smtpFromEmail, setSmtpFromEmail] = useState('ketoan@viettech.vn')
  const [smtpUseTls, setSmtpUseTls] = useState(false)
  const [smtpUseSsl, setSmtpUseSsl] = useState(false)
  const [testingSmtp, setTestingSmtp] = useState(false)
  const [imapHost, setImapHost] = useState('')
  const [imapPort, setImapPort] = useState('993')
  const [imapUser, setImapUser] = useState('')
  const [imapPassword, setImapPassword] = useState('')
  const [imapFolder, setImapFolder] = useState('INBOX')
  const [imapPollMinutes, setImapPollMinutes] = useState('2')
  const [syncingImap, setSyncingImap] = useState(false)
  const [testingImap, setTestingImap] = useState(false)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [scanningNow, setScanningNow] = useState(false)

  const load = async () => {
    setLoading(true)
    try {
      const [st, mp] = await Promise.all([api.getSystemStatus(), api.getMailpitMessages()])
      setStatus(st)
      setGeminiModel(st.ai_engine.gemini_model)
      setAutoScanInterval(String(st.auto_scan_interval_minutes ?? 0))
      if (st.smtp) {
        setSmtpHost(st.smtp.host || 'localhost')
        setSmtpPort(String(st.smtp.port || 1025))
        setSmtpUser(st.smtp.user || '')
        setSmtpFromEmail(st.smtp.from_email || 'ketoan@viettech.vn')
        setSmtpUseTls(Boolean(st.smtp.use_tls))
        setSmtpUseSsl(Boolean(st.smtp.use_ssl))
      }
      if (st.imap) {
        setImapHost(st.imap.host || '')
        setImapPort(String(st.imap.port || 993))
        setImapUser(st.imap.user || '')
        setImapFolder(st.imap.folder || 'INBOX')
        setImapPollMinutes(String(st.imap.poll_interval_minutes ?? st.scheduler?.imap_poll_minutes ?? 2))
      }
      setMessages(mp.messages || [])
    } catch (e: any) {
      setNotice({ type: 'err', text: `Lỗi kiểm tra hệ thống: ${e.message}` })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const updated = await api.updateSystemConfig({
        gemini_api_key: geminiKey || undefined,
        gemini_model: geminiModel,
        auto_scan_interval_minutes: Number(autoScanInterval) || 0,
      })
      setStatus(updated)
      setNotice({
        type: 'ok',
        text: `Đã cập nhật AI Engine: ${updated.ai_engine.active_provider} · Auto-scan: ${updated.auto_scan_interval_minutes} phút${updated.persisted_to_env ? ' (đã lưu bền vào .env)' : ''}`,
      })
      setGeminiKey('')
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi cấu hình: ${err.message}` })
    }
  }

  const handleSaveSmtpConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    try {
      const updated = await api.updateSystemConfig({
        smtp_host: smtpHost.trim() || 'localhost',
        smtp_port: Number(smtpPort) || 1025,
        smtp_user: smtpUser.trim(),
        smtp_password: smtpPassword || undefined,
        smtp_from_email: smtpFromEmail.trim() || 'ketoan@viettech.vn',
        smtp_use_tls: smtpUseTls,
        smtp_use_ssl: smtpUseSsl,
      })
      setStatus(updated)
      setSmtpPassword('')
      setNotice({
        type: 'ok',
        text: `Đã lưu cấu hình SMTP (${updated.smtp?.host}:${updated.smtp?.port} · ${updated.smtp?.mode})${updated.persisted_to_env ? ' và ghi bền vào .env' : ''}.`,
      })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi lưu cấu hình SMTP: ${err.message}` })
    }
  }

  const handleTestSmtp = async () => {
    setTestingSmtp(true)
    setNotice(null)
    try {
      const res = await api.testSmtpConnection()
      setNotice({ type: 'ok', text: res.message })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Kiểm tra kết nối SMTP thất bại: ${err.message}` })
    } finally {
      setTestingSmtp(false)
    }
  }

  const handleTestImap = async () => {
    setTestingImap(true)
    setNotice(null)
    try {
      const res = await api.testImapConnection()
      setNotice({ type: 'ok', text: res.message })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Kiểm tra kết nối IMAP thất bại: ${err.message}` })
    } finally {
      setTestingImap(false)
    }
  }

  const handleRunScanNow = async () => {
    setScanningNow(true)
    setNotice(null)
    try {
      const res = await api.runOverdueScanNow()
      setStatus((prev) => (prev ? { ...prev, scheduler: res.scheduler } : prev))
      setNotice({
        type: res.scan.status === 'ok' ? 'ok' : 'err',
        text: res.scan.summary || 'Đã chạy quét tuổi nợ thủ công.',
      })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi chạy quét tuổi nợ: ${err.message}` })
    } finally {
      setScanningNow(false)
    }
  }

  const handleSaveImapConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)
    try {
      const pollMinutes = Math.max(0, Number(imapPollMinutes) || 0)
      const updated = await api.updateSystemConfig({
        imap_host: imapHost.trim(),
        imap_port: Number(imapPort) || 993,
        imap_user: imapUser.trim(),
        imap_password: imapPassword || undefined,
        imap_folder: imapFolder.trim() || 'INBOX',
        imap_poll_interval_minutes: pollMinutes,
      })
      setStatus(updated)
      setImapPassword('')
      const pollText = updated.scheduler?.imap_poll_active
        ? `Đang tự kéo ngầm mỗi ${updated.scheduler.imap_poll_minutes} phút`
        : 'Chế độ kéo thủ công (chu kỳ chạy ngầm = 0)'
      setNotice({
        type: 'ok',
        text: updated.imap?.configured
          ? `Đã lưu cấu hình IMAP thật (${updated.imap.host}:${updated.imap.port} · ${updated.imap.user})${updated.persisted_to_env ? ' vào .env' : ''}. ${pollText}.`
          : 'Đã cập nhật thông số IMAP (cần điền đủ Host, Email và App Password để kích hoạt kết nối và chạy ngầm).',
      })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi lưu cấu hình IMAP: ${err.message}` })
    }
  }

  const handleSyncImapNow = async () => {
    setSyncingImap(true)
    setNotice(null)
    try {
      const res = await api.syncImapReplies(20)
      setStatus((prev) => (prev ? { ...prev, imap: res.imap } : prev))
      setNotice({
        type: 'ok',
        text: `Kéo Email IMAP thành công (${res.host}/${res.folder}): quét ${res.scanned_count} thư chưa đọc, gắn ${res.processed_count} phản hồi vào ERPNext Communication & Debt Follow Up (bỏ qua ${res.skipped_count}).`,
      })
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi kéo Email IMAP: ${err.message}` })
    } finally {
      setSyncingImap(false)
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hệ thống, Tích hợp ERPNext & Quy trình Vận hành"
        subtitle="Nền tảng Tự động hóa Đối soát Tài chính, Kiểm soát Ngân sách & Thu hồi Công nợ thông minh tích hợp Frappe / ERPNext v15"
        actions={
          <button type="button" onClick={load} className="btn-secondary text-xs">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Kiểm tra trạng thái
          </button>
        }
      />

      {!canManage && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
          <div>
            <strong>Chế độ chỉ xem (RBAC — {currentUser?.primary_role}):</strong> Tài khoản <code className="font-mono">{currentUser?.user}</code> chỉ được xem trạng thái hệ thống. Để cấu hình SMTP, IMAP, Gemini Key hoặc kéo Email IMAP, vui lòng đăng nhập bằng tài khoản Quản lý (<code className="font-mono">ql@viettech.vn</code> · Accounts Manager).
          </div>
        </div>
      )}

      {notice && <NoticeBanner type={notice.type} text={notice.text} onClose={() => setNotice(null)} />}

      {/* Service Health Telemetry Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="surface-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Frappe / ERPNext v15</span>
            {status?.erpnext.connected ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Online
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Offline
              </span>
            )}
          </div>
          <div className="mt-2.5 text-base font-bold text-slate-900">
            {status?.erpnext.company || 'VietTech Solutions Co., Ltd'}
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500">
            Site: {status?.erpnext.site || '—'} · {status?.erpnext.currency || 'VND'}
          </div>
          <a
            href={status?.erpnext.url || 'http://localhost:8080'}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
          >
            Mở giao diện ERPNext ({status?.erpnext.url || 'localhost:8080'})
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>

        <div className="surface-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Mailpit SMTP Sandbox</span>
            {status?.mailpit.connected ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Online
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" /> Offline
              </span>
            )}
          </div>
          <div className="tabular-nums-strict mt-2.5 text-base font-bold text-slate-900">
            {status?.mailpit.messages_count ?? 0} email đã gửi
          </div>
          <div className="mt-1 font-mono text-xs text-slate-500">SMTP: {status?.mailpit.smtp || 'localhost:1025'}</div>
          <a
            href={status?.mailpit.ui_url || 'http://localhost:8025'}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
          >
            Mở Hộp thư Mailpit ({status?.mailpit.ui_url || 'localhost:8025'}) <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>

        <div className="surface-card p-5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">AI Debt Collection Engine</span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
              <Server className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2.5 text-sm font-bold text-slate-900">
            {status?.ai_engine.active_provider || 'Vietnamese Financial NLG Engine'}
          </div>
          <div className="mt-1 text-xs text-slate-500">FastAPI Backend · Port 8000</div>
          <a
            href={apiDocsUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
          >
            Mở Swagger API Docs ({apiDocsUrl.replace(/^https?:\/\//, '')}) <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Daily Cron Scheduler Telemetry Panel */}
      <section className="surface-card border-l-4 border-l-emerald-500 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <Clock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Lịch Cron Quét Tuổi nợ Định kỳ (APScheduler ↔ ERPNext Debt Policy)
              </h2>
              <p className="text-xs text-slate-500">
                Cấu hình giờ chạy cố định ở tab <strong>Chính sách &amp; Rule</strong>; lịch được lưu bền trong ERPNext và tự nạp lại mỗi khi khởi động server.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleRunScanNow}
            disabled={scanningNow}
            className="btn-emerald text-xs"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {scanningNow ? 'Đang quét tuổi nợ...' : 'Chạy quét tuổi nợ ngay'}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Trạng thái Cron hằng ngày</div>
            <div className="mt-1 text-sm font-bold text-slate-900">
              {status?.scheduler?.daily_cron_enabled
                ? `Đang bật · ${status.scheduler.daily_scan_time} (${status.scheduler.scan_timezone})`
                : 'Đang tắt'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {status?.scheduler?.interval_minutes
                ? `Kèm chu kỳ quét phụ mỗi ${status.scheduler.interval_minutes} phút`
                : 'Chu kỳ quét phụ theo phút: Đang tắt'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Lần chạy Cron kế tiếp</div>
            <div className="mt-1 font-mono text-sm font-bold text-emerald-700">
              {status?.scheduler?.next_daily_run_at
                ? new Date(status.scheduler.next_daily_run_at).toLocaleString('vi-VN')
                : 'Chưa lên lịch'}
            </div>
            <div className="mt-1 text-xs text-slate-500">Tự gọi sync_overdue_follow_ups() vào ERPNext</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Lần quét gần nhất</div>
            <div className="mt-1 font-mono text-xs font-bold text-slate-800">
              {status?.scheduler?.last_scan?.ran_at
                ? new Date(status.scheduler.last_scan.ran_at).toLocaleString('vi-VN')
                : 'Chưa có lần quét nào'}
            </div>
            <div className="mt-1 text-xs text-slate-600">
              {status?.scheduler?.last_scan?.summary || 'Bấm "Chạy quét tuổi nợ ngay" để kiểm tra.'}
            </div>
          </div>
        </div>
      </section>

      {/* Outbound SMTP Config Panel (Mailpit Sandbox or Real Gmail/Corporate SMTP) */}
      <form onSubmit={handleSaveSmtpConfig} className="surface-card border-l-4 border-l-blue-600 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <Send className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Cấu hình SMTP Gửi Thư Nhắc Nợ (Mailpit Sandbox ↔ SMTP Gmail / Doanh nghiệp thật)
              </h2>
              <p className="text-xs text-slate-500">
                Chuyển nhanh giữa Mailpit cục bộ (<code className="font-mono">localhost:1025</code>) và SMTP thật (<code className="font-mono">smtp.gmail.com:587 TLS</code> hoặc <code className="font-mono">465 SSL</code>). Tự gắn <code className="font-mono">Reply-To</code> về hộp thư IMAP và đính kèm PDF hóa đơn ERPNext.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                status?.smtp?.is_mailpit ? 'bg-slate-100 text-slate-700' : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {status?.smtp?.mode || 'Mailpit Sandbox'}
            </span>
            <button
              type="button"
              disabled={!canManage}
              onClick={() => {
                setSmtpHost('localhost')
                setSmtpPort('1025')
                setSmtpUser('')
                setSmtpPassword('')
                setSmtpUseTls(false)
                setSmtpUseSsl(false)
              }}
              className="btn-secondary text-[11px] disabled:opacity-50"
            >
              Mẫu Mailpit
            </button>
            <button
              type="button"
              disabled={!canManage}
              onClick={() => {
                setSmtpHost('smtp.gmail.com')
                setSmtpPort('587')
                setSmtpUseTls(true)
                setSmtpUseSsl(false)
              }}
              className="btn-secondary text-[11px] disabled:opacity-50"
            >
              Mẫu Gmail TLS
            </button>
            <button
              type="button"
              onClick={handleTestSmtp}
              disabled={testingSmtp || !canManage}
              className="btn-primary text-xs disabled:opacity-50"
            >
              <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
              {testingSmtp ? 'Đang kiểm tra...' : 'Test kết nối SMTP'}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-6">
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">SMTP Host</label>
            <input
              type="text"
              value={smtpHost}
              onChange={(e) => setSmtpHost(e.target.value)}
              disabled={!canManage}
              placeholder="localhost hoặc smtp.gmail.com"
              className="input-base font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Port</label>
            <input
              type="number"
              value={smtpPort}
              onChange={(e) => setSmtpPort(e.target.value)}
              disabled={!canManage}
              placeholder="1025 / 587 / 465"
              className="input-base font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">SMTP User (Email gửi)</label>
            <input
              type="text"
              value={smtpUser}
              onChange={(e) => setSmtpUser(e.target.value)}
              disabled={!canManage}
              placeholder="Trống nếu dùng Mailpit"
              className="input-base text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">App Password SMTP</label>
            <input
              type="password"
              value={smtpPassword}
              onChange={(e) => setSmtpPassword(e.target.value)}
              disabled={!canManage}
              placeholder="Giữ trống nếu giữ nguyên"
              className="input-base text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Email hiển thị gửi đi (From)</label>
            <input
              type="email"
              value={smtpFromEmail}
              onChange={(e) => setSmtpFromEmail(e.target.value)}
              disabled={!canManage}
              placeholder="ketoan@viettech.vn"
              className="input-base text-xs"
            />
          </div>
          <div className="flex items-end gap-4 pb-2 md:col-span-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={smtpUseTls}
                disabled={!canManage}
                onChange={(e) => {
                  setSmtpUseTls(e.target.checked)
                  if (e.target.checked) setSmtpUseSsl(false)
                }}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              STARTTLS (587)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={smtpUseSsl}
                disabled={!canManage}
                onChange={(e) => {
                  setSmtpUseSsl(e.target.checked)
                  if (e.target.checked) setSmtpUseTls(false)
                }}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              SSL (465)
            </label>
          </div>
          <div className="flex items-end md:col-span-2">
            <button type="submit" disabled={!canManage} className="btn-secondary w-full text-xs disabled:opacity-50">
              Lưu cấu hình SMTP vào .env
            </button>
          </div>
        </div>
        {status?.smtp?.reply_to && (
          <div className="mt-3 text-xs text-slate-600">
            Địa chỉ nhận phản hồi tự động (<code className="font-mono">Reply-To</code>):{' '}
            <strong className="font-mono text-slate-800">{status.smtp.reply_to}</strong>
          </div>
        )}
      </form>

      {/* Real IMAP Inbound Email Reply Panel */}
      <form onSubmit={handleSaveImapConfig} className="surface-card border-l-4 border-l-sky-500 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Mail className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Đọc Email Phản hồi Khách hàng qua IMAP thật (IMAP → ERPNext Communication &amp; Debt Follow Up)
              </h2>
              <p className="text-xs text-slate-500">
                Kết nối hộp thư thật của công ty (VD: <code className="font-mono">imap.gmail.com:993</code> + Gmail App Password) để hệ thống <strong>tự động chạy ngầm định kỳ</strong> kéo email khách hàng Reply, phân loại Tranh chấp / Hẹn trả / Báo đã CK và ghi vào ERPNext.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                status?.imap?.configured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
              }`}
            >
              {status?.imap?.configured ? `Đã cấu hình (${status.imap.host})` : 'Chưa cấu hình IMAP'}
            </span>
            {status?.scheduler?.imap_poll_active ? (
              <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-[11px] font-bold text-sky-800">
                Tự kéo ngầm mỗi {status.scheduler.imap_poll_minutes} phút
              </span>
            ) : (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                Chạy ngầm: Đang chờ cấu hình / Tắt
              </span>
            )}
            <button
              type="button"
              onClick={handleTestImap}
              disabled={testingImap || !status?.imap?.configured || !canManage}
              className="btn-secondary text-xs disabled:opacity-50"
            >
              <PlugZap className="h-3.5 w-3.5" aria-hidden="true" />
              {testingImap ? 'Đang test...' : 'Test kết nối IMAP'}
            </button>
            <button
              type="button"
              onClick={handleSyncImapNow}
              disabled={syncingImap || !status?.imap?.configured || !canManage}
              className="btn-primary text-xs disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncingImap ? 'animate-spin' : ''}`} aria-hidden="true" />
              {syncingImap ? 'Đang kéo IMAP...' : 'Kéo Email phản hồi IMAP ngay'}
            </button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-6">
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">IMAP Host</label>
            <input
              type="text"
              value={imapHost}
              onChange={(e) => setImapHost(e.target.value)}
              placeholder="imap.gmail.com"
              className="input-base font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Port SSL</label>
            <input
              type="number"
              value={imapPort}
              onChange={(e) => setImapPort(e.target.value)}
              placeholder="993"
              className="input-base font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Email công ty nhận phản hồi</label>
            <input
              type="text"
              value={imapUser}
              onChange={(e) => setImapUser(e.target.value)}
              placeholder="congno.viettech@gmail.com"
              className="input-base text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">App Password (16 ký tự)</label>
            <input
              type="password"
              value={imapPassword}
              onChange={(e) => setImapPassword(e.target.value)}
              placeholder="Giữ trống nếu giữ nguyên"
              className="input-base text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">Thư mục hộp thư</label>
            <input
              type="text"
              value={imapFolder}
              onChange={(e) => setImapFolder(e.target.value)}
              placeholder="INBOX"
              className="input-base font-mono text-xs"
            />
          </div>
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600">
              Chu kỳ tự kéo ngầm (phút · nhập 0 để tắt)
            </label>
            <input
              type="number"
              min={0}
              max={1440}
              value={imapPollMinutes}
              onChange={(e) => setImapPollMinutes(e.target.value)}
              placeholder="2"
              className="input-base font-mono text-xs"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button type="submit" disabled={!canManage} className="btn-secondary w-full text-xs disabled:opacity-50">
              Lưu cấu hình IMAP &amp; Lịch chạy ngầm
            </button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
          <div>
            {status?.scheduler?.imap_poll_active ? (
              <>
                <span className="font-semibold text-sky-700">Lịch chạy ngầm đang bật:</span> tự kéo mỗi{' '}
                <strong>{status.scheduler.imap_poll_minutes} phút</strong> · Lần kế tiếp:{' '}
                <strong className="font-mono text-slate-800">
                  {status.scheduler.next_imap_poll_at
                    ? new Date(status.scheduler.next_imap_poll_at).toLocaleString('vi-VN')
                    : 'Đang lên lịch...'}
                </strong>
              </>
            ) : status?.imap?.configured ? (
              <span>Đã kết nối IMAP nhưng chu kỳ tự kéo đang đặt = 0 (chỉ kéo khi bấm nút thủ công).</span>
            ) : (
              <span>Điền đủ IMAP Host, Email công ty và App Password rồi bấm Lưu — hệ thống sẽ tự kích hoạt job chạy ngầm ngay lập tức.</span>
            )}
          </div>
          {status?.imap?.last_sync && (
            <div>
              Lần kéo gần nhất ({status.imap.last_sync.trigger === 'background_poll' ? 'Tự động ngầm' : 'Thủ công'}):{' '}
              <strong className="font-mono">{new Date(status.imap.last_sync.ran_at).toLocaleString('vi-VN')}</strong> · Quét{' '}
              <strong>{status.imap.last_sync.scanned_count}</strong> thư, gắn <strong>{status.imap.last_sync.processed_count}</strong> phản hồi vào ERPNext.
            </div>
          )}
        </div>
      </form>

      {/* Optional Gemini Key Config */}
      <form onSubmit={handleSaveAiConfig} className="surface-card p-6">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-bold text-slate-900">Cấu hình Google Gemini API (Tùy chọn)</h2>
            <p className="text-xs text-slate-500">
              Tích hợp sẵn Vietnamese Financial NLG Engine Fallback hoạt động 100% offline. Nhập API Key để nâng cấp sang Google Gemini (<code className="rounded bg-slate-100 px-1 font-mono">google-genai</code> SDK).
            </p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-4">
          <input
            type="password"
            value={geminiKey}
            onChange={(e) => setGeminiKey(e.target.value)}
            placeholder="Nhập GEMINI_API_KEY (để trống nếu giữ nguyên)"
            className="input-base"
          />
          <input
            type="text"
            value={geminiModel}
            onChange={(e) => setGeminiModel(e.target.value)}
            placeholder="Model Gemini"
            className="input-base font-mono"
          />
          <input
            type="number"
            min={0}
            max={1440}
            value={autoScanInterval}
            onChange={(e) => setAutoScanInterval(e.target.value)}
            placeholder="Quét tự động (phút, 0=tắt)"
            title="Chu kỳ tự động quét hóa đơn quá hạn (phút). Nhập 0 để tắt."
            className="input-base font-mono"
          />
          <button type="submit" disabled={!canManage} className="btn-primary disabled:opacity-50">
            Áp dụng Cấu hình AI
          </button>
        </div>
      </form>

      {/* Recent Sent Emails in Mailpit */}
      <section className="surface-card p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <Mail className="h-4 w-4" aria-hidden="true" />
            </span>
            <h2 className="text-base font-bold text-slate-900">Email nhắc nợ đã gửi gần đây (Mailpit)</h2>
          </div>
          <a
            href={status?.mailpit.ui_url || `${window.location.protocol}//${window.location.hostname}:8025`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline"
          >
            Xem tất cả trên Mailpit <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>
        {messages.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center text-xs text-slate-500">
            Chưa có email nào được gửi. Hãy sang tab <strong>AI Thu hồi Công nợ</strong> để duyệt và gửi email đầu tiên!
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {messages.slice(0, 6).map((m: any) => (
              <div key={m.ID} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <div className="min-w-0">
                  <div className="truncate font-semibold text-slate-900">{m.Subject}</div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    Tới: <span className="font-mono">{m.To?.map((t: any) => t.Address).join(', ')}</span>
                  </div>
                </div>
                <span className="font-mono text-xs text-slate-400">
                  {new Date(m.Created).toLocaleString('vi-VN')}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Core Product Workflows */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="surface-card border-t-[3px] border-t-sky-500 p-6">
          <div className="flex items-center gap-2">
            <Layers className="h-5 w-5 text-sky-600" aria-hidden="true" />
            <h3 className="font-bold text-slate-900">Quy trình Quản trị Tài chính & Đối soát (ERPNext)</h3>
          </div>
          <ol className="mt-4 space-y-3 text-xs leading-relaxed text-slate-700">
            <li className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-100 font-mono text-[11px] font-bold text-sky-800">
                1
              </span>
              <span>
                <strong>Hệ thống Hóa đơn AR/AP &amp; PDF:</strong> Vào tab <em>Hóa đơn AR/AP</em> → phát hành <code className="font-mono">Sales Invoice</code> (hỗ trợ chia kỳ 50/50), tạo <code className="font-mono">Purchase Invoice</code> (AP), tải PDF hóa đơn thật từ ERPNext Print Format và ghi nhận <code className="font-mono">Payment Entry</code>.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-100 font-mono text-[11px] font-bold text-sky-800">
                2
              </span>
              <span>
                <strong>Đối soát Ngân hàng (CSV / Excel .xlsx / Webhook Real-time):</strong> Vào tab <em>Đối soát Ngân hàng</em> → tải file CSV/Excel <code className="font-mono">.xlsx</code> (tự lưu bản gốc vào Frappe <code className="font-mono">Private Files</code>) hoặc nhận Webhook SePay/Casso → tự khớp &amp; hạch toán <code className="font-mono">Payment Entry</code> theo <code className="font-mono">Reconciliation Rule</code>.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-sky-100 font-mono text-[11px] font-bold text-sky-800">
                3
              </span>
              <span>
                <strong>Ngân sách Dự án &amp; Cron Quét Tuổi nợ 07:00:</strong> Kiểm soát <code className="font-mono">Budget</code> từng dự án và cấu hình lịch Cron quét tuổi nợ hằng ngày lưu bền trên Single DocType <code className="font-mono">Debt Policy</code>.
              </span>
            </li>
          </ol>
        </section>

        <section className="surface-card border-t-[3px] border-t-blue-600 p-6">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <h3 className="font-bold text-slate-900">Quy trình Thu hồi Công nợ Thông minh (AI Agent)</h3>
          </div>
          <ol className="mt-4 space-y-3 text-xs leading-relaxed text-slate-700">
            <li className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-100 font-mono text-[11px] font-bold text-blue-800">
                1
              </span>
              <span>
                <strong>Phân tích Uy tín Khách nợ (Credit Scoring):</strong> Vào tab <em>AI Thu hồi Công nợ</em> → so sánh <strong>An Phát</strong> (Hạng A ~90đ → <strong>Mềm dẻo</strong>) vs <strong>Đại Nam</strong> (Hạng C → <strong>Cảnh báo</strong>) vs <strong>Hưng Thịnh</strong> (Hạng D, quá hạn 68 ngày → <strong>Cảnh báo cuối/Pháp chế</strong>).
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-100 font-mono text-[11px] font-bold text-blue-800">
                2
              </span>
              <span>
                <strong>Guardrail bảo vệ (Tranh chấp & Cam kết):</strong> Chọn <strong>Tâm Đức</strong> (đang có <code className="font-mono">dispute_reason</code> trên ERPNext <code className="font-mono">Debt Follow Up</code>) → AI tự động tạm dừng, không gửi nhắc nợ.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-100 font-mono text-[11px] font-bold text-blue-800">
                3
              </span>
              <span>
                <strong>Phê duyệt 2 cấp thật (Maker–Checker ERPNext User) &amp; RAG động:</strong> Đăng nhập <code className="font-mono">nv@viettech.vn</code> (<code className="font-mono">Accounts User</code>) để soạn thư trích dẫn <code className="font-mono">Debt Policy Document</code> &amp; trình duyệt; đăng nhập <code className="font-mono">ql@viettech.vn</code> (<code className="font-mono">Accounts Manager</code>) lọc <em>Chờ duyệt</em>, xác minh số dư trực tiếp và gửi kèm PDF hóa đơn.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-blue-100 font-mono text-[11px] font-bold text-blue-800">
                4
              </span>
              <span>
                <strong>Phản hồi 2 chiều (Cổng KH HMAC &amp; IMAP Chạy ngầm):</strong> Khách hàng phản hồi qua link HMAC hoặc Reply thẳng vào email công ty → Job IMAP chạy ngầm tự kéo thư vào Frappe <code className="font-mono">Communication</code> + <code className="font-mono">Reminder Event</code> và tự kích hoạt Guardrail tạm dừng nhắc nợ!
              </span>
            </li>
          </ol>
        </section>
      </div>
    </div>
  )
}
