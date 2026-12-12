import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HelpCircle,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  Zap,
} from 'lucide-react'
import { api } from '../api/client'
import { NoticeBanner, PageHeader } from '../components/UiPrimitives'
import type { BankTransaction } from '../types'
import { formatVND } from '../utils/format'

type NoticeState = { type: 'ok' | 'err' | 'info'; text: string } | null

export default function BankReconPage() {
  const [txs, setTxs] = useState<BankTransaction[]>([])
  const [openInvoices, setOpenInvoices] = useState<{ ar: any[]; ap: any[] }>({ ar: [], ap: [] })
  const [manualPick, setManualPick] = useState<Record<string, string>>({})
  const [summary, setSummary] = useState<any>({})
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<NoticeState>(null)
  const [filter, setFilter] = useState<'all' | 'pending' | 'done'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [autoReconcileOnImport, setAutoReconcileOnImport] = useState<boolean>(true)
  const [showWebhookPanel, setShowWebhookPanel] = useState<boolean>(false)
  const [whInvoice, setWhInvoice] = useState<string>('')
  const [whRef, setWhRef] = useState<string>(() => `VCBWH${Date.now().toString().slice(-6)}`)
  const [whAmount, setWhAmount] = useState<string>('')
  const [whDesc, setWhDesc] = useState<string>('')
  const [whSecret, setWhSecret] = useState<string>('')
  const [whBusy, setWhBusy] = useState<boolean>(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    setLoading(true)
    try {
      const [res, openRes] = await Promise.all([api.getBankTransactions(), api.getOpenInvoicesForRecon()])
      setTxs(res.transactions)
      setSummary(res.summary)
      setOpenInvoices(openRes)
    } catch (e: any) {
      setNotice({ type: 'err', text: `Lỗi tải Bank Transactions: ${e.message}` })
    } finally {
      setLoading(false)
    }
  }

  const handleAutoReconcile = async () => {
    if (
      !window.confirm(
        'Xác nhận chạy Tự động Đối soát hàng loạt theo Reconciliation Rule (chỉ tự động hạch toán Payment Entry cho giao dịch khớp rõ 100%)?',
      )
    ) {
      return
    }
    setLoading(true)
    try {
      const res = await api.autoReconcile()
      setNotice({
        type: 'ok',
        text: `Đối soát tự động theo ERPNext Reconciliation Rule: Đã hạch toán ${res.reconciled_count} giao dịch khớp rõ, giữ lại ${res.held_for_review_count} giao dịch chênh lệch / thiếu chứng từ để kế toán kiểm tra.`,
      })
      await load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi auto-reconcile: ${err.message}` })
      setLoading(false)
    }
  }

  const handleManualReconcile = async (tx: BankTransaction) => {
    const invName = manualPick[tx.name]
    if (!invName) return
    const list = tx.direction === 'IN' ? openInvoices.ar : openInvoices.ap
    const target = list.find((i) => i.name === invName)
    if (!target) return
    setBusyId(tx.name)
    try {
      const res = await api.confirmReconciliation({
        bank_transaction_name: tx.name,
        invoice_doctype: target.doctype,
        invoice_name: target.name,
        allocated_amount: Math.min(tx.unallocated_amount, target.outstanding_amount),
      })
      setNotice({
        type: 'ok',
        text: `Đã đối soát ngoại lệ thủ công: ${tx.name} ↔ ${target.name} (${formatVND(res.allocated_amount)}) → ${res.payment_entry}!`,
      })
      await load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi đối soát thủ công: ${err.message}` })
    } finally {
      setBusyId(null)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleLoadSample = async () => {
    setLoading(true)
    try {
      const res = await api.loadSampleStatement(autoReconcileOnImport)
      const autoMsg = res.auto_reconcile
        ? ` | Tự động đối soát ngay: đã hạch toán ${res.auto_reconcile.reconciled_count} GD, giữ lại ${res.auto_reconcile.held_for_review_count} GD để kế toán kiểm tra.`
        : ''
      setNotice({
        type: 'ok',
        text: `Đã nhập sao kê Vietcombank (${res.source_file}): tạo mới ${res.created_count} Bank Transaction trên ERPNext (bỏ qua ${res.skipped_count} giao dịch trùng mã tham chiếu).${autoMsg}`,
      })
      await load()
    } catch (e: any) {
      setNotice({ type: 'err', text: `Lỗi nhập sao kê mẫu: ${e.message}` })
      setLoading(false)
    }
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLoading(true)
    try {
      const res = await api.uploadBankStatement(file, autoReconcileOnImport)
      const autoMsg = res.auto_reconcile
        ? ` | Tự động đối soát ngay: đã hạch toán ${res.auto_reconcile.reconciled_count} GD, giữ lại ${res.auto_reconcile.held_for_review_count} GD chờ duyệt.`
        : ''
      const errMsg = res.error_count ? ` (${res.error_count} dòng lỗi)` : ''
      const archiveMsg = res.private_file?.file_url
        ? ` · Đã lưu bản gốc vào Frappe Private Files (${res.private_file.file_url})`
        : ''
      setNotice({
        type: 'ok',
        text: `Đã tải lên ${file.name} (${String(res.file_type || '').toUpperCase()}): tạo mới ${res.created_count} giao dịch, bỏ qua ${res.skipped_count} trùng${errMsg}${archiveMsg}.${autoMsg}`,
      })
      await load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi tải sao kê CSV/Excel: ${err.message}` })
      setLoading(false)
    }
  }

  const handlePickWebhookInvoice = (invName: string) => {
    setWhInvoice(invName)
    const found = openInvoices.ar.find((i) => i.name === invName)
    if (found) {
      setWhAmount(String(Math.round(found.outstanding_amount)))
      setWhDesc(`${found.party} TT HOA DON ${found.name} QUA WEBHOOK`)
      setWhRef(`VCBWH${Date.now().toString().slice(-6)}`)
    }
  }

  const handleSendWebhook = async (e: React.FormEvent) => {
    e.preventDefault()
    const amt = Number(whAmount)
    if (!whRef.trim() || !amt || amt <= 0) {
      setNotice({ type: 'err', text: 'Vui lòng nhập Mã giao dịch và Số tiền (> 0) trước khi bắn Webhook.' })
      return
    }
    setWhBusy(true)
    try {
      const res = await api.sendBankWebhook(
        {
          source: 'sepay_vcb_demo',
          reference_number: whRef.trim(),
          amount: amt,
          direction: 'IN',
          description: whDesc.trim() || `CHUYEN KHOAN ${whRef.trim()}`,
          date: new Date().toISOString().slice(0, 10),
        },
        autoReconcileOnImport,
        whSecret,
      )
      const autoMsg = res.auto_reconcile
        ? ` | Tự động đối soát ngay: đã hạch toán ${res.auto_reconcile.reconciled_count} GD, giữ lại ${res.auto_reconcile.held_for_review_count} GD chờ duyệt.`
        : ''
      setNotice({
        type: 'ok',
        text: `Webhook ngân hàng (${res.source}) thành công: tạo mới ${res.created_count} Bank Transaction (bỏ qua ${res.skipped_count} trùng).${autoMsg}`,
      })
      setWhRef(`VCBWH${Date.now().toString().slice(-6)}`)
      await load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi gửi Webhook ngân hàng: ${err.message}` })
    } finally {
      setWhBusy(false)
    }
  }

  const handleConfirmMatch = async (tx: BankTransaction, match: NonNullable<BankTransaction['best_match']>) => {
    setBusyId(tx.name)
    try {
      const res = await api.confirmReconciliation({
        bank_transaction_name: tx.name,
        invoice_doctype: match.invoice_doctype,
        invoice_name: match.invoice_name,
        allocated_amount: match.allocated_amount,
      })
      setNotice({
        type: 'ok',
        text: `Đối soát thành công! Đã tạo Payment Entry ${res.payment_entry} (${formatVND(res.allocated_amount)}) liên kết Bank Transaction ${tx.name} ↔ ${match.invoice_name}. Số dư hóa đơn còn lại: ${formatVND(res.remaining_invoice_outstanding)}.`,
      })
      await load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi xác nhận đối soát: ${err.message}` })
    } finally {
      setBusyId(null)
    }
  }

  const filteredTxs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return txs.filter((tx) => {
      const done = tx.unallocated_amount <= 0
      if (filter === 'pending' && done) return false
      if (filter === 'done' && !done) return false
      if (!q) return true
      return (
        tx.name.toLowerCase().includes(q) ||
        (tx.reference_number || '').toLowerCase().includes(q) ||
        (tx.description || '').toLowerCase().includes(q) ||
        (tx.best_match?.invoice_name || '').toLowerCase().includes(q) ||
        (tx.best_match?.party_name || '').toLowerCase().includes(q)
      )
    })
  }, [txs, filter, searchQuery])

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tự động Đối soát Ngân hàng (Bank Reconciliation)"
        subtitle="Nhập sao kê Vietcombank vào ERPNext Bank Transaction → Tự động khớp Hóa đơn AR/AP → Kế toán xác nhận tạo Payment Entry"
        badge="Đối soát"
        actions={
          <>
            <label
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-xs font-medium text-emerald-800"
              title="Khi bật, hệ thống sẽ tự động đối soát theo Reconciliation Rule ngay sau khi nạp file CSV/Excel"
            >
              <input
                type="checkbox"
                checked={autoReconcileOnImport}
                onChange={(e) => setAutoReconcileOnImport(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-emerald-400 text-emerald-600 focus:ring-emerald-500"
              />
              Tự đối soát khi nạp
            </label>
            <button type="button" onClick={handleAutoReconcile} disabled={loading} className="btn-emerald text-xs">
              <Zap className="h-4 w-4" aria-hidden="true" /> Tự động Đối soát (Rule)
            </button>
            <button type="button" onClick={handleLoadSample} disabled={loading} className="btn-primary text-xs">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Nạp Sao kê Vietcombank Mẫu
            </button>
            <input ref={fileRef} type="file" accept=".csv,.xlsx" onChange={handleUpload} className="hidden" />
            <button type="button" onClick={() => fileRef.current?.click()} disabled={loading} className="btn-secondary text-xs">
              <Upload className="h-4 w-4" aria-hidden="true" /> Tải CSV / Excel (.xlsx)
            </button>
            <a
              href="/api/bank-reconciliation/sample-template.xlsx"
              download="vietcombank_statement_sample.xlsx"
              className="btn-secondary text-xs"
              title="Tải file sao kê Excel (.xlsx) mẫu để thử nghiệm"
            >
              <Download className="h-4 w-4" aria-hidden="true" /> Mẫu .xlsx
            </a>
            <button
              type="button"
              onClick={() => setShowWebhookPanel((v) => !v)}
              className="btn-secondary text-xs"
              title="Giả lập ngân hàng bắn biến động số dư real-time vào POST /api/bank-reconciliation/webhook"
            >
              <Radio className="h-4 w-4 text-emerald-600" aria-hidden="true" /> Webhook NH
            </button>
            <button type="button" onClick={load} className="btn-secondary" aria-label="Làm mới giao dịch ngân hàng">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </>
        }
      />

      {/* Summary KPI Bar */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="surface-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng giao dịch sao kê</div>
          <div className="tabular-nums-strict mt-1.5 text-2xl font-extrabold text-slate-900">{summary.total ?? 0}</div>
        </div>
        <div className="surface-card border-amber-200/90 bg-amber-50/40 p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Chờ đối soát</div>
          <div className="tabular-nums-strict mt-1.5 text-2xl font-extrabold text-amber-900">
            {summary.unreconciled ?? 0}
          </div>
        </div>
        <div className="surface-card border-blue-200/90 bg-blue-50/40 p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-blue-800">Gợi ý khớp tự động (&ge;70%)</div>
          <div className="tabular-nums-strict mt-1.5 text-2xl font-extrabold text-blue-900">
            {summary.auto_match_ready ?? 0}
          </div>
        </div>
        <div className="surface-card border-emerald-200/90 bg-emerald-50/40 p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Đã đối soát ERPNext</div>
          <div className="tabular-nums-strict mt-1.5 text-2xl font-extrabold text-emerald-900">
            {summary.reconciled ?? 0}
          </div>
        </div>
      </div>

      {notice && <NoticeBanner type={notice.type} text={notice.text} onClose={() => setNotice(null)} />}

      {showWebhookPanel && (
        <form onSubmit={handleSendWebhook} className="surface-card border-emerald-200 bg-emerald-50/30 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Giả lập Webhook Biến động Số dư Ngân hàng (<code className="text-xs text-emerald-700">POST /api/bank-reconciliation/webhook</code>)
              </h3>
              <p className="text-xs text-slate-600">
                Hỗ trợ JSON chuẩn, SePay và Casso. Chọn nhanh 1 hóa đơn đang nợ để điền sẵn số tiền &amp; nội dung chuyển khoản rồi bấm gửi.
              </p>
            </div>
            <button type="button" onClick={() => setShowWebhookPanel(false)} className="btn-secondary text-xs">
              Đóng
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Chọn nhanh hóa đơn AR (tùy chọn)</label>
              <select
                value={whInvoice}
                onChange={(e) => handlePickWebhookInvoice(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">-- Nhập tay hoặc chọn hóa đơn --</option>
                {openInvoices.ar.map((inv) => (
                  <option key={inv.name} value={inv.name}>
                    {inv.name} · {inv.party} ({formatVND(inv.outstanding_amount)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Mã giao dịch (Reference)</label>
              <input
                type="text"
                value={whRef}
                onChange={(e) => setWhRef(e.target.value)}
                placeholder="VCBWH123456"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Số tiền vào (VND)</label>
              <input
                type="number"
                min={1}
                value={whAmount}
                onChange={(e) => setWhAmount(e.target.value)}
                placeholder="45000000"
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">Nội dung chuyển khoản</label>
              <input
                type="text"
                value={whDesc}
                onChange={(e) => setWhDesc(e.target.value)}
                placeholder="AN PHAT TT HOA DON ACC-SINV-..."
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                required
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={whSecret}
                onChange={(e) => setWhSecret(e.target.value)}
                placeholder="X-Webhook-Secret (nếu có đặt trong .env)"
                className="w-64 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <span className="text-xs text-slate-500">
                {autoReconcileOnImport ? 'Đang bật: Tự đối soát ngay sau khi nhận Webhook' : 'Đang tắt: Chỉ tạo Bank Transaction'}
              </span>
            </div>
            <button type="submit" disabled={whBusy} className="btn-emerald text-xs">
              <Radio className="h-4 w-4" aria-hidden="true" /> {whBusy ? 'Đang gửi...' : 'Bắn Webhook Ngân hàng'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl border border-slate-200/90 bg-slate-100/80 p-1">
          {(
            [
              ['all', `Tất cả (${txs.length})`],
              ['pending', `Chờ đối soát (${summary.unreconciled ?? 0})`],
              ['done', `Đã đối soát (${summary.reconciled ?? 0})`],
            ] as [typeof filter, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filter === key ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative min-w-[240px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm mã GD, nội dung CK, mã HĐ..."
            className="input-base py-1.5 pl-9 text-xs"
          />
        </div>
      </div>

      {/* Bank Transactions List */}
      <div className="space-y-3.5">
        {filteredTxs.map((tx) => {
          const isDone = tx.unallocated_amount <= 0
          return (
            <article
              key={tx.name}
              className={`surface-card overflow-hidden transition ${
                isDone ? 'border-emerald-200/90 bg-emerald-50/15' : 'border-slate-200/90'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4 p-5">
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                  <div
                    className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                      tx.direction === 'IN'
                        ? 'bg-emerald-100/90 text-emerald-700'
                        : 'bg-amber-100/90 text-amber-800'
                    }`}
                  >
                    {tx.direction === 'IN' ? (
                      <ArrowDownLeft className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={tx.erpnext_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs font-bold text-blue-700 hover:underline"
                      >
                        {tx.name} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                        {tx.reference_number}
                      </span>
                      <span className="font-mono text-xs text-slate-500">{tx.date}</span>
                      {isDone ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-100/80 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> Đã đối soát ({tx.status})
                        </span>
                      ) : (
                        <>
                          <span className="tabular-nums-strict rounded-full border border-amber-200 bg-amber-100/80 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                            Chưa phân bổ: {formatVND(tx.unallocated_amount)}
                          </span>
                          {tx.recon_category_label && (
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                tx.recon_category === 'EXACT_MATCH'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                  : tx.recon_category === 'DISCREPANCY_PARTIAL'
                                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                                    : 'border-violet-200 bg-violet-50 text-violet-800'
                              }`}
                            >
                              {tx.recon_category_label}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <p className="mt-2 text-sm font-medium leading-relaxed text-slate-800">{tx.description}</p>
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={`tabular-nums-strict font-mono text-lg font-extrabold ${
                      tx.direction === 'IN' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {tx.direction === 'IN' ? '+' : '-'}
                    {formatVND(tx.direction === 'IN' ? tx.deposit : tx.withdrawal)}
                  </div>
                  <div className="mt-0.5 text-xs font-medium text-slate-500">{tx.bank_account}</div>
                </div>
              </div>

              {!isDone && (
                <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                  {tx.suggestions.length > 0 ? (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-700">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Đề xuất khớp tự động từ ERPNext
                      </div>
                      {tx.suggestions.map((m) => (
                        <div
                          key={m.invoice_name}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200/80 bg-white px-4 py-3 shadow-sm"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-blue-800">{m.invoice_name}</span>
                              <span className="text-sm font-bold text-slate-900">{m.party_name}</span>
                              <span className="tabular-nums-strict rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                                Độ tin cậy {m.confidence}%
                              </span>
                              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                {m.match_type === 'EXACT'
                                  ? 'Khớp 100% số dư'
                                  : m.match_type === 'PARTIAL'
                                    ? 'Thu từng phần'
                                    : m.match_type}
                              </span>
                              {m.matched_rule && (
                                <span className="rounded-md bg-sky-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-800 ring-1 ring-inset ring-sky-200">
                                  Rule: {m.matched_rule}
                                </span>
                              )}
                            </div>
                            <div className="tabular-nums-strict mt-1.5 text-xs text-slate-600">
                              {m.reasons.join(' · ')} · Số dư HĐ: <strong className="text-slate-900">{formatVND(m.outstanding_amount)}</strong> → Phân bổ:{' '}
                              <strong className="text-emerald-700">{formatVND(m.allocated_amount)}</strong>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleConfirmMatch(tx, m)}
                            disabled={busyId === tx.name}
                            className="btn-emerald shrink-0 text-xs"
                          >
                            {busyId === tx.name ? 'Đang hạch toán ERPNext...' : 'Xác nhận Đối soát & Tạo Payment Entry'}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-violet-300 bg-violet-50/50 px-4 py-3 text-xs text-slate-700">
                      <span className="flex items-start gap-2">
                        <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-violet-600" aria-hidden="true" />
                        <span>
                          <strong className="text-violet-950">Ngoại lệ thiếu chứng từ:</strong> Không tự khớp được theo Rule — Kế toán chọn hóa đơn mở để gán phân bổ thủ công:
                        </span>
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={manualPick[tx.name] || ''}
                          onChange={(e) => setManualPick({ ...manualPick, [tx.name]: e.target.value })}
                          className="input-base w-auto py-1.5 text-xs"
                        >
                          <option value="">-- Chọn hóa đơn mở trên ERPNext --</option>
                          {(tx.direction === 'IN' ? openInvoices.ar : openInvoices.ap).map((inv) => (
                            <option key={inv.name} value={inv.name}>
                              {inv.name} · {inv.party} ({formatVND(inv.outstanding_amount)})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => handleManualReconcile(tx)}
                          disabled={!manualPick[tx.name] || busyId === tx.name}
                          className="inline-flex cursor-pointer items-center rounded-xl bg-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Gán & Đối soát
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </article>
          )
        })}

        {filteredTxs.length === 0 && (
          <div className="surface-card p-10 text-center text-sm text-slate-500">
            Chưa có giao dịch ngân hàng nào trong bộ lọc này. Hãy bấm <strong>Nạp Sao kê Vietcombank Mẫu</strong> ở trên để bắt đầu.
          </div>
        )}
      </div>
    </div>
  )
}
