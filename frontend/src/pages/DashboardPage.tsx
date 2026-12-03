import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Download,
  FolderKanban,
  Landmark,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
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
import { api } from '../api/client'
import type { DashboardData } from '../types'
import { formatShortVND, formatVND, tierBadge, toneStyle } from '../utils/format'

const AGING_COLORS = ['#10b981', '#0ea5e9', '#6366f1', '#f59e0b', '#ef4444']

export default function DashboardPage({ onNavigate }: { onNavigate: (tab: string) => void }) {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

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
    return (
      <div className="flex items-center justify-center py-24 text-slate-500">
        <RefreshCw className="mr-2 h-5 w-5 animate-spin" /> Đang tải dữ liệu tài chính trực tiếp từ ERPNext...
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-rose-800">
        <div className="font-semibold">Không thể tải dữ liệu từ ERPNext</div>
        <p className="mt-1 text-sm">{error}</p>
        <button onClick={load} className="mt-3 rounded-lg bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700">
          Thử lại
        </button>
      </div>
    )
  }

  if (!data) return null
  const { kpis } = data

  const budgetChartData = data.projects.map((p) => ({
    name: p.project_name.length > 22 ? p.project_name.slice(0, 22) + '…' : p.project_name,
    'Ngân sách': Math.round(p.total_budget / 1_000_000),
    'Thực chi': Math.round(p.total_actual / 1_000_000),
  }))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Tổng quan Tài chính & Công nợ Doanh nghiệp</h1>
          <p className="text-sm text-slate-500">
            Dữ liệu kế toán thời gian thực từ Frappe/ERPNext (Single Source of Truth) kết hợp phân tích rủi ro AI
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/api/reports/ar-aging.csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
          >
            <Download className="h-3.5 w-3.5" /> Xuất AR Aging (CSV)
          </a>
          <a
            href="/api/reports/debt-collection.csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
          >
            <Download className="h-3.5 w-3.5" /> Xuất Công nợ AI (CSV)
          </a>
          <a
            href="/api/reports/project-budgets.csv"
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 hover:bg-sky-100"
          >
            <Download className="h-3.5 w-3.5" /> Xuất Ngân sách (CSV)
          </a>
          <button
            onClick={load}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Làm mới
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div
          onClick={() => onNavigate('invoices')}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Phải thu (AR) & Quá hạn</span>
            <TrendingUp className="h-5 w-5 text-indigo-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{formatVND(kpis.total_ar_outstanding)}</div>
          <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-rose-600">
            <AlertTriangle className="h-3.5 w-3.5" />
            Quá hạn: {formatVND(kpis.overdue_ar_outstanding)} ({kpis.overdue_invoices_count} hóa đơn)
          </div>
        </div>

        <div
          onClick={() => onNavigate('bank')}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-sky-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Chờ Đối soát Ngân hàng</span>
            <Landmark className="h-5 w-5 text-sky-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{kpis.unreconciled_bank_count} giao dịch</div>
          <div className="mt-2 text-xs text-slate-600">
            Chưa phân bổ: <span className="font-semibold text-sky-700">{formatVND(kpis.unreconciled_bank_amount)}</span>
          </div>
        </div>

        <div
          onClick={() => onNavigate('budgets')}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Ngân sách Dự án</span>
            <FolderKanban className="h-5 w-5 text-emerald-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{kpis.project_budget_utilization_pct}% đã dùng</div>
          <div className="mt-2 text-xs text-slate-600">
            Thực chi {formatShortVND(kpis.total_project_actual)} / {formatShortVND(kpis.total_project_budget)}
          </div>
        </div>

        <div
          onClick={() => onNavigate('invoices')}
          className="cursor-pointer rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-amber-300"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Phải trả NCC (AP)</span>
            <Building2 className="h-5 w-5 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{formatVND(kpis.total_ap_outstanding)}</div>
          <div className="mt-2 text-xs text-slate-600">
            Quá hạn AP: <span className="font-semibold text-amber-700">{formatVND(kpis.overdue_ap_outstanding)}</span>
          </div>
        </div>
      </div>

      {/* Slide 14: Management Reports Strip (Cashflow & Collection Tracking) */}
      {data.management_reports && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
              Kết quả Thanh toán & Tỷ lệ Thu hồi (AR)
            </div>
            <div className="mt-1.5 flex items-baseline justify-between">
              <span className="text-xl font-bold text-emerald-900">{formatVND(data.management_reports.cashflow_in)}</span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                Thu hồi {data.management_reports.collection_rate_pct}%
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-600">
              Tiền chi NCC (AP): {formatVND(data.management_reports.cashflow_out)} · Dòng tiền ròng:{' '}
              <strong>{formatVND(data.management_reports.net_cashflow)}</strong>
            </div>
          </div>
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-indigo-800">
              Theo dõi Lần nhắc & Cam kết (ERPNext)
            </div>
            <div className="mt-1.5 flex items-baseline gap-4">
              <span className="text-xl font-bold text-indigo-900">{data.management_reports.reminders_sent_count} thư đã gửi</span>
              <span className="text-xs font-semibold text-slate-600">
                {data.management_reports.promises_count} cam kết · {data.management_reports.disputes_count} ngoại lệ tạm dừng
              </span>
            </div>
            <div className="mt-1 text-xs text-slate-600">Phụ trách xử lý mặc định: Kế toán / Administrator</div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Phân bổ Hạng Tín nhiệm Khách hàng
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {data.risk_distribution.map((r) => (
                <span key={r.key} className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700">
                  Hạng {r.key}: <strong className="text-indigo-700">{r.count}</strong>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Phân tích Tuổi nợ Phải thu (AR Aging)</h2>
              <p className="text-xs text-slate-500">Đơn vị: Triệu VND · Tổng hợp từ ERPNext Sales Invoice</p>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.ar_aging.map((a) => ({ ...a, million: Math.round(a.amount / 1_000_000) }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} unit=" tr" />
                <Tooltip formatter={(val: any) => [`${val} triệu VND`, 'Công nợ']} />
                <Bar dataKey="million" radius={[6, 6, 0, 0]}>
                  {data.ar_aging.map((_, idx) => (
                    <Cell key={idx} fill={AGING_COLORS[idx % AGING_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Ngân sách vs Thực chi theo Dự án</h2>
              <p className="text-xs text-slate-500">Đơn vị: Triệu VND · ERPNext Project Budget Allocation</p>
            </div>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={budgetChartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 12 }} unit=" tr" />
                <Tooltip formatter={(val: any) => [`${val} triệu VND`]} />
                <Legend />
                <Bar dataKey="Ngân sách" fill="#cbd5e1" radius={[6, 6, 0, 0]} />
                <Bar dataKey="Thực chi" fill="#2563eb" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Top Debtors with AI Credit Scoring */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Xếp hạng Tín nhiệm & Mức độ Rủi ro Khách nợ</h2>
              <p className="text-xs text-slate-500">AI phân tích lịch sử thanh toán trên ERPNext để đề xuất cấp độ ngôn ngữ nhắc nợ</p>
            </div>
          </div>
          <button
            onClick={() => onNavigate('debt-agent')}
            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Mở AI Agent Thu hồi Công nợ <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Khách hàng</th>
                <th className="px-4 py-3">Điểm uy tín</th>
                <th className="px-4 py-3">Xếp hạng</th>
                <th className="px-4 py-3">Đúng hạn</th>
                <th className="px-4 py-3 text-right">Dư nợ quá hạn</th>
                <th className="px-4 py-3">Quá hạn max</th>
                <th className="px-4 py-3">Ngôn ngữ AI đề xuất</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.top_debtors.map((d) => {
                const t = toneStyle(d.recommended_tone)
                return (
                  <tr key={d.customer} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-medium text-slate-900">{d.customer}</div>
                      <div className="text-xs text-slate-500">{d.email}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{d.credit_score}</span>
                        <div className="h-2 w-20 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${
                              d.credit_score >= 80
                                ? 'bg-emerald-500'
                                : d.credit_score >= 62
                                  ? 'bg-sky-500'
                                  : d.credit_score >= 42
                                    ? 'bg-amber-500'
                                    : 'bg-rose-500'
                            }`}
                            style={{ width: `${d.credit_score}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${tierBadge(d.risk_tier)}`}>
                        {d.tier_label}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-slate-700">{d.on_time_rate}%</td>
                    <td className="px-4 py-3.5 text-right font-semibold text-rose-600">{formatVND(d.overdue_outstanding)}</td>
                    <td className="px-4 py-3.5 text-slate-700">{d.max_overdue_days} ngày</td>
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${t.badge}`}>
                        {t.label}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
