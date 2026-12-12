import { useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FilePlus2,
  Plus,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react'
import { api, downloadAuthenticatedFile } from '../api/client'
import { NoticeBanner, PageHeader } from '../components/UiPrimitives'
import type { PurchaseInvoice, SalesInvoice } from '../types'
import { formatVND } from '../utils/format'
import { copyToClipboard } from '../utils/clipboard'

type NoticeState = { type: 'ok' | 'err' | 'info'; text: string } | null

export default function InvoicesPage() {
  const [subTab, setSubTab] = useState<'ar' | 'ap'>('ar')
  const [sales, setSales] = useState<SalesInvoice[]>([])
  const [purchases, setPurchases] = useState<PurchaseInvoice[]>([])
  const [master, setMaster] = useState<any>({ customers: [], suppliers: [], items: [], projects: [] })
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<NoticeState>(null)
  const [showNew, setShowNew] = useState(false)
  const [showNewAp, setShowNewAp] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'overdue' | 'partial' | 'paid'>('all')

  // New AR invoice form
  const [customer, setCustomer] = useState('')
  const [itemCode, setItemCode] = useState('CLOUD-LIC')
  const [rate, setRate] = useState('50000000')
  const [dueDays, setDueDays] = useState('15')
  const [project, setProject] = useState('')
  const [installment, setInstallment] = useState(false)

  // New AP invoice form
  const [supplier, setSupplier] = useState('')
  const [apItemCode, setApItemCode] = useState('INFRA-SRV')
  const [apRate, setApRate] = useState('25000000')
  const [apDueDays, setApDueDays] = useState('15')
  const [apProject, setApProject] = useState('')
  const [apRemarks, setApRemarks] = useState('')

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
      if (!supplier && m.suppliers?.length) setSupplier(m.suppliers[0].name)
    } catch (e: any) {
      setNotice({ type: 'err', text: `Lỗi tải danh sách hóa đơn: ${e.message}` })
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
      setNotice({ type: 'ok', text: `Đã phát hành & Submit hóa đơn ${res.name} trên ERPNext!` })
      setShowNew(false)
      load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi tạo hóa đơn: ${err.message}` })
    }
  }

  const handleCreatePurchaseInvoice = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const res = await api.createPurchaseInvoice({
        supplier,
        item_code: apItemCode,
        rate: Number(apRate),
        due_days: Number(apDueDays),
        project: apProject || null,
        remarks: apRemarks.trim(),
      })
      setNotice({ type: 'ok', text: `Đã tạo & Submit Hóa đơn mua hàng (AP) ${res.name} trên ERPNext!` })
      setShowNewAp(false)
      setApRemarks('')
      setSubTab('ap')
      load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi tạo hóa đơn mua hàng AP: ${err.message}` })
    }
  }

  const handleDownloadPdf = async (invoiceName: string) => {
    setNotice(null)
    try {
      await downloadAuthenticatedFile(`/api/invoices/sales/${encodeURIComponent(invoiceName)}/pdf`, `${invoiceName}.pdf`)
    } catch (err: any) {
      setNotice({ type: 'err', text: `Không xuất được PDF ${invoiceName} từ ERPNext: ${err.message}` })
    }
  }

  const buildPortalUrl = (inv: SalesInvoice) => {
    const tok = inv.portal_token ? `&token=${encodeURIComponent(inv.portal_token)}` : ''
    return `${window.location.origin}/?portal=${encodeURIComponent(inv.name)}${tok}`
  }

  const handleCopyPortalLink = async (inv: SalesInvoice) => {
    const url = buildPortalUrl(inv)
    const ok = await copyToClipboard(url)
    setNotice({
      type: ok ? 'ok' : 'info',
      text: ok
        ? `Đã sao chép Magic Link Cổng Khách hàng (HMAC) cho ${inv.name}: ${url}`
        : `Trình duyệt chặn tự động copy — bạn hãy sao chép thủ công link này: ${url}`,
    })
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
      setNotice({
        type: 'ok',
        text: `Đã tạo Payment Entry ${res.payment_entry} phân bổ ${formatVND(res.allocated_amount)} cho ${payTarget.name}. Dư nợ mới: ${formatVND(res.remaining_outstanding)}`,
      })
      setPayTarget(null)
      load()
    } catch (err: any) {
      setNotice({ type: 'err', text: `Lỗi ghi nhận thanh toán: ${err.message}` })
    }
  }

  const filteredSales = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return sales.filter((inv) => {
      const matchText = !q || inv.name.toLowerCase().includes(q) || inv.customer.toLowerCase().includes(q)
      if (!matchText) return false
      if (statusFilter === 'paid') return inv.outstanding_amount <= 0
      if (statusFilter === 'partial') return inv.outstanding_amount > 0 && inv.is_partial
      if (statusFilter === 'overdue') return inv.outstanding_amount > 0 && inv.overdue_days > 0
      return true
    })
  }, [sales, searchQuery, statusFilter])

  const filteredPurchases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return purchases.filter((inv) => {
      const matchText =
        !q ||
        inv.name.toLowerCase().includes(q) ||
        inv.supplier.toLowerCase().includes(q) ||
        (inv.project || '').toLowerCase().includes(q)
      if (!matchText) return false
      if (statusFilter === 'paid') return inv.outstanding_amount <= 0
      if (statusFilter === 'overdue') return inv.outstanding_amount > 0 && inv.overdue_days > 0
      return true
    })
  }, [purchases, searchQuery, statusFilter])

  const arStats = useMemo(() => {
    const totalOutstanding = sales.reduce((acc, i) => acc + (i.outstanding_amount || 0), 0)
    const overdueCount = sales.filter((i) => i.outstanding_amount > 0 && i.overdue_days > 0).length
    const apOutstanding = purchases.reduce((acc, i) => acc + (i.outstanding_amount || 0), 0)
    return { totalOutstanding, overdueCount, apOutstanding }
  }, [sales, purchases])

  return (
    <div className="space-y-5">
      <PageHeader
        title="Hóa đơn & Quản lý Công nợ Phải thu / Phải trả (AR / AP)"
        subtitle="Quản lý Sales Invoice (kèm Payment Schedule theo kỳ), Purchase Invoice và phân bổ Payment Entry trực tiếp trên ERPNext"
        badge="AR / AP"
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setShowNew(!showNew)
                setShowNewAp(false)
              }}
              className="btn-primary text-xs"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Phát hành Hóa đơn AR
            </button>
            <button
              type="button"
              onClick={() => {
                setShowNewAp(!showNewAp)
                setShowNew(false)
              }}
              className="btn-secondary text-xs"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Tạo Hóa đơn mua AP
            </button>
            <button type="button" onClick={load} className="btn-secondary" aria-label="Làm mới danh sách hóa đơn">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            </button>
          </>
        }
      />

      {/* Compact Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="surface-card flex items-center justify-between px-5 py-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Tổng phải thu mở (AR)</div>
            <div className="tabular-nums-strict mt-1 text-xl font-extrabold text-slate-900">
              {formatVND(arStats.totalOutstanding)}
            </div>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>
        <div className="surface-card flex items-center justify-between px-5 py-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Hóa đơn AR quá hạn</div>
            <div className="tabular-nums-strict mt-1 text-xl font-extrabold text-rose-700">
              {arStats.overdueCount} <span className="text-sm font-semibold text-slate-500">chứng từ</span>
            </div>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
            <Clock className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>
        <div className="surface-card flex items-center justify-between px-5 py-4">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-amber-700">Tổng phải trả NCC (AP)</div>
            <div className="tabular-nums-strict mt-1 text-xl font-extrabold text-slate-900">
              {formatVND(arStats.apOutstanding)}
            </div>
          </div>
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <CreditCard className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>
      </div>

      {notice && <NoticeBanner type={notice.type} text={notice.text} onClose={() => setNotice(null)} />}

      {/* New Invoice Drawer */}
      {showNew && (
        <form onSubmit={handleCreateInvoice} className="surface-card border-blue-200 p-6">
          <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
            <FilePlus2 className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <h3 className="font-bold text-slate-900">Phát hành Sales Invoice mới trên ERPNext</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Khách hàng</label>
              <select value={customer} onChange={(e) => setCustomer(e.target.value)} className="input-base">
                {master.customers?.map((c: any) => (
                  <option key={c.name} value={c.name}>
                    {c.customer_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Dịch vụ / Sản phẩm</label>
              <select value={itemCode} onChange={(e) => setItemCode(e.target.value)} className="input-base">
                {master.items?.map((it: any) => (
                  <option key={it.name} value={it.name}>
                    {it.name} - {it.item_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Giá trị (VND)</label>
              <input
                type="number"
                value={rate}
                onChange={(e) => setRate(e.target.value)}
                className="input-base font-mono"
                required
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Số ngày đến hạn (nhập âm để test quá hạn)
              </label>
              <input
                type="number"
                value={dueDays}
                onChange={(e) => setDueDays(e.target.value)}
                className="input-base font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Dự án liên kết (tùy chọn)</label>
              <select value={project} onChange={(e) => setProject(e.target.value)} className="input-base">
                <option value="">-- Không chọn --</option>
                {master.projects?.map((p: any) => (
                  <option key={p.name} value={p.name}>
                    {p.project_name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <label className="flex w-full cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={installment}
                  onChange={(e) => setInstallment(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                Chia 2 kỳ Payment Schedule (50/50)
              </label>
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setShowNew(false)} className="btn-secondary">
              Hủy
            </button>
            <button type="submit" className="btn-primary">
              Submit lên ERPNext
            </button>
          </div>
        </form>
      )}

      {/* New AP Purchase Invoice Drawer */}
      {showNewAp && (
        <form onSubmit={handleCreatePurchaseInvoice} className="surface-card border-amber-200 bg-amber-50/20 p-6">
          <div className="mb-4 flex items-center gap-2 border-b border-slate-100 pb-3">
            <FilePlus2 className="h-5 w-5 text-amber-600" aria-hidden="true" />
            <h3 className="font-bold text-slate-900">Tạo Purchase Invoice (Phải trả NCC · AP) trên ERPNext</h3>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Nhà cung cấp (Supplier)</label>
              <select value={supplier} onChange={(e) => setSupplier(e.target.value)} className="input-base" required>
                {master.suppliers?.map((s: any) => (
                  <option key={s.name} value={s.name}>
                    {s.supplier_name || s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Hạng mục mua hàng</label>
              <select value={apItemCode} onChange={(e) => setApItemCode(e.target.value)} className="input-base">
                {master.items?.map((it: any) => (
                  <option key={it.name} value={it.name}>
                    {it.name} - {it.item_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Giá trị (VND)</label>
              <input
                type="number"
                value={apRate}
                onChange={(e) => setApRate(e.target.value)}
                className="input-base font-mono"
                required
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Số ngày đến hạn trả</label>
              <input
                type="number"
                value={apDueDays}
                onChange={(e) => setApDueDays(e.target.value)}
                className="input-base font-mono"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Dự án liên kết (tùy chọn)</label>
              <select value={apProject} onChange={(e) => setApProject(e.target.value)} className="input-base">
                <option value="">-- Không chọn --</option>
                {master.projects?.map((p: any) => (
                  <option key={p.name} value={p.name}>
                    {p.project_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Ghi chú chứng từ</label>
              <input
                type="text"
                value={apRemarks}
                onChange={(e) => setApRemarks(e.target.value)}
                placeholder="VD: Hóa đơn dịch vụ máy chủ tháng 12"
                className="input-base"
              />
            </div>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewAp(false)} className="btn-secondary">
              Hủy
            </button>
            <button type="submit" className="btn-primary">
              Submit Purchase Invoice lên ERPNext
            </button>
          </div>
        </form>
      )}

      {/* Quick Payment Drawer */}
      {payTarget && (
        <form onSubmit={handleQuickPay} className="surface-card border-emerald-200 bg-emerald-50/40 p-5">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-emerald-700" aria-hidden="true" />
            <h3 className="font-bold text-emerald-950">
              Tạo Payment Entry phân bổ cho <span className="font-mono">{payTarget.name}</span> ({payTarget.doctype})
            </h3>
          </div>
          <div className="mt-3.5 grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                Số tiền thanh toán (tối đa {formatVND(payTarget.max)})
              </label>
              <input
                type="number"
                value={payAmount}
                max={payTarget.max}
                onChange={(e) => setPayAmount(e.target.value)}
                className="input-base font-mono"
                required
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">Mã tham chiếu ngân hàng</label>
              <input
                type="text"
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                className="input-base font-mono"
                required
              />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" className="btn-emerald flex-1">
                Xác nhận Payment Entry
              </button>
              <button type="button" onClick={() => setPayTarget(null)} className="btn-secondary">
                Hủy
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Segmented Subtabs + Search & Filter Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex rounded-xl border border-slate-200/90 bg-slate-100/80 p-1">
          <button
            type="button"
            onClick={() => setSubTab('ar')}
            className={`cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'ar'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Phải Thu · Sales Invoice ({sales.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('ap')}
            className={`cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              subTab === 'ap'
                ? 'bg-white text-blue-700 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Phải Trả · Purchase Invoice ({purchases.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:flex-initial">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mã HĐ, khách hàng..."
              className="input-base py-1.5 pl-9 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['all', 'Tất cả'],
                ['overdue', 'Quá hạn'],
                ...(subTab === 'ar' ? [['partial', 'Thu 1 phần']] : []),
                ['paid', 'Đã thanh toán'],
              ] as [typeof statusFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                  statusFilter === key
                    ? 'bg-slate-900 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Tables */}
      {subTab === 'ar' ? (
        <div className="surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/80">
                <tr>
                  <th className="table-header-cell pl-5">Hóa đơn</th>
                  <th className="table-header-cell">Khách hàng</th>
                  <th className="table-header-cell">Hạn thanh toán</th>
                  <th className="table-header-cell text-right">Tổng tiền</th>
                  <th className="table-header-cell text-right">Đã thu</th>
                  <th className="table-header-cell text-right">Còn lại</th>
                  <th className="table-header-cell">Trạng thái</th>
                  <th className="table-header-cell pr-5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSales.map((inv) => {
                  const paidPct = inv.grand_total > 0 ? Math.round((inv.paid_amount / inv.grand_total) * 100) : 0
                  return (
                    <tr key={inv.name} className="transition-colors hover:bg-blue-50/30">
                      <td className="py-3.5 pl-5 pr-4">
                        <a
                          href={inv.erpnext_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-blue-700 hover:underline"
                        >
                          {inv.name} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                        {inv.payment_schedule && inv.payment_schedule.length > 1 && (
                          <div className="mt-1 inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                            Payment Schedule · {inv.payment_schedule.length} kỳ
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-semibold text-slate-900">{inv.customer}</td>
                      <td className="px-4 py-3.5">
                        <div className="tabular-nums-strict font-mono text-xs text-slate-700">{inv.due_date}</div>
                        {inv.overdue_days > 0 && inv.outstanding_amount > 0 && (
                          <span className="mt-0.5 inline-block text-xs font-semibold text-rose-600">
                            Quá hạn {inv.overdue_days} ngày
                          </span>
                        )}
                      </td>
                      <td className="tabular-nums-strict px-4 py-3.5 text-right font-mono text-xs text-slate-700">
                        {formatVND(inv.grand_total)}
                      </td>
                      <td className="tabular-nums-strict px-4 py-3.5 text-right font-mono text-xs font-medium text-emerald-700">
                        <div>{formatVND(inv.paid_amount)}</div>
                        {inv.is_partial && (
                          <div className="ml-auto mt-1 h-1 w-16 overflow-hidden rounded-full bg-slate-100">
                            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${paidPct}%` }} />
                          </div>
                        )}
                      </td>
                      <td className="tabular-nums-strict px-4 py-3.5 text-right font-mono text-sm font-bold text-slate-900">
                        {formatVND(inv.outstanding_amount)}
                      </td>
                      <td className="px-4 py-3.5">
                        {inv.outstanding_amount <= 0 ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Đã thanh toán
                          </span>
                        ) : inv.is_partial ? (
                          <span className="inline-flex whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
                            Thu một phần ({paidPct}%)
                          </span>
                        ) : inv.overdue_days > 0 ? (
                          <span className="inline-flex whitespace-nowrap rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-800">
                            Quá hạn
                          </span>
                        ) : (
                          <span className="inline-flex whitespace-nowrap rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">
                            Trong hạn
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 pl-4 pr-5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyPortalLink(inv)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
                            title="Sao chép Magic Link (HMAC) gửi cho khách hàng tra cứu hóa đơn này"
                          >
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Link KH
                          </button>
                          <a
                            href={buildPortalUrl(inv)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            title="Mở xem trước trang Cổng Khách hàng độc lập ở tab mới"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(inv.name)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                            title="Tải file PDF hóa đơn chính thức từ Frappe Print Format"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" /> PDF
                          </button>
                          {inv.outstanding_amount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayTarget({ doctype: 'Sales Invoice', name: inv.name, max: inv.outstanding_amount })
                                setPayAmount(String(inv.outstanding_amount))
                              }}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
                            >
                              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" /> Thu tiền
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {filteredSales.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-500">
                      Không có hóa đơn AR nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/80">
                <tr>
                  <th className="table-header-cell pl-5">Chứng từ AP</th>
                  <th className="table-header-cell">Nhà cung cấp</th>
                  <th className="table-header-cell">Dự án</th>
                  <th className="table-header-cell">Hạn trả</th>
                  <th className="table-header-cell text-right">Tổng tiền</th>
                  <th className="table-header-cell text-right">Còn phải trả</th>
                  <th className="table-header-cell pr-5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPurchases.map((inv) => (
                  <tr key={inv.name} className="transition-colors hover:bg-blue-50/30">
                    <td className="py-3.5 pl-5 pr-4">
                      <a
                        href={inv.erpnext_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-blue-700 hover:underline"
                      >
                        {inv.name} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </td>
                    <td className="px-4 py-3.5 font-semibold text-slate-900">{inv.supplier}</td>
                    <td className="px-4 py-3.5">
                      {inv.project ? (
                        <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                          {inv.project}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="tabular-nums-strict font-mono text-xs text-slate-700">{inv.due_date}</div>
                      {inv.overdue_days > 0 && inv.outstanding_amount > 0 && (
                        <span className="mt-0.5 inline-block text-xs font-semibold text-rose-600">
                          Quá hạn {inv.overdue_days} ngày
                        </span>
                      )}
                    </td>
                    <td className="tabular-nums-strict px-4 py-3.5 text-right font-mono text-xs text-slate-700">
                      {formatVND(inv.grand_total)}
                    </td>
                    <td className="tabular-nums-strict px-4 py-3.5 text-right font-mono text-sm font-bold text-slate-900">
                      {formatVND(inv.outstanding_amount)}
                    </td>
                    <td className="py-3.5 pl-4 pr-5 text-right">
                      {inv.outstanding_amount > 0 ? (
                        <button
                          type="button"
                          onClick={() => {
                            setPayTarget({ doctype: 'Purchase Invoice', name: inv.name, max: inv.outstanding_amount })
                            setPayAmount(String(inv.outstanding_amount))
                          }}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 transition hover:bg-amber-100"
                        >
                          <CreditCard className="h-3.5 w-3.5" aria-hidden="true" /> Chi trả NCC
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Đã chi trả
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredPurchases.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-500">
                      Không có chứng từ AP nào khớp bộ lọc hiện tại.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
