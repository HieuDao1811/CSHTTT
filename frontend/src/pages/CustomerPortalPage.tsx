import { useEffect, useState } from 'react'
import {
  Building2,
  CalendarCheck,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Landmark,
  MessageSquareWarning,
  Send,
} from 'lucide-react'
import { api } from '../api/client'
import { LoadingState, NoticeBanner } from '../components/UiPrimitives'
import { formatVND } from '../utils/format'

export default function CustomerPortalPage({
  initialInvoice,
  initialToken,
}: {
  initialInvoice?: string | null
  initialToken?: string | null
}) {
  const [customers, setCustomers] = useState<any[]>([])
  const [selectedCustomer, setSelectedCustomer] = useState<string>('')
  const [portalData, setPortalData] = useState<any>(null)
  const [activeInv, setActiveInv] = useState<string | null>(initialInvoice || null)
  const [action, setAction] = useState<'promise' | 'claim_payment' | 'dispute'>('claim_payment')
  const [promiseDate, setPromiseDate] = useState('')
  const [transferRef, setTransferRef] = useState('VCBFT261203999')
  const [transferAmount, setTransferAmount] = useState('')
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const loadCustomers = async () => {
    setLoading(true)
    try {
      if (initialInvoice) {
        const invData = await api.portalInvoice(initialInvoice, initialToken)
        setPortalData(invData)
        setSelectedCustomer(invData.customer)
        setActiveInv(initialInvoice)
        const matched = invData.invoices?.find((i: any) => i.name === initialInvoice)
        if (matched) setTransferAmount(String(matched.outstanding_amount))
        try {
          const res = await api.portalCustomers()
          setCustomers(res.customers || [])
        } catch {
          // Demo switcher disabled when DEMO_MODE=false; signed invoice link still works cleanly
          setCustomers([])
        }
      } else {
        const res = await api.portalCustomers()
        setCustomers(res.customers || [])
        if (res.customers?.length) {
          const first = res.customers[0].customer
          setSelectedCustomer(first)
          const data = await api.portalCustomer(first)
          setPortalData(data)
          const firstOpen = data.invoices?.find((i: any) => i.outstanding_amount > 0)
          if (firstOpen) {
            setActiveInv(firstOpen.name)
            setTransferAmount(String(firstOpen.outstanding_amount))
          }
        }
      }
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadCustomers()
  }, [initialInvoice, initialToken])

  const handleSelectCustomer = async (cname: string) => {
    setSelectedCustomer(cname)
    setLoading(true)
    setNotice(null)
    try {
      const data = await api.portalCustomer(cname)
      setPortalData(data)
      const firstOpen = data.invoices?.find((i: any) => i.outstanding_amount > 0)
      setActiveInv(firstOpen ? firstOpen.name : null)
      if (firstOpen) setTransferAmount(String(firstOpen.outstanding_amount))
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    } finally {
      setLoading(false)
    }
  }

  const handleSubmitResponse = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeInv) return
    setSubmitting(true)
    setNotice(null)
    try {
      const currentInvObj = portalData?.invoices?.find((i: any) => i.name === activeInv)
      const tokenToSend = (activeInv === initialInvoice ? initialToken : null) || currentInvObj?.portal_token
      const res = await api.portalRespond({
        invoice_name: activeInv,
        action,
        promise_date: action === 'promise' ? promiseDate : undefined,
        transfer_ref: action === 'claim_payment' ? transferRef : undefined,
        transfer_amount: action === 'claim_payment' && transferAmount ? Number(transferAmount) : undefined,
        note,
        token: tokenToSend || undefined,
      })
      setNotice({ type: 'ok', text: res.message })
      setNote('')
      if (initialInvoice && customers.length === 0) {
        setPortalData(await api.portalInvoice(initialInvoice, initialToken))
      } else if (selectedCustomer) {
        setPortalData(await api.portalCustomer(selectedCustomer))
      }
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  const copyText = (key: string, txt: string) => {
    navigator.clipboard?.writeText(txt)
    setCopiedKey(key)
    setNotice({ type: 'ok', text: `Đã sao chép: ${txt}` })
    setTimeout(() => setCopiedKey(null), 1800)
  }

  const activeInvoiceObj = portalData?.invoices?.find((i: any) => i.name === activeInv) || null

  return (
    <div className="space-y-6">
      {/* Executive Branded Hero Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0B1220] via-[#102347] to-[#1D4ED8] p-6 text-white shadow-card sm:p-7">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-sky-400/20 blur-3xl"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-5">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-200 backdrop-blur-sm">
              Cổng Tự phục vụ Khách hàng · Customer Self-Service Portal
            </span>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-white">
              Tra cứu Công nợ & Phản hồi Thanh toán Trực tuyến
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-200/90">
              Vòng lặp 2 chiều trực tiếp với ERPNext: Khách hàng mở liên kết từ email → Hẹn ngày trả / Báo đã chuyển khoản / Gửi khiếu nại → Tự động đồng bộ <code className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-xs">Debt Follow Up</code> & kích hoạt Guardrail AI.
            </p>
          </div>
          {customers.length > 0 && (
            <div className="w-full min-w-[270px] sm:w-auto">
              <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-sky-200">
                Đóng vai Khách hàng (Demo Switcher)
              </label>
              <select
                value={selectedCustomer}
                onChange={(e) => handleSelectCustomer(e.target.value)}
                className="w-full cursor-pointer rounded-xl border border-white/25 bg-white/10 px-3.5 py-2.5 text-sm font-semibold text-white backdrop-blur-md transition hover:bg-white/15 focus:outline-none focus:ring-2 focus:ring-white/60"
              >
                {customers.map((c) => (
                  <option key={c.customer} value={c.customer} className="text-slate-900">
                    {c.customer} ({c.open_invoices} HĐ mở)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {notice && <NoticeBanner type={notice.type} text={notice.text} onClose={() => setNotice(null)} />}

      {loading && !portalData ? (
        <LoadingState label="Đang tải cổng thông tin khách hàng từ ERPNext..." />
      ) : (
        portalData && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Customer Summary + Invoices */}
            <div className="space-y-4 lg:col-span-7">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="surface-card p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng dư nợ hiện tại</div>
                  <div className="tabular-nums-strict mt-1.5 font-mono text-lg font-extrabold text-slate-900">
                    {formatVND(portalData.summary.total_outstanding)}
                  </div>
                </div>
                <div className="surface-card border-rose-200/90 bg-rose-50/40 p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Nợ quá hạn cần xử lý</div>
                  <div className="tabular-nums-strict mt-1.5 font-mono text-lg font-extrabold text-rose-700">
                    {formatVND(portalData.summary.overdue_outstanding)}
                  </div>
                </div>
                <div className="surface-card border-emerald-200/90 bg-emerald-50/40 p-4">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Đã thanh toán</div>
                  <div className="tabular-nums-strict mt-1.5 font-mono text-lg font-extrabold text-emerald-700">
                    {formatVND(portalData.summary.paid_total)}
                  </div>
                </div>
              </div>

              <section className="surface-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-3.5">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Building2 className="h-4 w-4 text-blue-600" aria-hidden="true" />
                    Hóa đơn của {portalData.customer}
                  </div>
                  <span className="font-mono text-xs text-slate-500">{portalData.email}</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {portalData.invoices.map((inv: any) => {
                    const isSel = activeInv === inv.name
                    const isPaid = inv.outstanding_amount <= 0
                    return (
                      <button
                        type="button"
                        key={inv.name}
                        onClick={() => {
                          setActiveInv(inv.name)
                          setTransferAmount(String(inv.outstanding_amount))
                        }}
                        className={`relative block w-full cursor-pointer p-4 text-left transition ${
                          isSel ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        {isSel && (
                          <span aria-hidden="true" className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-blue-600" />
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-sm font-bold text-blue-700">{inv.name}</span>
                              {isPaid ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Đã thanh toán
                                </span>
                              ) : inv.overdue_days > 0 ? (
                                <span className="rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                                  Quá hạn {inv.overdue_days} ngày
                                </span>
                              ) : (
                                <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700">
                                  Trong hạn
                                </span>
                              )}
                              {inv.follow_up?.status && !isPaid && (
                                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                                  Hồ sơ: {inv.follow_up.status}
                                </span>
                              )}
                            </div>
                            <div className="mt-1.5 text-xs text-slate-500">
                              Ngày xuất: <span className="font-mono">{inv.posting_date}</span> · Hạn thanh toán:{' '}
                              <strong className="font-mono text-slate-700">{inv.due_date}</strong>
                            </div>
                          </div>
                          <div className="tabular-nums-strict text-right">
                            <div className="font-mono text-base font-extrabold text-slate-900">
                              {formatVND(inv.outstanding_amount)}
                            </div>
                            {inv.paid_amount > 0 && !isPaid && (
                              <div className="text-xs font-medium text-emerald-700">
                                Đã trả: {formatVND(inv.paid_amount)}
                              </div>
                            )}
                          </div>
                        </div>

                        {inv.payment_schedule?.length > 1 && (
                          <div className="mt-2.5 flex flex-wrap gap-2 rounded-lg bg-slate-100/80 px-3 py-1.5 text-[11px] text-slate-600">
                            <span className="font-semibold text-slate-700">Kỳ thanh toán:</span>
                            {inv.payment_schedule.map((ps: any, idx: number) => (
                              <span key={idx} className="tabular-nums-strict">
                                • {ps.description || `Kỳ ${idx + 1}`}: {formatVND(ps.payment_amount)} ({ps.due_date})
                              </span>
                            ))}
                          </div>
                        )}
                      </button>
                    )
                  })}
                </div>
              </section>
            </div>

            {/* Right: Bank Transfer Card + Self-Service Response Form */}
            <div className="space-y-4 lg:col-span-5">
              {/* Bank Transfer Card */}
              <section className="surface-card border-sky-200/90 bg-gradient-to-br from-sky-50/70 to-white p-5">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white">
                    <Landmark className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Thông tin Chuyển khoản Thanh toán (VND)</h3>
                    <p className="text-[11px] text-slate-500">Bấm để sao chép nhanh số tài khoản & cú pháp đối soát</p>
                  </div>
                </div>
                <div className="mt-4 space-y-2.5 text-xs text-slate-700">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Ngân hàng</span>
                    <strong className="text-right text-slate-900">{portalData.bank_info.bank_name}</strong>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Số tài khoản</span>
                    <button
                      type="button"
                      onClick={() => copyText('acc', portalData.bank_info.account_no)}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 font-mono text-sm font-bold text-sky-800 shadow-sm ring-1 ring-sky-200 transition hover:bg-sky-50"
                    >
                      {portalData.bank_info.account_no}
                      {copiedKey === 'acc' ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500">Chủ tài khoản</span>
                    <strong className="text-slate-900">{portalData.bank_info.account_holder}</strong>
                  </div>
                  {activeInvoiceObj && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-white px-3.5 py-2.5 shadow-sm">
                      <span className="font-medium text-slate-500">Nội dung CK</span>
                      <button
                        type="button"
                        onClick={() => copyText('memo', activeInvoiceObj.transfer_memo)}
                        className="inline-flex cursor-pointer items-center gap-1.5 font-mono text-xs font-bold text-blue-700 hover:underline"
                      >
                        {activeInvoiceObj.transfer_memo}
                        {copiedKey === 'memo' ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* Self-Service Response Form */}
              <form onSubmit={handleSubmitResponse} className="surface-card p-5">
                <h3 className="text-base font-bold text-slate-900">
                  Gửi Phản hồi cho{' '}
                  <span className="font-mono text-blue-700">{activeInv || '(Chọn hóa đơn)'}</span>
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Phản hồi sẽ cập nhật trực tiếp lên ERPNext <code className="rounded bg-slate-100 px-1 font-mono">Debt Follow Up</code> và tự kích hoạt Guardrail tạm dừng nhắc nợ.
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setAction('claim_payment')}
                    className={`cursor-pointer rounded-xl border p-2.5 text-center text-xs font-semibold transition ${
                      action === 'claim_payment'
                        ? 'border-violet-400 bg-violet-50 text-violet-900 ring-2 ring-violet-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <CreditCard className="mx-auto mb-1 h-4 w-4" aria-hidden="true" /> Báo đã CK
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction('promise')}
                    className={`cursor-pointer rounded-xl border p-2.5 text-center text-xs font-semibold transition ${
                      action === 'promise'
                        ? 'border-sky-400 bg-sky-50 text-sky-900 ring-2 ring-sky-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <CalendarCheck className="mx-auto mb-1 h-4 w-4" aria-hidden="true" /> Hẹn ngày trả
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction('dispute')}
                    className={`cursor-pointer rounded-xl border p-2.5 text-center text-xs font-semibold transition ${
                      action === 'dispute'
                        ? 'border-amber-400 bg-amber-50 text-amber-900 ring-2 ring-amber-200'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-white'
                    }`}
                  >
                    <MessageSquareWarning className="mx-auto mb-1 h-4 w-4" aria-hidden="true" /> Tranh chấp
                  </button>
                </div>

                <div className="mt-4 space-y-3">
                  {action === 'claim_payment' && (
                    <>
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                          Mã giao dịch ngân hàng (UNC / FT)
                        </label>
                        <input
                          type="text"
                          value={transferRef}
                          onChange={(e) => setTransferRef(e.target.value)}
                          className="input-base font-mono"
                          required
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-slate-700">Số tiền đã chuyển (VND)</label>
                        <input
                          type="number"
                          value={transferAmount}
                          onChange={(e) => setTransferAmount(e.target.value)}
                          className="input-base font-mono"
                          required
                        />
                      </div>
                    </>
                  )}

                  {action === 'promise' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        Ngày cam kết thanh toán (Promise-to-Pay)
                      </label>
                      <input
                        type="date"
                        value={promiseDate}
                        onChange={(e) => setPromiseDate(e.target.value)}
                        className="input-base"
                        required
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                      {action === 'dispute' ? 'Lý do khiếu nại / tranh chấp *' : 'Ghi chú bổ sung'}
                    </label>
                    <textarea
                      rows={3}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      required={action === 'dispute'}
                      placeholder={
                        action === 'dispute'
                          ? 'VD: Cần đối chiếu lại số lượng license bàn giao trong biên bản nghiệm thu...'
                          : 'Ghi chú cho Phòng Kế toán VietTech Solutions...'
                      }
                      className="input-base"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !activeInv || (activeInvoiceObj && activeInvoiceObj.outstanding_amount <= 0)}
                  className="btn-primary mt-5 w-full py-2.5"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {submitting ? 'Đang gửi lên ERPNext...' : 'Gửi Xác nhận về Phòng Kế toán'}
                </button>
              </form>
            </div>
          </div>
        )
      )}
    </div>
  )
}
