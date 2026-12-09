import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  HelpCircle,
  RefreshCw,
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
      const res = await api.loadSampleStatement()
      setNotice({
        type: 'ok',
        text: `Đã nhập sao kê Vietcombank (${res.source_file}): tạo mới ${res.created_count} Bank Transaction trên ERPNext (bỏ qua ${res.skipped_count} giao dịch trùng mã tham chiếu).`,
      })
      await load()
    } catch (e: any) {
      setNotice({ type: 'err', text: `Lỗi nhập sao kê mẫu: ${e.message}` })
      setLoading(false)
    }
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setLoading(true)
    try {
      const res = await api.uploadBankCsv(file)
      setNotice({ type: 'ok', text: `Đã tải lên ${file.name}: tạo mới ${res.created_count} giao dịch trên ERPNext.` })
      await load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi tải CSV: ${err.message}` })
      setLoading(false)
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
    return txs.filter((tx) => {
      const done = tx.unallocated_amount <= 0
      if (filter === 'pending') return !done
      if (filter === 'done') return done
      return true
    })
  }, [txs, filter])

  return (
    <div className="space-y-5">
      <PageHeader
        title="Tự động Đối soát Ngân hàng (Bank Reconciliation)"
        subtitle="Nhập sao kê Vietcombank vào ERPNext Bank Transaction → Tự động khớp Hóa đơn AR/AP → Kế toán xác nhận tạo Payment Entry"
        badge="Đối soát"
        actions={
          <>
            <button type="button" onClick={handleAutoReconcile} disabled={loading} className="btn-emerald text-xs">
              <Zap className="h-4 w-4" aria-hidden="true" /> Tự động Đối soát (Rule)
            </button>
            <button type="button" onClick={handleLoadSample} disabled={loading} className="btn-primary text-xs">
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" /> Nạp Sao kê Vietcombank Mẫu
            </button>
            <input ref={fileRef} type="file" accept=".csv" onChange={handleUpload} className="hidden" />
            <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary text-xs">
              <Upload className="h-4 w-4" aria-hidden="true" /> Tải CSV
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

      {/* Filter Bar */}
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
