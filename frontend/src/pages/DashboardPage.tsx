import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Download,
  FolderKanban,
  Landmark,
  MailCheck,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api, downloadAuthenticatedFile } from '../api/client'
import { LoadingState, NoticeBanner, PageHeader } from '../components/UiPrimitives'
import type { DashboardData } from '../types'
import { formatShortVND, formatVND, tierBadge, toneStyle } from '../utils/format'

const AGING_COLORS = ['#059669', '#0284c7', '#2563eb', '#d97706', '#dc2626']

export default function DashboardPage({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [exportErr, setExportErr] = useState<string | null>(null)

  const handleDownloadCsv = async (path: string, filename: string) => {
    setExportErr(null)
    try {
      await downloadAuthenticatedFile(path, filename)
    } catch (e: any) {
      setExportErr(`Không thể tải báo cáo ${filename}: ${e.message}`)
    }
  }

  const load = async () => {
    setLoading(true)
    setError(null)
    try {
      setData(await api.getDashboard())
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  if (loading && !data) {
    return <LoadingState label="Đang tải dữ liệu tài chính thời gian thực từ ERPNext..." />
  }

  if (error) {
    return (
      <div className="space-y-4">
        <NoticeBanner type="err" text={`Không thể tải dữ liệu từ ERPNext: ${error}`} />
        <button type="button" onClick={load} className="btn-primary">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Thử kết nối lại
        </button>
      </div>
    )
  }

  if (!data) return null
  const { kpis } = data

  const budgetChartData = data.projects.map((p) => ({
    name: p.project_name.length > 20 ? p.project_name.slice(0, 20) + '…' : p.project_name,
    'Ngân sách': Math.round(p.total_budget / 1_000_000),
    'Thực chi': Math.round(p.total_actual / 1_000_000),
  }))

  const agingChartData = data.ar_aging.map((a) => ({
    ...a,
    million: Math.round(a.amount / 1_000_000),
  }))

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tổng quan Tài chính & Công nợ Doanh nghiệp"
        subtitle="Dữ liệu kế toán thời gian thực từ Frappe/ERPNext (Single Source of Truth) kết hợp phân tích rủi ro AI"
        actions={
          <>
            <button
              type="button"
              onClick={() => handleDownloadCsv('/api/reports/ar-aging.csv', 'ar_aging_report.csv')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-200/90 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-100"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> AR Aging
            </button>
            <button
              type="button"
              onClick={() => handleDownloadCsv('/api/reports/debt-collection.csv', 'debt_collection_report.csv')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-blue-200/90 bg-blue-50/80 px-3 py-2 text-xs font-semibold text-blue-800 transition hover:bg-blue-100"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Công nợ AI
            </button>
            <button
              type="button"
              onClick={() => handleDownloadCsv('/api/reports/project-budgets.csv', 'project_budgets_report.csv')}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-sky-200/90 bg-sky-50/80 px-3 py-2 text-xs font-semibold text-sky-800 transition hover:bg-sky-100"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Ngân sách
            </button>
            <button type="button" onClick={load} disabled={loading} className="btn-secondary text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" /> Làm mới
            </button>
          </>
        }
      />

      {exportErr && <NoticeBanner type="err" text={exportErr} onClose={() => setExportErr(null)} />}

      {/* Executive KPI Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('invoices')}
          className="surface-card-interactive group relative overflow-hidden p-5 text-left"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-blue-600 to-blue-400" aria-hidden="true" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Phải thu (AR) & Quá hạn</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600 transition group-hover:bg-blue-600 group-hover:text-white">
              <TrendingUp className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="tabular-nums-strict mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
            {formatVND(kpis.total_ar_outstanding)}
          </div>
          <div className="mt-2.5 flex items-center gap-1.5 text-xs font-semibold text-rose-700">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="tabular-nums-strict">
              Quá hạn: {formatVND(kpis.overdue_ar_outstanding)} ({kpis.overdue_invoices_count} HĐ)
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('bank')}
          className="surface-card-interactive group relative overflow-hidden p-5 text-left"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-sky-500 to-cyan-400" aria-hidden="true" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Chờ Đối soát Ngân hàng</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600 transition group-hover:bg-sky-600 group-hover:text-white">
              <Landmark className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="tabular-nums-strict mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
            {kpis.unreconciled_bank_count} <span className="text-base font-semibold text-slate-500">giao dịch</span>
          </div>
          <div className="mt-2.5 text-xs text-slate-600">
            Chưa phân bổ:{' '}
            <span className="tabular-nums-strict font-bold text-sky-700">{formatVND(kpis.unreconciled_bank_amount)}</span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('budgets')}
          className="surface-card-interactive group relative overflow-hidden p-5 text-left"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-emerald-600 to-teal-400" aria-hidden="true" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Ngân sách Dự án</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 transition group-hover:bg-emerald-600 group-hover:text-white">
              <FolderKanban className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="tabular-nums-strict mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
            {kpis.project_budget_utilization_pct}%{' '}
            <span className="text-base font-semibold text-slate-500">đã giải ngân</span>
          </div>
          <div className="mt-2.5 text-xs text-slate-600">
            <span className="tabular-nums-strict">
              Thực chi <strong className="text-slate-800">{formatShortVND(kpis.total_project_actual)}</strong> /{' '}
              {formatShortVND(kpis.total_project_budget)}
            </span>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('invoices')}
          className="surface-card-interactive group relative overflow-hidden p-5 text-left"
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-500 to-orange-400" aria-hidden="true" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Phải trả NCC (AP)</span>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 transition group-hover:bg-amber-600 group-hover:text-white">
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="tabular-nums-strict mt-3 text-2xl font-extrabold tracking-tight text-slate-900">
            {formatVND(kpis.total_ap_outstanding)}
          </div>
          <div className="mt-2.5 text-xs text-slate-600">
            Quá hạn AP:{' '}
            <span className="tabular-nums-strict font-bold text-amber-700">{formatVND(kpis.overdue_ap_outstanding)}</span>
          </div>
        </button>
      </div>

      {/* Management Reports Strip (Cashflow, Collection Tracking, Credit Distribution) */}
      {data.management_reports && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="surface-card relative overflow-hidden p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-800">
                <Wallet className="h-4 w-4 text-emerald-600" aria-hidden="true" />
                Dòng tiền & Tỷ lệ Thu hồi AR
              </div>
              <span className="tabular-nums-strict rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                {data.management_reports.collection_rate_pct}%
              </span>
            </div>
            <div className="tabular-nums-strict mt-2.5 text-2xl font-extrabold text-slate-900">
              {formatVND(data.management_reports.cashflow_in)}
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${Math.min(100, data.management_reports.collection_rate_pct)}%` }}
              />
            </div>
            <div className="tabular-nums-strict mt-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>Chi NCC: {formatShortVND(data.management_reports.cashflow_out)}</span>
              <span>
                Ròng: <strong className="text-slate-900">{formatVND(data.management_reports.net_cashflow)}</strong>
              </span>
            </div>
          </div>

          <div className="surface-card p-5">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-blue-800">
              <MailCheck className="h-4 w-4 text-blue-600" aria-hidden="true" />
              Nhật ký Nhắc nợ & Cam kết
            </div>
            <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-2">
              <span className="tabular-nums-strict text-2xl font-extrabold text-slate-900">
                {data.management_reports.reminders_sent_count}{' '}
                <span className="text-sm font-semibold text-slate-500">thư đã gửi</span>
              </span>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-800">
                  {data.management_reports.promises_count} cam kết
                </span>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-900">
                  {data.management_reports.disputes_count} tạm dừng
                </span>
              </div>
            </div>
            <p className="mt-3 text-xs text-slate-500">
              Phê duyệt 2 cấp thật (<strong className="text-slate-700">Accounts User → Accounts Manager</strong>) · Lưu vết Child Table{' '}
              <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">Reminder Event</code>
            </p>
          </div>

          <div className="surface-card p-5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Phân bổ Hạng Tín nhiệm Khách hàng
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
              {data.risk_distribution.map((r) => (
                <div
                  key={r.key}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs font-semibold ${tierBadge(r.key)}`}
                >
                  <span>Hạng {r.key}</span>
                  <span className="tabular-nums-strict font-mono text-sm font-bold">{r.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="surface-card p-6" aria-label="Biểu đồ Phân tích Tuổi nợ Phải thu">
          <div className="mb-5 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">Phân tích Tuổi nợ Phải thu (AR Aging)</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Đơn vị: Triệu VND · Tổng hợp trực tiếp từ ERPNext Sales Invoice
              </p>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-600">
              5 nhóm tuổi nợ
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={agingChartData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="label"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 12, fill: '#475569', fontWeight: 500 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  unit=" tr"
                />
                <Tooltip
                  cursor={{ fill: 'rgba(37, 99, 235, 0.05)' }}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.12)',
                    fontSize: '12px',
                  }}
                  formatter={(val: any) => [`${val} triệu VND`, 'Công nợ phải thu']}
                />
                <Bar dataKey="million" radius={[8, 8, 0, 0]} maxBarSize={52}>
                  {agingChartData.map((_, idx) => (
                    <Cell key={idx} fill={AGING_COLORS[idx % AGING_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="surface-card p-6" aria-label="Biểu đồ Ngân sách và Thực chi theo Dự án">
          <div className="mb-5 flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">Ngân sách vs Thực chi theo Dự án</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Đơn vị: Triệu VND · ERPNext Project Budget Allocation
              </p>
            </div>
            <span className="rounded-full bg-blue-50 px-2.5 py-1 font-mono text-[11px] font-semibold text-blue-700">
              {data.projects.length} dự án
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={budgetChartData} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis
                  dataKey="name"
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#475569', fontWeight: 500 }}
                />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fontSize: 11, fill: '#64748B' }}
                  unit=" tr"
                />
                <Tooltip
                  cursor={{ fill: 'rgba(37, 99, 235, 0.05)' }}
                  contentStyle={{
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.12)',
                    fontSize: '12px',
                  }}
                  formatter={(val: any) => [`${val} triệu VND`]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar dataKey="Ngân sách" fill="#CBD5E1" radius={[8, 8, 0, 0]} maxBarSize={36} />
                <Bar dataKey="Thực chi" fill="#2563EB" radius={[8, 8, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Top Debtors with AI Credit Scoring */}
      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-slate-900">Xếp hạng Tín nhiệm & Mức độ Rủi ro Khách nợ</h2>
              <p className="text-xs text-slate-500">
                AI phân tích lịch sử thanh toán trên ERPNext để đề xuất cấp độ ngôn ngữ nhắc nợ tối ưu
              </p>
            </div>
          </div>
          <button type="button" onClick={() => onNavigate('debt-agent')} className="btn-primary text-xs">
            Mở AI Agent Thu hồi Công nợ
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/80">
              <tr>
                <th className="table-header-cell pl-6">Khách hàng</th>
                <th className="table-header-cell">Điểm uy tín</th>
                <th className="table-header-cell">Xếp hạng</th>
                <th className="table-header-cell text-right">Đúng hạn</th>
                <th className="table-header-cell text-right">Dư nợ quá hạn</th>
                <th className="table-header-cell text-right">Quá hạn max</th>
                <th className="table-header-cell pr-6">Ngôn ngữ AI đề xuất</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.top_debtors.map((d) => {
                const t = toneStyle(d.recommended_tone)
                const barColor =
                  d.credit_score >= 80
                    ? 'bg-emerald-500'
                    : d.credit_score >= 62
                      ? 'bg-sky-500'
                      : d.credit_score >= 42
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                return (
                  <tr
                    key={d.customer}
                    onClick={() => onNavigate('debt-agent')}
                    className="cursor-pointer transition-colors hover:bg-blue-50/40"
                  >
                    <td className="py-3.5 pl-6 pr-4">
                      <div className="font-semibold text-slate-900">{d.customer}</div>
                      <div className="text-xs text-slate-500">{d.email}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2.5">
                        <span className="tabular-nums-strict w-7 font-mono text-sm font-bold text-slate-900">
                          {d.credit_score}
                        </span>
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                          <div className={`h-full rounded-full ${barColor}`} style={{ width: `${d.credit_score}%` }} />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${tierBadge(d.risk_tier)}`}
                      >
                        {d.tier_label}
                      </span>
                    </td>
                    <td className="tabular-nums-strict px-4 py-3.5 text-right font-medium text-slate-700">
                      {d.on_time_rate}%
                    </td>
                    <td className="tabular-nums-strict px-4 py-3.5 text-right font-mono text-sm font-bold text-rose-700">
                      {formatVND(d.overdue_outstanding)}
                    </td>
                    <td className="tabular-nums-strict px-4 py-3.5 text-right text-slate-700">
                      <span className="font-semibold">{d.max_overdue_days}</span> ngày
                    </td>
                    <td className="py-3.5 pl-4 pr-6">
                      <span
                        className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${t.badge}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${t.dot}`} aria-hidden="true" />
                        {t.label}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
