import { useEffect, useRef, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, ExternalLink, FileSpreadsheet, RefreshCw, Sparkles, Upload, Zap } from 'lucide-react'
import { api } from '../api/client'
import type { BankTransaction } from '../types'
import { formatVND } from '../utils/format'

export default function BankReconPage() {
  const [txs, setTxs] = useState<BankTransaction[]>([])
  const [openInvoices, setOpenInvoices] = useState<{ ar: any[]; ap: any[] }>({ ar: [], ap: [] })
  const [manualPick, setManualPick] = useState<Record<string, string>>({})
  const [summary, setSummary] = useState<any>({})
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const load = async () => {
    setLoading(true)
    try {
      const [res, openRes] = await Promise.all([api.getBankTransactions(), api.getOpenInvoicesForRecon()])
      setTxs(res.transactions)
      setSummary(res.summary)
      setOpenInvoices(openRes)
    } catch (e: any) {
      setNotice(`Lỗi tải Bank Transactions: ${e.message}`)
    } finally {
      setLoading(false)
    }
  }

  const handleAutoReconcile = async () => {
    setLoading(true)
    try {
      const res = await api.autoReconcile()
      setNotice(
        `Đối soát tự động theo ERPNext Reconciliation Rule: Đã hạch toán ${res.reconciled_count} giao dịch khớp rõ, giữ lại ${res.held_for_review_count} giao dịch chênh lệch / thiếu chứng từ để kế toán kiểm tra.`
      )
      await load()
    } catch (err: any) {
      setNotice(`Lỗi auto-reconcile: ${err.message}`)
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
      setNotice(`Đã đối soát ngoại lệ thủ công: ${tx.name} ↔ ${target.name} (${formatVND(res.allocated_amount)}) → ${res.payment_entry}!`)
      await load()
    } catch (err: any) {
      setNotice(`Lỗi đối soát thủ công: ${err.message}`)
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
      setNotice(
        `Đã nhập sao kê Vietcombank (${res.source_file}): tạo mới ${res.created_count} Bank Transaction trên ERPNext (bỏ qua ${res.skipped_count} giao dịch trùng mã tham chiếu).`
      )
      await load()
    } catch (e: any) {
      setNotice(`Lỗi nhập sao kê mẫu: ${e.message}`)
      setLoading(false)
    }
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setLoading(true)
    try {
      const res = await api.uploadBankCsv(file)
      setNotice(`Đã tải lên ${file.name}: tạo mới ${res.created_count} giao dịch trên ERPNext.`)
      await load()
    } catch (err: any) {
      setNotice(`Lỗi tải CSV: ${err.message}`)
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
      setNotice(
        `Đối soát thành công! Đã tạo Payment Entry ${res.payment_entry} (${formatVND(res.allocated_amount)}) liên kết Bank Transaction ${tx.name} ↔ ${match.invoice_name}. Số dư hóa đơn còn lại: ${formatVND(res.remaining_invoice_outstanding)}.`
      )
      await load()
    } catch (err: any) {
      setNotice(`Lỗi xác nhận đối soát: ${err.message}`)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tự động Đối soát Ngân hàng (Bank Reconciliation)</h1>
          <p className="text-sm text-slate-500">
            Nhập sao kê Vietcombank vào ERPNext Bank Transaction → Tự động khớp Hóa đơn AR/AP → Kế toán xác nhận tạo Payment Entry & Bank Transaction Payments
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleAutoReconcile}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
          >
            <Zap className="h-4 w-4" /> Tự động Đối soát (Theo Rule)
          </button>
          <button
            onClick={handleLoadSample}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-sky-700"
          >
            <FileSpreadsheet className="h-4 w-4" /> Nạp Sao kê Vietcombank Mẫu
          </button>
          <input ref={fileRef} type="file" accept=".csv" onChange={handleUpload} className="hidden" />
          <button
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-4 w-4" /> Tải CSV Sao kê
          </button>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs font-medium text-slate-500">Tổng giao dịch sao kê</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{summary.total ?? 0}</div>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4">
          <div className="text-xs font-medium text-amber-800">Chờ đối soát</div>
          <div className="mt-1 text-2xl font-bold text-amber-900">{summary.unreconciled ?? 0}</div>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
          <div className="text-xs font-medium text-indigo-800">Gợi ý khớp tự động (&ge;70%)</div>
          <div className="mt-1 text-2xl font-bold text-indigo-900">{summary.auto_match_ready ?? 0}</div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
          <div className="text-xs font-medium text-emerald-800">Đã đối soát ERPNext</div>
          <div className="mt-1 text-2xl font-bold text-emerald-900">{summary.reconciled ?? 0}</div>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Đóng
          </button>
        </div>
      )}

      {/* Bank Transactions List */}
      <div className="space-y-3">
        {txs.map((tx) => {
          const isDone = tx.unallocated_amount <= 0
          return (
            <div
              key={tx.name}
              className={`rounded-xl border bg-white p-4 shadow-sm ${
                isDone ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div
                    className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                      tx.direction === 'IN' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {tx.direction === 'IN' ? <ArrowDownLeft className="h-5 w-5" /> : <ArrowUpRight className="h-5 w-5" />}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={tx.erpnext_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-indigo-600 hover:underline"
                      >
                        {tx.name} <ExternalLink className="h-3 w-3" />
                      </a>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-600">{tx.reference_number}</span>
                      <span className="text-xs text-slate-500">{tx.date}</span>
                      {isDone ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Đã đối soát ({tx.status})
                        </span>
                      ) : (
                        <>
                          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                            Chưa phân bổ: {formatVND(tx.unallocated_amount)}
                          </span>
                          {tx.recon_category_label && (
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                tx.recon_category === 'EXACT_MATCH'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : tx.recon_category === 'DISCREPANCY_PARTIAL'
                                    ? 'border-amber-200 bg-amber-50 text-amber-800'
                                    : 'border-purple-200 bg-purple-50 text-purple-800'
                              }`}
                            >
                              {tx.recon_category_label}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm font-medium text-slate-800">{tx.description}</p>
                  </div>
                </div>
                <div className="text-right">
                  <div className={`text-lg font-bold ${tx.direction === 'IN' ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {tx.direction === 'IN' ? '+' : '-'}
                    {formatVND(tx.direction === 'IN' ? tx.deposit : tx.withdrawal)}
                  </div>
                  <div className="text-xs text-slate-500">{tx.bank_account}</div>
                </div>
              </div>

              {!isDone && (
                <div className="mt-4 border-t border-slate-100 pt-3">
                  {tx.suggestions.length > 0 ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-indigo-600">
                        <Sparkles className="h-3.5 w-3.5" /> Đề xuất khớp tự động từ ERPNext
                      </div>
                      {tx.suggestions.map((m) => (
                        <div
                          key={m.invoice_name}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-indigo-100 bg-indigo-50/40 px-3.5 py-2.5"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-indigo-800">{m.invoice_name}</span>
                              <span className="text-sm font-semibold text-slate-900">{m.party_name}</span>
                              <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[11px] font-bold text-white">
                                Độ tin cậy {m.confidence}%
                              </span>
                              <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                {m.match_type === 'EXACT' ? 'Khớp 100% số dư' : m.match_type === 'PARTIAL' ? 'Thu từng phần' : m.match_type}
                              </span>
                              {m.matched_rule && (
                                <span className="rounded bg-sky-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-sky-800">
                                  Rule: {m.matched_rule}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 text-xs text-slate-600">
                              {m.reasons.join(' · ')} · Số dư hóa đơn: <strong>{formatVND(m.outstanding_amount)}</strong> → Phân bổ:{' '}
                              <strong className="text-emerald-700">{formatVND(m.allocated_amount)}</strong>
                            </div>
                          </div>
                          <button
                            onClick={() => handleConfirmMatch(tx, m)}
                            disabled={busyId === tx.name}
                            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
                          >
                            {busyId === tx.name ? 'Đang hạch toán ERPNext...' : 'Xác nhận Đối soát & Tạo Payment Entry'}
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-purple-300 bg-purple-50/40 px-3.5 py-2.5 text-xs text-slate-700">
                      <span>
                        <strong>Ngoại lệ thiếu chứng từ:</strong> Không tự khớp được theo Rule — Kế toán có thể chọn hóa đơn mở để gán phân bổ thủ công:
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          value={manualPick[tx.name] || ''}
                          onChange={(e) => setManualPick({ ...manualPick, [tx.name]: e.target.value })}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="">-- Chọn hóa đơn mở trên ERPNext --</option>
                          {(tx.direction === 'IN' ? openInvoices.ar : openInvoices.ap).map((inv) => (
                            <option key={inv.name} value={inv.name}>
                              {inv.name} · {inv.party} ({formatVND(inv.outstanding_amount)})
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => handleManualReconcile(tx)}
                          disabled={!manualPick[tx.name] || busyId === tx.name}
                          className="rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-purple-700 disabled:opacity-50"
                        >
                          Gán & Đối soát
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
