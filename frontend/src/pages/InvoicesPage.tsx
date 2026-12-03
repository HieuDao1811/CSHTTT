import { useEffect, useState } from 'react'
import { CreditCard, ExternalLink, Plus, RefreshCw } from 'lucide-react'
import { api } from '../api/client'
import type { PurchaseInvoice, SalesInvoice } from '../types'
import { formatVND } from '../utils/format'

export default function InvoicesPage() {
  const [subTab, setSubTab] = useState<'ar' | 'ap'>('ar')
  const [sales, setSales] = useState<SalesInvoice[]>([])
  const [purchases, setPurchases] = useState<PurchaseInvoice[]>([])
  const [master, setMaster] = useState<any>({ customers: [], items: [], projects: [] })
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)

  // New invoice form
  const [customer, setCustomer] = useState('')
  const [itemCode, setItemCode] = useState('CLOUD-LIC')
  const [rate, setRate] = useState('50000000')
  const [dueDays, setDueDays] = useState('15')
  const [project, setProject] = useState('')
  const [installment, setInstallment] = useState(false)

  // Quick payment state
  const [payTarget, setPayTarget] = useState<{ doctype: string; name: string; max: number } | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payRef, setPayRef] = useState('VCB-MANUAL-01')

  const load = async () => {
    setLoading(true)
    try {
      const [s, p, m] = await Promise.all([
        api.getSalesInvoices(),
        api.getPurchaseInvoices(),
        api.getMasterData(),
      ])
      setSales(s.invoices)
      setPurchases(p.invoices)
      setMaster(m)
      if (!customer && m.customers?.length) setCustomer(m.customers[0].name)
    } catch (e: any) {
      setNotice(`Lỗi: ${e.message}`)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await api.createSalesInvoice({
        customer,
        item_code: itemCode,
        rate: Number(rate),
        due_days: Number(dueDays),
        project: project || null,
        installment_50_50: installment,
      })
      setNotice(`Đã phát hành & Submit hóa đơn ${res.name} trên ERPNext!`)
      setShowNew(false)
      load()
    } catch (err: any) {
      setNotice(`Lỗi tạo hóa đơn: ${err.message}`)
    }
  }

  const handleQuickPay = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!payTarget) return
    try {
      const res = await api.createPayment({
        invoice_doctype: payTarget.doctype,
        invoice_name: payTarget.name,
        amount: Number(payAmount),
        reference_no: payRef,
      })
      setNotice(
        `Đã tạo Payment Entry ${res.payment_entry} phân bổ ${formatVND(res.allocated_amount)} cho ${payTarget.name}. Dư nợ mới: ${formatVND(res.remaining_outstanding)}`
      )
      setPayTarget(null)
      load()
    } catch (err: any) {
      setNotice(`Lỗi ghi nhận thanh toán: ${err.message}`)
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hóa đơn & Quản lý Công nợ Phải thu / Phải trả (AR / AP)</h1>
          <p className="text-sm text-slate-500">
            Cấu hình Sales Invoice (kèm Payment Schedule theo kỳ), Purchase Invoice và phân bổ Payment Entry trực tiếp trên ERPNext
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowNew(!showNew)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" /> Phát hành Hóa đơn AR
          </button>
          <button
            onClick={load}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-xs font-semibold underline">
            Đóng
          </button>
        </div>
      )}

      {showNew && (
        <form onSubmit={handleCreateInvoice} className="rounded-xl border border-indigo-200 bg-white p-5 shadow-sm">
          <h3 className="mb-3 font-semibold text-slate-900">Phát hành Sales Invoice mới trên ERPNext</h3>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Khách hàng</label>
              <select
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {master.customers?.map((c: any) => (
                  <option key={c.name} value={c.name}>
                    {c.customer_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Dịch vụ / Sản phẩm</label>
              <select
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                {master.items?.map((it: any) => (
                  <option key={it.name} value={it.name}>
                    {it.name} - {it.item_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Giá trị (VND)</label>
              <input
                type="number"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Số ngày đến hạn (nhập âm để test quá hạn)</label>
              <input
                type="number"
                value={dueDays}
                onChange={(e) => setDueDays(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Dự án liên kết (tùy chọn)</label>
              <select
                value={project}
                onChange={(e) => setProject(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">-- Không chọn --</option>
                {master.projects?.map((p: any) => (
                  <option key={p.name} value={p.name}>
                    {p.project_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={installment}
                  onChange={(e) => setInstallment(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Chia 2 kỳ Payment Schedule (50/50)
              </label>
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" onClick={() => setShowNew(false)} className="rounded-lg border px-4 py-2 text-sm">
              Hủy
            </button>
            <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700">
              Submit lên ERPNext
            </button>
          </div>
        </form>
      )}

      {payTarget && (
        <form onSubmit={handleQuickPay} className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-5">
          <h3 className="font-semibold text-emerald-900">
            Tạo Payment Entry phân bổ cho {payTarget.name} ({payTarget.doctype})
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Số tiền thanh toán (tối đa {formatVND(payTarget.max)})</label>
              <input
                type="number"
                value={payAmount}
                max={payTarget.max}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Mã tham chiếu ngân hàng</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                required
              />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
                Xác nhận Payment Entry
              </button>
              <button type="button" onClick={() => setPayTarget(null)} className="rounded-lg border bg-white px-3 py-2 text-sm">
                Hủy
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Subtabs */}
      <div className="flex gap-2 border-b border-slate-200">
        <button
          onClick={() => setSubTab('ar')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${
            subTab === 'ar' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Khoản Phải Thu (Sales Invoice · {sales.length})
        </button>
        <button
          onClick={() => setSubTab('ap')}
          className={`border-b-2 px-4 py-2.5 text-sm font-semibold ${
            subTab === 'ap' ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Khoản Phải Trả (Purchase Invoice · {purchases.length})
        </button>
      </div>

      {subTab === 'ar' ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Hóa đơn</th>
                <th className="px-4 py-3">Khách hàng</th>
                <th className="px-4 py-3">Hạn thanh toán</th>
                <th className="px-4 py-3 text-right">Tổng tiền</th>
                <th className="px-4 py-3 text-right">Đã thu</th>
                <th className="px-4 py-3 text-right">Còn lại</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sales.map((inv) => (
                <tr key={inv.name} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <a
                      href={inv.erpnext_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-indigo-600 hover:underline"
                    >
                      {inv.name} <ExternalLink className="h-3 w-3" />
                    </a>
                    {inv.payment_schedule && inv.payment_schedule.length > 1 && (
                      <div className="mt-1 text-[11px] text-slate-500">
                        Payment Schedule: {inv.payment_schedule.length} kỳ
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">{inv.customer}</td>
                  <td className="px-4 py-3">
                    <div>{inv.due_date}</div>
                    {inv.overdue_days > 0 && (
                      <span className="text-xs font-semibold text-rose-600">Quá hạn {inv.overdue_days} ngày</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">{formatVND(inv.grand_total)}</td>
                  <td className="px-4 py-3 text-right text-emerald-700">{formatVND(inv.paid_amount)}</td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatVND(inv.outstanding_amount)}</td>
                  <td className="px-4 py-3">
                    {inv.outstanding_amount <= 0 ? (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">Đã thanh toán</span>
                    ) : inv.is_partial ? (
                      <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">Thu một phần</span>
                    ) : inv.overdue_days > 0 ? (
                      <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">Quá hạn</span>
                    ) : (
                      <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700">Trong hạn</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {inv.outstanding_amount > 0 && (
                      <button
                        onClick={() => {
                          setPayTarget({ doctype: 'Sales Invoice', name: inv.name, max: inv.outstanding_amount })
                          setPayAmount(String(inv.outstanding_amount))
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Thu tiền
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Chứng từ AP</th>
                <th className="px-4 py-3">Nhà cung cấp</th>
                <th className="px-4 py-3">Dự án</th>
                <th className="px-4 py-3">Hạn trả</th>
                <th className="px-4 py-3 text-right">Tổng tiền</th>
                <th className="px-4 py-3 text-right">Còn phải trả</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchases.map((inv) => (
                <tr key={inv.name} className="hover:bg-slate-50/70">
                  <td className="px-4 py-3">
                    <a
                      href={inv.erpnext_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-indigo-600 hover:underline"
                    >
                      {inv.name} <ExternalLink className="h-3 w-3" />
                    </a>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-900">{inv.supplier}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{inv.project || '-'}</td>
                  <td className="px-4 py-3">
                    <div>{inv.due_date}</div>
                    {inv.overdue_days > 0 && (
                      <span className="text-xs font-semibold text-rose-600">Quá hạn {inv.overdue_days} ngày</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">{formatVND(inv.grand_total)}</td>
                  <td className="px-4 py-3 text-right font-semibold text-slate-900">{formatVND(inv.outstanding_amount)}</td>
                  <td className="px-4 py-3 text-right">
                    {inv.outstanding_amount > 0 ? (
                      <button
                        onClick={() => {
                          setPayTarget({ doctype: 'Purchase Invoice', name: inv.name, max: inv.outstanding_amount })
                          setPayAmount(String(inv.outstanding_amount))
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Chi trả NCC
                      </button>
                    ) : (
                      <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">Đã chi trả</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
