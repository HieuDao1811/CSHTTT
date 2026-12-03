import { useEffect, useState } from 'react'
import { Building2, CalendarCheck, CheckCircle2, Copy, CreditCard, MessageSquareWarning, RefreshCw, Send } from 'lucide-react'
import { api } from '../api/client'
import { formatVND } from '../utils/format'

export default function CustomerPortalPage({ initialInvoice }: { initialInvoice?: string | null }) {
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
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const loadCustomers = async () => {
    setLoading(true)
    try {
      const res = await api.portalCustomers()
      setCustomers(res.customers || [])
      if (initialInvoice) {
        const invData = await api.portalInvoice(initialInvoice)
        setPortalData(invData)
        setSelectedCustomer(invData.customer)
        setActiveInv(initialInvoice)
      } else if (res.customers?.length) {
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
    } catch (e: any) {
      setNotice({ type: 'err', text: e.message })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadCustomers()
  }, [initialInvoice])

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
      const res = await api.portalRespond({
        invoice_name: activeInv,
        action,
        promise_date: action === 'promise' ? promiseDate : undefined,
        transfer_ref: action === 'claim_payment' ? transferRef : undefined,
        transfer_amount: action === 'claim_payment' && transferAmount ? Number(transferAmount) : undefined,
        note,
      })
      setNotice({ type: 'ok', text: res.message })
      setNote('')
      if (selectedCustomer) {
        setPortalData(await api.portalCustomer(selectedCustomer))
      }
    } catch (err: any) {
      setNotice({ type: 'err', text: err.message })
    } finally {
      setSubmitting(false)
    }
  }

  const copyText = (txt: string) => {
    navigator.clipboard?.writeText(txt)
    setNotice({ type: 'ok', text: `Đã sao chép: ${txt}` })
  }

  const activeInvoiceObj = portalData?.invoices?.find((i: any) => i.name === activeInv) || null

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gradient-to-r from-slate-900 to-indigo-900 p-6 text-white shadow-sm">
        <div>
          <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold tracking-wide text-sky-200">
            CỔNG TỰ PHỤC VỤ KHÁCH HÀNG · CUSTOMER PORTAL
          </span>
          <h1 className="mt-2 text-2xl font-bold">Tra cứu Công nợ & Phản hồi Thanh toán Trực tuyến</h1>
          <p className="mt-1 text-sm text-slate-300">
            Khép kín vòng lặp 2 chiều (Slide 8 & 11): Khách hàng nhận email → Mở Portal → Hẹn ngày trả / Báo đã chuyển khoản / Gửi khiếu nại → Đồng bộ tức thì vào ERPNext & kích hoạt Guardrail AI
          </p>
        </div>
        <div className="min-w-[260px]">
          <label className="mb-1 block text-xs font-semibold text-sky-200">Đóng vai Khách hàng (Demo Switcher)</label>
          <select
            value={selectedCustomer}
            onChange={(e) => handleSelectCustomer(e.target.value)}
            className="w-full rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm font-semibold text-white backdrop-blur"
          >
            {customers.map((c) => (
              <option key={c.customer} value={c.customer} className="text-slate-900">
                {c.customer} ({c.open_invoices} HĐ mở)
              </option>
            ))}
          </select>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
            notice.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Đóng
          </button>
        </div>
      )}

      {loading && !portalData ? (
        <div className="flex items-center justify-center py-20 text-slate-500">
          <RefreshCw className="mr-2 h-5 w-5 animate-spin" /> Đang tải cổng thông tin khách hàng từ ERPNext...
        </div>
      ) : (
        portalData && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Customer Summary + Invoices */}
            <div className="space-y-4 lg:col-span-7">
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">Tổng dư nợ hiện tại</div>
                  <div className="mt-1 text-lg font-bold text-slate-900">{formatVND(portalData.summary.total_outstanding)}</div>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-4">
                  <div className="text-xs text-rose-700">Nợ quá hạn cần xử lý</div>
                  <div className="mt-1 text-lg font-bold text-rose-700">{formatVND(portalData.summary.overdue_outstanding)}</div>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
                  <div className="text-xs text-emerald-700">Đã thanh toán</div>
                  <div className="mt-1 text-lg font-bold text-emerald-700">{formatVND(portalData.summary.paid_total)}</div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                  <div className="flex items-center gap-2 font-bold text-slate-900">
                    <Building2 className="h-4 w-4 text-indigo-600" /> Hóa đơn của {portalData.customer}
                  </div>
                  <span className="text-xs text-slate-500">{portalData.email}</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {portalData.invoices.map((inv: any) => {
                    const isSel = activeInv === inv.name
                    const isPaid = inv.outstanding_amount <= 0
                    return (
                      <div
                        key={inv.name}
                        onClick={() => {
                          setActiveInv(inv.name)
                          setTransferAmount(String(inv.outstanding_amount))
                        }}
                        className={`cursor-pointer p-4 transition ${
                          isSel ? 'bg-indigo-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-bold text-indigo-700">{inv.name}</span>
                              {isPaid ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3" /> Đã thanh toán
                                </span>
                              ) : inv.overdue_days > 0 ? (
                                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                                  Quá hạn {inv.overdue_days} ngày
                                </span>
                              ) : (
                                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                                  Trong hạn
                                </span>
                              )}
                              {inv.follow_up?.status && !isPaid && (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                                  Hồ sơ: {inv.follow_up.status}
                                </span>
                              )}
                            </div>
                            <div className="mt-1 text-xs text-slate-500">
                              Ngày xuất: {inv.posting_date} · Hạn thanh toán: <strong>{inv.due_date}</strong>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-base font-bold text-slate-900">{formatVND(inv.outstanding_amount)}</div>
                            {inv.paid_amount > 0 && !isPaid && (
                              <div className="text-xs text-emerald-700">Đã trả: {formatVND(inv.paid_amount)}</div>
                            )}
                          </div>
                        </div>

                        {inv.payment_schedule?.length > 1 && (
                          <div className="mt-2 rounded bg-slate-100 px-2.5 py-1.5 text-[11px] text-slate-600">
                            Kỳ thanh toán:{' '}
                            {inv.payment_schedule.map((ps: any, idx: number) => (
                              <span key={idx} className="mr-3">
                                • {ps.description || `Kỳ ${idx + 1}`}: {formatVND(ps.payment_amount)} ({ps.due_date})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            {/* Right: Bank Transfer Card + Self-Service Response Form */}
            <div className="space-y-4 lg:col-span-5">
              {/* Bank Transfer Info */}
              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-5">
                <h3 className="text-sm font-bold text-sky-950">Thông tin Chuyển khoản Thanh toán (VND)</h3>
                <div className="mt-3 space-y-2 text-xs text-slate-700">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Ngân hàng:</span>
                    <strong className="text-right">{portalData.bank_info.bank_name}</strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Số tài khoản:</span>
                    <button
                      type="button"
                      onClick={() => copyText(portalData.bank_info.account_no)}
                      className="inline-flex items-center gap-1 font-mono text-sm font-bold text-sky-800 hover:underline"
                    >
                      {portalData.bank_info.account_no} <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Chủ tài khoản:</span>
                    <strong>{portalData.bank_info.account_holder}</strong>
                  </div>
                  {activeInvoiceObj && (
                    <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 border border-sky-200">
                      <span className="text-slate-500">Nội dung CK:</span>
                      <button
                        type="button"
                        onClick={() => copyText(activeInvoiceObj.transfer_memo)}
                        className="inline-flex items-center gap-1 font-mono text-xs font-bold text-indigo-700 hover:underline"
                      >
                        {activeInvoiceObj.transfer_memo} <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Response Form */}
              <form onSubmit={handleSubmitResponse} className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
                <h3 className="text-base font-bold text-slate-900">
                  Gửi Phản hồi cho Hóa đơn {activeInv || '(Chọn hóa đơn)'}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Phản hồi sẽ cập nhật trực tiếp lên ERPNext <code>Debt Follow Up</code> và tự động kích hoạt Guardrail tạm dừng nhắc nợ.
                </p>

                <div className="mt-4 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setAction('claim_payment')}
                    className={`rounded-lg border p-2.5 text-center text-xs font-semibold ${
                      action === 'claim_payment'
                        ? 'border-purple-400 bg-purple-50 text-purple-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    <CreditCard className="mx-auto mb-1 h-4 w-4" /> Báo đã CK
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction('promise')}
                    className={`rounded-lg border p-2.5 text-center text-xs font-semibold ${
                      action === 'promise'
                        ? 'border-sky-400 bg-sky-50 text-sky-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    <CalendarCheck className="mx-auto mb-1 h-4 w-4" /> Hẹn ngày trả
                  </button>
                  <button
                    type="button"
                    onClick={() => setAction('dispute')}
                    className={`rounded-lg border p-2.5 text-center text-xs font-semibold ${
                      action === 'dispute'
                        ? 'border-amber-400 bg-amber-50 text-amber-800'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    <MessageSquareWarning className="mx-auto mb-1 h-4 w-4" /> Tranh chấp
                  </button>
                </div>

                <div className="mt-4 space-y-3">
                  {action === 'claim_payment' && (
                    <>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Mã giao dịch ngân hàng (UNC / FT)</label>
                        <input
                          type="text"
                          value={transferRef}
                          onChange={(e) => setTransferRef(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          required
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-slate-600">Số tiền đã chuyển (VND)</label>
                        <input
                          type="number"
                          value={transferAmount}
                          onChange={(e) => setTransferAmount(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          required
                        />
                      </div>
                    </>
                  )}

                  {action === 'promise' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">Ngày cam kết thanh toán (Promise-to-Pay)</label>
                      <input
                        type="date"
                        value={promiseDate}
                        onChange={(e) => setPromiseDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        required
                      />
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-600">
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
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !activeInv || (activeInvoiceObj && activeInvoiceObj.outstanding_amount <= 0)}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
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
